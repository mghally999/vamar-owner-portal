/**
 * The month statement (Settings asks /api/owner/cheques?month=YYYY-MM) follows the ownership of
 * each cheque's due date, as the period list does: in the month a unit is sold, the seller keeps
 * the cheques due before the sale and the buyer gets those due from the sale on.
 *
 * Al Noor Tower 2001: two cheques are moved into one month (the 5th and the 25th), and Khalid
 * sells the unit to Mariam on the 15th of that month.
 */
import { and, asc, eq } from 'drizzle-orm';
import { schema } from '@vamar/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorld, type TestWorld } from './harness.js';

const PHONES = { khalid: '+971500000001', mariam: '+971500000004' } as const;
type OwnerKey = keyof typeof PHONES;

interface ChequeRow {
  id: string;
  unitId: string;
  amountFils: number | null;
  shareBp: number;
}

let w: TestWorld;
const tok = {} as Record<OwnerKey, string>;
let unit: string;
let month: string;
let early: { id: string; amount: number };
let late: { id: string; amount: number };

const monthCheques = async (who: OwnerKey) => {
  const res = await w.json<{ items: ChequeRow[] }>(`/api/owner/cheques?month=${month}&limit=100`, {
    token: tok[who],
  });
  expect(res.status).toBe(200);
  return res.body.items.filter((c) => c.unitId === unit);
};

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
    .select({ id: schema.contracts.id })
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
  expect(dues.length).toBeGreaterThan(3);
  // Mariam must not hold the unit yet, so whatever she sees comes from the sale.
  const mariamRows = await w.db
    .select({ id: schema.unitOwnerships.id })
    .from(schema.unitOwnerships)
    .where(
      and(
        eq(schema.unitOwnerships.unitId, unit),
        eq(schema.unitOwnerships.ownerId, w.ids.owners[PHONES.mariam]!),
      ),
    );
  expect(mariamRows).toHaveLength(0);

  // The month of the second cheque gets the second and third cheques (no other cheque of the
  // contract falls in it once they move).
  month = dues[1]!.due.slice(0, 7);
  expect(dues.filter((d) => d.due.startsWith(month)).map((d) => d.id)).toEqual([dues[1]!.id]);
  early = { id: dues[1]!.id, amount: dues[1]!.amount! };
  late = { id: dues[2]!.id, amount: dues[2]!.amount! };
  await w.db
    .update(schema.cheques)
    .set({ dueDate: `${month}-05` })
    .where(eq(schema.cheques.id, early.id));
  await w.db
    .update(schema.cheques)
    .set({ dueDate: `${month}-25` })
    .where(eq(schema.cheques.id, late.id));

  const sale = await w.json(`/api/staff/units/${unit}/owners`, {
    method: 'PUT',
    token: editor,
    body: JSON.stringify({
      fromDate: `${month}-15`,
      owners: [{ ownerId: w.ids.owners[PHONES.mariam], shareBp: 10_000 }],
    }),
  });
  expect(sale.status).toBe(200);
});
afterAll(() => w.close());

describe('month statement in the month of a sale', () => {
  it('the seller gets the cheque due before the sale, at the share of that day', async () => {
    const rows = await monthCheques('khalid');
    expect(rows.map((r) => [r.id, r.amountFils, r.shareBp])).toEqual([
      [early.id, early.amount, 10_000],
    ]);
  });

  it('the buyer gets the cheque due after the sale, not the seller one', async () => {
    const rows = await monthCheques('mariam');
    expect(rows.map((r) => [r.id, r.amountFils, r.shareBp])).toEqual([
      [late.id, late.amount, 10_000],
    ]);
  });

  it('the month matches the same period asked as a date range', async () => {
    for (const who of Object.keys(PHONES) as OwnerKey[]) {
      const [y, m] = month.split('-').map(Number) as [number, number];
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const range = await w.json<{ items: ChequeRow[] }>(
        `/api/owner/cheques?from=${month}-01&to=${month}-${String(last).padStart(2, '0')}&limit=100`,
        { token: tok[who] },
      );
      const byMonth = await w.json<{ items: ChequeRow[] }>(
        `/api/owner/cheques?month=${month}&limit=100`,
        { token: tok[who] },
      );
      expect(byMonth.body.items.map((r) => r.id)).toEqual(range.body.items.map((r) => r.id));
    }
  });
});
