import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { schema } from '@vamar/db';
import type { ChangeOwnerPhoneInput, CreateOwnerInput, UpdateOwnerInput } from '@vamar/shared';
import type { Patch } from '../util/types.js';
import type { Dbx } from '../db.js';
import { conflict, notFound } from '../errors.js';
import { log } from '../util/log.js';
import { audit, type AuditActor } from './audit.js';
import { revokeSessions } from '../auth/tokens.js';
import { defineSort, sortedKeyset, type SortChoice } from '../util/pagination.js';

const { owners, unitOwnerships, units, buildings, devices } = schema;

/** Raw `owners.id`: drizzle writes an unqualified "id" in a one-table select, which uo also has. */
const unitCountSql = sql<number>`(select count(*)::int from ${unitOwnerships} uo where uo.owner_id = owners.id and uo.to_date is null)`;

/** Columns the staff owner table can be sorted by; default newest first. */
export const OWNER_SORT = defineSort({
  columns: {
    createdAt: { expr: owners.createdAt, kind: 'instant' },
    nameEn: { expr: owners.nameEn, kind: 'text' },
    nameAr: { expr: owners.nameAr, kind: 'text' },
    phone: { expr: owners.phoneE164, kind: 'text' },
    status: { expr: owners.status, kind: 'enum' },
    units: { expr: unitCountSql, kind: 'number' },
  },
  id: owners.id,
  default: { sort: 'createdAt', dir: 'desc' },
});
export type OwnerSortKey = keyof typeof OWNER_SORT.columns;

export async function listOwners(
  db: Dbx,
  q: {
    search?: string | undefined;
    status?: 'invited' | 'active' | 'disabled' | undefined;
    cursor?: string | undefined;
    limit: number;
    sort?: SortChoice<OwnerSortKey> | undefined;
  },
) {
  const keyset = sortedKeyset(OWNER_SORT, q.sort ?? OWNER_SORT.default, q.cursor);
  const conditions = [];
  if (q.status) conditions.push(eq(owners.status, q.status));
  if (q.search) {
    const s = `%${q.search}%`;
    conditions.push(
      or(
        ilike(owners.nameAr, s),
        ilike(owners.nameEn, s),
        ilike(owners.phoneE164, s),
        ilike(owners.email, s),
        ilike(owners.altPhone, s),
        ilike(owners.emiratesId, s),
        ilike(owners.passportNo, s),
      ),
    );
  }
  if (keyset.after) conditions.push(keyset.after);
  const rows = await db
    .select({
      id: owners.id,
      nameAr: owners.nameAr,
      nameEn: owners.nameEn,
      phoneE164: owners.phoneE164,
      email: owners.email,
      preferredLang: owners.preferredLang,
      status: owners.status,
      emiratesId: owners.emiratesId,
      passportNo: owners.passportNo,
      nationality: owners.nationality,
      altPhone: owners.altPhone,
      address: owners.address,
      bankName: owners.bankName,
      bankAccountName: owners.bankAccountName,
      iban: owners.iban,
      bankAccountNo: owners.bankAccountNo,
      notes: owners.notes,
      createdAt: owners.createdAt,
      unitCount: unitCountSql,
      sortKey: keyset.sortKey,
    })
    .from(owners)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(...keyset.orderBy)
    .limit(q.limit + 1);
  return keyset.page(rows, q.limit);
}

export async function getOwnerDetail(db: Dbx, id: string) {
  const owner = await db.query.owners.findFirst({ where: eq(owners.id, id) });
  if (!owner) throw notFound('Owner');
  const holdings = await db
    .select({
      unitId: units.id,
      unitNo: units.unitNo,
      type: units.type,
      shareBp: unitOwnerships.shareBp,
      fromDate: unitOwnerships.fromDate,
      buildingId: buildings.id,
      buildingNameAr: buildings.nameAr,
      buildingNameEn: buildings.nameEn,
    })
    .from(unitOwnerships)
    .innerJoin(units, eq(units.id, unitOwnerships.unitId))
    .innerJoin(buildings, eq(buildings.id, units.buildingId))
    .where(and(eq(unitOwnerships.ownerId, id), isNull(unitOwnerships.toDate)))
    .orderBy(buildings.nameEn, units.unitNo);
  const ownerDevices = await db
    .select({
      id: devices.id,
      platform: devices.platform,
      model: devices.model,
      firstSeen: devices.firstSeen,
      lastSeen: devices.lastSeen,
      revokedAt: devices.revokedAt,
      hasPushToken: sql<boolean>`${devices.pushToken} is not null`,
    })
    .from(devices)
    .where(eq(devices.ownerId, id))
    .orderBy(desc(devices.lastSeen));
  return { ...owner, holdings, devices: ownerDevices };
}

