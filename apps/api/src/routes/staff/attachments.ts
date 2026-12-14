/** Staff API: attachments (mounted by ../staff.ts). */
import { zValidator } from '../../util/validator.js';
import { Hono } from 'hono';
import { z } from 'zod';
import { attachmentEntityTypeSchema, documentKindSchema, uuidSchema } from '@vamar/shared';
import { staffOf } from '../../auth/middleware.js';
import { readDb, withTx } from '../../db.js';
import type { AppEnv } from '../../env.js';
import { actorFromContext } from '../../services/audit.js';
import {
  deleteAttachment,
  getAttachmentForStaff,
  listAttachments,
  storeUpload,
  removeObject,
  setAttachmentDocKind,
  streamObject,
} from '../../services/attachments.js';
import { ApiError } from '../../errors.js';
import { editor, idParam, viewer } from './common.js';

export const attachmentsRoutes = new Hono<AppEnv>()
  .get(
    '/attachments',
    viewer,
    zValidator('query', z.object({ entityType: attachmentEntityTypeSchema, entityId: uuidSchema })),
    async (c) => {
      const q = c.req.valid('query');
      return c.json({ items: await listAttachments(readDb(c), q.entityType, q.entityId) });
    },
  )
  .post('/attachments', editor, async (c) => {
    const form = await c.req.formData();
    // docKind is optional; an empty field counts as not given.
    const docKind = form.get('docKind');
    const parsed = z
      .object({
        entityType: attachmentEntityTypeSchema,
        entityId: uuidSchema,
        docKind: documentKindSchema.optional(),
      })
      .safeParse({
        entityType: form.get('entityType'),
        entityId: form.get('entityId'),
        docKind: docKind === null || docKind === '' ? undefined : docKind,
      });
    if (!parsed.success)
      throw new ApiError(
        422,
        'validation',
        'entityType and entityId are required; docKind must be a known document kind',
        parsed.error.issues,
      );
    // A message's file is sent with the message (POST /messages/:id/messages), so it is never
    // added afterwards to someone else's words.
    if (parsed.data.entityType === 'message')
      throw new ApiError(422, 'validation', 'Send the file with a reply in the thread');
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'validation', 'file is required');
    const row = await withTx(c, (tx) =>
      storeUpload(tx, c.env.FILES, actorFromContext(c, staffOf(c)), { ...parsed.data, file }),
    );
    return c.json(row, 201);
  })
  .get('/attachments/:id', viewer, idParam, async (c) => {
    const att = await getAttachmentForStaff(readDb(c), c.req.valid('param').id);
    return streamObject(c.env.FILES, att.r2Key, c, att);
  })
  .patch(
    '/attachments/:id',
    editor,
    idParam,
    zValidator('json', z.object({ docKind: documentKindSchema.nullable() })),
    async (c) =>
      c.json(
        await withTx(c, (tx) =>
          setAttachmentDocKind(
            tx,
            actorFromContext(c, staffOf(c)),
            c.req.valid('param').id,
            c.req.valid('json').docKind,
          ),
        ),
      ),
  )
  .delete('/attachments/:id', editor, idParam, async (c) => {
    const { r2Key } = await withTx(c, (tx) =>
      deleteAttachment(tx, actorFromContext(c, staffOf(c)), c.req.valid('param').id),
    );
    c.executionCtx.waitUntil(removeObject(c.env.FILES, r2Key));
    return c.json({ ok: true });
  });
