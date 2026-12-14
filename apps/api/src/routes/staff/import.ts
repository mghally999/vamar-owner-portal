/** Staff API: Excel import commit. Rows arrive parsed and mapped by the browser and are validated here. */
import { zValidator } from '../../util/validator.js';
import { Hono } from 'hono';
import { staffOf } from '../../auth/middleware.js';
import { withTx } from '../../db.js';
import type { AppEnv } from '../../env.js';
import { forbidden } from '../../errors.js';
import { actorFromContext } from '../../services/audit.js';
import { commitImport, importCommitSchema } from '../../services/imports.js';
import { today } from '../../util/today.js';
import { editor } from './common.js';

export const importRoutes = new Hono<AppEnv>().post(
  '/import/commit',
  editor,
  zValidator('json', importCommitSchema),
  async (c) => {
    const body = c.req.valid('json');
    const staff = staffOf(c);
    // Creating an owner gives them access to the app, which only the super admin gives
    // (the same rule as POST /owners): data entry imports everything else.
    if (body.target === 'owners' && staff.role !== 'admin')
      throw forbidden('Only the super admin imports owners');
    return c.json(
      await withTx(c, (tx) =>
        commitImport(tx, actorFromContext(c, staff), body, { today: today(c.env) }),
      ),
    );
  },
);