export async function createOwner(db: Dbx, actor: AuditActor, input: CreateOwnerInput) {
  const existing = await db.query.owners.findFirst({
    where: eq(owners.phoneE164, input.phoneE164),
    columns: { id: true },
  });
  if (existing) throw conflict('An owner with this phone number already exists');
  const [row] = await db
    .insert(owners)
    .values({ ...input, status: 'invited', createdBy: actor.type === 'staff' ? actor.id : null })
    .returning();
  if (!row) throw new Error('insert failed');
  await audit(db, actor, {
    action: 'owner.create',
    entityType: 'owner',
    entityId: row.id,
    after: row,
  });
  return row;
}

export async function updateOwner(
  db: Dbx,
  actor: AuditActor,
  id: string,
  patch: Patch<UpdateOwnerInput>,
) {
  const before = await db.query.owners.findFirst({ where: eq(owners.id, id) });
  if (!before) throw notFound('Owner');
  const [after] = await db
    .update(owners)
    .set(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)))
    .where(eq(owners.id, id))
    .returning();
  await audit(db, actor, {
    action: 'owner.update',
    entityType: 'owner',
    entityId: id,
    before,
    after,
  });
  return after;
}

/**
 * The phone number is how the owner signs in, so changing it is an admin action with a reason:
 * every session and device of the old number is signed out and the change is audited.
 */
export async function changeOwnerPhone(
  db: Dbx,
  actor: AuditActor,
  id: string,
  input: ChangeOwnerPhoneInput,
) {
  const before = await db.query.owners.findFirst({ where: eq(owners.id, id) });
  if (!before) throw notFound('Owner');
  if (before.phoneE164 === input.phoneE164) return before;
  const clash = await db.query.owners.findFirst({
    where: eq(owners.phoneE164, input.phoneE164),
    columns: { id: true },
  });
  if (clash) throw conflict('An owner with this phone number already exists');
  const [after] = await db
    .update(owners)
    .set({ phoneE164: input.phoneE164 })
    .where(eq(owners.id, id))
    .returning();
  await revokeSessions(
    db,
    and(
      eq(schema.sessions.subjectType, 'owner'),
      eq(schema.sessions.subjectId, id),
      isNull(schema.sessions.revokedAt),
    ),
  );
  await db
    .update(devices)
    .set({ revokedAt: new Date(), pushToken: null })
    .where(and(eq(devices.ownerId, id), isNull(devices.revokedAt)));
  await audit(db, actor, {
    action: 'owner.phone_change',
    entityType: 'owner',
    entityId: id,
    before: { phoneE164: before.phoneE164 },
    after: { phoneE164: input.phoneE164, reason: input.reason },
  });
  log('warn', 'security.owner_phone_changed', { actorId: actor.id, ownerId: id });
  return after;
}

export async function setOwnerStatus(
  db: Dbx,
  actor: AuditActor,
  id: string,
  status: 'active' | 'disabled',
) {
  const before = await db.query.owners.findFirst({ where: eq(owners.id, id) });
  if (!before) throw notFound('Owner');
  const [after] = await db.update(owners).set({ status }).where(eq(owners.id, id)).returning();
  if (status === 'disabled') {
    await revokeSessions(
      db,
      and(
        eq(schema.sessions.subjectType, 'owner'),
        eq(schema.sessions.subjectId, id),
        isNull(schema.sessions.revokedAt),
      ),
    );
  }
  await audit(db, actor, {
    action: `owner.${status === 'disabled' ? 'disable' : 'enable'}`,
    entityType: 'owner',
    entityId: id,
    before,
    after,
  });
  return after;
}
