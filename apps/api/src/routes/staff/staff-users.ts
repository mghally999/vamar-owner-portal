/** Staff API: staff users and the audit log (admin only). */
import { zValidator } from '../../util/validator.js';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  inviteStaffSchema,
  paginationQuerySchema,
  plainDateSchema,
  updateStaffSchema,
  uuidSchema,
} from '@vamar/shared';
import { staffOf } from '../../auth/middleware.js';
import { isDemoTrial, isDemoTrialAccount } from '../../config.js';
import { readDb, withTx } from '../../db.js';
import type { AppEnv } from '../../env.js';
import { actorFromContext } from '../../services/audit.js';
import {
  inviteStaff,
  listStaff,
  queryAudit,
  resetStaffTotp,
  updateStaff,
  AUDIT_SORT,
} from '../../services/staff.js';
import { admin, idParam, sortOf } from './common.js';

export const staffUsersRoutes = new Hono<AppEnv>()
  .get('/staff', admin, async (c) => {
    // Whether 2-step login may be switched off for the row (the rule updateStaff enforces), so
    // the dashboard can say so instead of offering a switch the API refuses.
    const trial = isDemoTrial(c.env);
    const items = (await listStaff(readDb(c))).map((s) => ({
      ...s,
      totpOptional: trial && s.role !== 'admin' ? isDemoTrialAccount(s.email) : false,
    }));
    return c.json({ items });
  })
  .post('/staff', admin, zValidator('json', inviteStaffSchema), async (c) =>
    c.json(
      await withTx(c, (tx) =>
        inviteStaff(tx, actorFromContext(c, staffOf(c)), c.req.valid('json')),
      ),
      201,
    ),
  )
  .patch('/staff/:id', admin, idParam, zValidator('json', updateStaffSchema), async (c) =>
    c.json(
      await withTx(c, (tx) =>
        updateStaff(
          tx,
          actorFromContext(c, staffOf(c)),
          c.req.valid('param').id,
          c.req.valid('json'),
          { demoTrial: isDemoTrial(c.env) },
        ),
      ),
    ),
  )
  .post('/staff/:id/reset-totp', admin, idParam, async (c) => {
    await withTx(c, (tx) =>
      resetStaffTotp(tx, actorFromContext(c, staffOf(c)), c.req.valid('param').id),
    );
    return c.json({ ok: true });
  })
  .get(
    '/audit',
    admin,
    zValidator(
      'query',
      paginationQuerySchema.extend({
        actorId: uuidSchema.optional(),
        entityType: z.string().max(40).optional(),
        entityId: uuidSchema.optional(),
        action: z.string().max(60).optional(),
        from: plainDateSchema.optional(),
        to: plainDateSchema.optional(),
      }),
    ),
    async (c) =>
      c.json(await queryAudit(readDb(c), { ...c.req.valid('query'), sort: sortOf(c, AUDIT_SORT) })),
  );
