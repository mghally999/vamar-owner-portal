import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { schema } from '@vamar/db';
import type { StaffRole } from '@vamar/shared';
import { isDemoTrialAccount } from '../config.js';
import type { Dbx } from '../db.js';
import { conflict, notFound } from '../errors.js';
import { audit, type AuditActor } from './audit.js';
import { revokeSessions } from '../auth/tokens.js';
import { log } from '../util/log.js';
import { defineSort, sortedKeyset, type SortChoice } from '../util/pagination.js';

const { staffUsers, auditLog } = schema;

export async function listStaff(db: Dbx) {
  return db
    .select({
      id: staffUsers.id,
      email: staffUsers.email,
      name: staffUsers.name,
      role: staffUsers.role,
      totpEnabled: staffUsers.totpEnabled,
      totpRequired: staffUsers.totpRequired,
      active: staffUsers.active,
      createdAt: staffUsers.createdAt,
    })
    .from(staffUsers)
    .orderBy(staffUsers.name);
}

/** Invite: creates the row; the Firebase account is created by the admin in Firebase (or on first login the uid binds). */
export async function inviteStaff(
  db: Dbx,
  actor: AuditActor,
  input: { email: string; name: string; role: StaffRole },
) {
  const email = input.email.toLowerCase();
  const clash = await db.query.staffUsers.findFirst({
    where: eq(staffUsers.email, email),
    columns: { id: true },
  });
  if (clash) throw conflict('A staff user with this email already exists');
  const [row] = await db
    .insert(staffUsers)
    .values({
      email,
      name: input.name,
      role: input.role,
      firebaseUid: `invite:${crypto.randomUUID()}`,
      active: true,
    })
    .returning();
  if (!row) throw new Error('insert failed');
  await audit(db, actor, {
    action: 'staff.invite',
    entityType: 'staff_user',
    entityId: row.id,
    after: { id: row.id, email, name: row.name, role: row.role },
  });
  return row;
}

export async function updateStaff(
  db: Dbx,
  actor: AuditActor,
  id: string,
  patch: {
    name?: string | undefined;
    role?: StaffRole | undefined;
    active?: boolean | undefined;
    totpRequired?: boolean | undefined;
  },
  options: { demoTrial: boolean } = { demoTrial: false },
) {
  const before = await db.query.staffUsers.findFirst({ where: eq(staffUsers.id, id) });
  if (!before) throw notFound('Staff user');
  if (actor.id === id && patch.role && patch.role !== 'admin')
    throw conflict('You cannot remove your own admin role');
  if (actor.id === id && patch.active === false) throw conflict('You cannot deactivate yourself');
  // 2-step login is mandatory for admins and cannot be switched off for oneself; it may be switched
  // off only for a listed demo account while the demo trial is on, as a logged security event.
  const roleAfter = patch.role ?? before.role;
  if (patch.totpRequired === false) {
    if (actor.id === id) throw conflict('You cannot switch off 2-step login for yourself');
    if (roleAfter === 'admin') throw conflict('2-step login cannot be switched off for an admin');
    if (!options.demoTrial || !isDemoTrialAccount(before.email))
      throw conflict(
        '2-step login can be switched off only for the demo accounts during the trial',
      );
    log('warn', 'security.totp_required_off', { actorId: actor.id, staffId: id });
  }
  if (roleAfter === 'admin' && !before.totpRequired && patch.totpRequired !== true) {
    patch = { ...patch, totpRequired: true };
  }
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const [after] = await db.update(staffUsers).set(clean).where(eq(staffUsers.id, id)).returning();
  if (patch.active === false) {
    await revokeSessions(
      db,
      and(eq(schema.sessions.subjectType, 'staff'), eq(schema.sessions.subjectId, id)),
    );
  }
  await audit(db, actor, {
    action: 'staff.update',
    entityType: 'staff_user',
    entityId: id,
    before: strip(before),
    after: after ? strip(after) : null,
  });
  return after ? strip(after) : null;
}

export async function resetStaffTotp(db: Dbx, actor: AuditActor, id: string) {
  const before = await db.query.staffUsers.findFirst({ where: eq(staffUsers.id, id) });
  if (!before) throw notFound('Staff user');
  await db
    .update(staffUsers)
    .set({ totpSecretEnc: null, totpEnabled: false, totpFailures: 0, totpLockedUntil: null })
    .where(eq(staffUsers.id, id));
  await revokeSessions(
    db,
    and(eq(schema.sessions.subjectType, 'staff'), eq(schema.sessions.subjectId, id)),
  );
  await audit(db, actor, { action: 'staff.totp_reset', entityType: 'staff_user', entityId: id });
}

function strip(u: typeof staffUsers.$inferSelect) {
  const { totpSecretEnc: _s, ...rest } = u;
  return rest;
}

export interface AuditQuery {
  actorId?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  action?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  cursor?: string | undefined;
  limit: number;
  sort?: SortChoice<AuditSortKey> | undefined;
}

/** Columns the audit log can be sorted by; default newest first. */
export const AUDIT_SORT = defineSort({
  columns: {
    at: { expr: auditLog.at, kind: 'instant' },
    action: { expr: auditLog.action, kind: 'text' },
    entityType: { expr: auditLog.entityType, kind: 'text' },
    actor: { expr: sql`coalesce(${staffUsers.name}, '')`, kind: 'text' },
  },
  id: auditLog.id,
  default: { sort: 'at', dir: 'desc' },
});
export type AuditSortKey = keyof typeof AUDIT_SORT.columns;

export async function queryAudit(db: Dbx, q: AuditQuery) {
  const keyset = sortedKeyset(AUDIT_SORT, q.sort ?? AUDIT_SORT.default, q.cursor);
  const conditions = [];
  if (q.actorId) conditions.push(eq(auditLog.actorId, q.actorId));
  if (q.entityType) conditions.push(eq(auditLog.entityType, q.entityType));
  if (q.entityId) conditions.push(eq(auditLog.entityId, q.entityId));
  if (q.action) conditions.push(sql`${auditLog.action} like ${q.action + '%'}`);
  // from and to are Dubai calendar days (UTC+4, no daylight saving), not UTC ones: an entry at
  // 01:00 in Dubai belongs to that day although it is still the day before in UTC.
  if (q.from) conditions.push(gte(auditLog.at, new Date(`${q.from}T00:00:00+04:00`)));
  if (q.to) conditions.push(lte(auditLog.at, new Date(`${q.to}T23:59:59.999+04:00`)));
  if (keyset.after) conditions.push(keyset.after);
  const rows = await db
    .select({
      id: auditLog.id,
      actorType: auditLog.actorType,
      actorId: auditLog.actorId,
      actorName: staffUsers.name,
      action: auditLog.action,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      before: auditLog.before,
      after: auditLog.after,
      ip: auditLog.ip,
      at: auditLog.at,
      sortKey: keyset.sortKey,
    })
    .from(auditLog)
    .leftJoin(staffUsers, eq(staffUsers.id, auditLog.actorId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(...keyset.orderBy)
    .limit(q.limit + 1);
  return keyset.page(rows, q.limit);
}
