/**
 * Owner disputes show the owner's share, as every other owner amount does: the claimed amount
 * and each linked cheque are scaled by the share of the current ownership that puts the case in
 * the owner's scope, the same figure the unit timeline shows for that case.
 *
 * Al Noor Tower 2001 is set to Khalid 60 %, Fatima 40 %; Omar never owned it.
 */
import { and, asc, eq } from 'drizzle-orm';
import { schema } from '@vamar/db';
import { ownerShareAmount } from '@vamar/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorld, type TestWorld } from './harness.js';

const PHONES = {
  khalid: '+971500000001',
  fatima: '+971500000002',
  omar: '+971500000003',
} as const;
type OwnerKey = keyof typeof PHONES;
const SHARE: Record<Exclude<OwnerKey, 'omar'>, number> = { khalid: 6_000, fatima: 4_000 };
// Odd on purpose: 60 % and 40 % of it do not divide evenly.
const CLAIM = 100_001;

interface OwnerDispute {
  id: string;
  caseNo: string;
  amountClaimedFils: number | null;
  cheques?: { id: string; amountFils: number | null }[];
}

let w: TestWorld;
const tok = {} as Record<OwnerKey, string>;
let unit: string;
let linked: { id: string; amount: number }[];
let disputeId: string;
let unclaimedId: string;

const list = (who: OwnerKey) =>
  w.json<{ items: OwnerDispute[] }>('/api/owner/disputes?limit=100', { token: tok[who] });
const detail = (who: OwnerKey, id: string) =>
  w.json<OwnerDispute>(`/api/owner/disputes/${id}`, { token: tok[who] });

beforeAll(async () => {
  w = await createWorld();
  const editor = await w.staffToken('entry@vamar.test');
  for (const k of Object.keys(PHONES) as OwnerKey[]) tok[k] = await w.ownerToken(PHONES[k]);

  const [u] = await w.db
    .select({ id: schema.units.id })
    .from(schema.units)
    .innerJoin(schema.buildings, eq(schema.buildings.id, schema.units.buildingId))
    .where(and(eq(schema.buildings.nameEn, 'Al Noor Tower'), eq(schema.units.unitNo, '2001')));
  unit = u!.id;
  const [c] = await w.db
    .select({ id: schema.contracts.id, tenantId: schema.contracts.tenantId })
    .from(schema.contracts)
    .where(and(eq(schema.contracts.unitId, unit), eq(schema.contracts.status, 'active')));
  const dues = await w.db
    .select({
      id: schema.cheques.id,
      due: schema.cheques.dueDate,
      amount: schema.cheques.amountFils,
    })
    .from(schema.cheques)
    .where(eq(schema.cheques.contractId, c!.id))
    .orderBy(asc(schema.cheques.dueDate));
  expect(dues.length).toBeGreaterThan(2);
  linked = dues.slice(0, 2).map((d) => ({ id: d.id, amount: d.amount! }));

  const owners = await w.json(`/api/staff/units/${unit}/owners`, {
    method: 'PUT',
    token: editor,
    body: JSON.stringify({
      fromDate: dues[0]!.due,
      owners: [
        { ownerId: w.ids.owners[PHONES.khalid], shareBp: SHARE.khalid },
        { ownerId: w.ids.owners[PHONES.fatima], shareBp: SHARE.fatima },
      ],
    }),
  });
  expect(owners.status).toBe(200);

  const open = async (body: Record<string, unknown>) => {
    const r = await w.json<{ id: string }>('/api/staff/disputes', {
      method: 'POST',
      token: editor,
      body: JSON.stringify({ unitId: unit, contractId: c!.id, tenantId: c!.tenantId, ...body }),
    });
    expect(r.status).toBe(201);
    return r.body.id;
  };
  disputeId = await open({
    type: 'bounced_cheque',
    amountClaimedFils: CLAIM,
    chequeIds: linked.map((l) => l.id),
  });
  unclaimedId = await open({ type: 'damages', amountClaimedFils: null });
});
afterAll(() => w.close());

describe("owner disputes: amounts are the owner's share", () => {
  for (const who of ['khalid', 'fatima'] as const) {
    it(`${who} sees the claimed amount at their share in the list and the detail`, async () => {
      const want = ownerShareAmount(CLAIM, SHARE[who]);
      const l = await list(who);
      expect(l.status).toBe(200);
      const row = l.body.items.find((d) => d.id === disputeId);
      expect(row?.amountClaimedFils).toBe(want);
      expect(row).not.toHaveProperty('shareBp');

      const d = await detail(who, disputeId);
      expect(d.status).toBe(200);
      expect(d.body.amountClaimedFils).toBe(want);
      expect(d.body).not.toHaveProperty('shareBp');
      expect(d.body.cheques?.map((q) => [q.id, q.amountFils])).toEqual(
        linked.map((q) => [q.id, ownerShareAmount(q.amount, SHARE[who])]),
      );
    });

    it(`${who} sees the same figure on the unit timeline`, async () => {
      const t = await w.json<{
        items: { entityType: string; entityId: string; amountFils: number | null }[];
      }>(`/api/owner/units/${unit}/timeline?kinds=dispute&limit=100`, { token: tok[who] });
      expect(t.status).toBe(200);
      const opened = t.body.items.find((i) => i.entityId === disputeId && i.amountFils !== null);
      expect(opened?.amountFils).toBe(ownerShareAmount(CLAIM, SHARE[who]));
    });
  }

  it('the two shares add up to the claim within a fils', () => {
    const sum = ownerShareAmount(CLAIM, SHARE.khalid) + ownerShareAmount(CLAIM, SHARE.fatima);
    expect(CLAIM - sum).toBeGreaterThanOrEqual(0);
    expect(CLAIM - sum).toBeLessThanOrEqual(1);
  });

  it('a case with no claimed amount stays null', async () => {
    const l = await list('fatima');
    expect(l.body.items.find((d) => d.id === unclaimedId)?.amountClaimedFils).toBeNull();
    const d = await detail('fatima', unclaimedId);
    expect(d.status).toBe(200);
    expect(d.body.amountClaimedFils).toBeNull();
    expect(d.body.cheques).toEqual([]);
  });

  it('an owner outside the unit still gets nothing', async () => {
    const l = await list('omar');
    expect(l.body.items.some((d) => d.id === disputeId)).toBe(false);
    expect((await detail('omar', disputeId)).status).toBe(404);
  });
});
