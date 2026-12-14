/**
 * v4: owner and tenant profile details, document kinds on files, the owner's documents list and
 * downloads, cheque file counts, and Vamar's contact details in settings.
 */
import { and, desc, eq, isNull, ne, notInArray, sql } from 'drizzle-orm';
import { schema } from '@vamar/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorld, TODAY, type TestWorld } from './harness.js';

let w: TestWorld;
let admin: string;
let editor: string;
let viewer: string;
let khalid: string;
let fatima: string;
let khalidId: string;
let fatimaId: string;
const MISSING = '00000000-0000-4000-8000-000000000000';
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

beforeAll(async () => {
  w = await createWorld();
  admin = await w.staffToken('admin@vamar.test');
  editor = await w.staffToken('entry@vamar.test');
  viewer = await w.staffToken('viewer@vamar.test');
  khalid = await w.ownerToken('+971500000001');
  fatima = await w.ownerToken('+971500000002');
  khalidId = w.ids.owners['+971500000001']!;
  fatimaId = w.ids.owners['+971500000002']!;
});
afterAll(() => w.close());

const send = <T = Record<string, unknown>>(
  method: string,
  path: string,
  body: unknown,
  token = editor,
) => w.json<T>(path, { method, body: JSON.stringify(body), token });

interface FileItem {
  id: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
  docKind: string | null;
}

async function upload(
  entityType: string,
  entityId: string,
  opts: { docKind?: string; token?: string; name?: string } = {},
) {
  const form = new FormData();
  form.set('entityType', entityType);
  form.set('entityId', entityId);
  if (opts.docKind !== undefined) form.set('docKind', opts.docKind);
  form.set('file', new File([PDF], opts.name ?? 'doc.pdf'));
  return w.json<FileItem & { error?: { code: string } }>('/api/staff/attachments', {
    method: 'POST',
    body: form,
    token: opts.token ?? editor,
  });
}

const PROFILE = {
  nameAr: 'سالم الكعبي',
  nameEn: 'Salem Al Kaabi',
  phoneE164: '+971507770001',
  email: 'salem@example.ae',
  emiratesId: '784-1980-7654321-2',
  passportNo: 'P9876543',
  nationality: 'UAE',
  altPhone: '+971557770002',
  address: 'Villa 12, Al Barsha, Dubai',
  bankName: 'Emirates NBD',
  bankAccountName: 'Salem Al Kaabi',
  iban: 'ae07 0331 2345 6789 0123 456',
  bankAccountNo: '1012345678901',
  notes: 'Prefers calls after 5 pm',
};

describe('owners: who gives access, and the profile details', () => {
  let ownerId: string;

  it('only the admin creates an owner; data entry and viewers are refused', async () => {
    expect((await send('POST', '/api/staff/owners', PROFILE, editor)).status).toBe(403);
    expect((await send('POST', '/api/staff/owners', PROFILE, viewer)).status).toBe(403);
    const r = await send<typeof PROFILE & { id: string; status: string }>(
      'POST',
      '/api/staff/owners',
      PROFILE,
      admin,
    );
    expect(r.status).toBe(201);
    ownerId = r.body.id;
    expect(r.body.status).toBe('invited');
    // The IBAN is stored without spaces, upper case.
    expect(r.body.iban).toBe('AE070331234567890123456');
    const [log] = await w.db
      .select({ after: schema.auditLog.after })
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.action, 'owner.create'), eq(schema.auditLog.entityId, ownerId)),
      );
    expect((log?.after as { iban: string }).iban).toBe('AE070331234567890123456');
  });

  it('the detail and the list return every profile field', async () => {
    const d = await w.json<Record<string, unknown>>(`/api/staff/owners/${ownerId}`, {
      token: viewer,
    });
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ ...PROFILE, iban: 'AE070331234567890123456' });
    const l = await w.json<{ items: Record<string, unknown>[] }>('/api/staff/owners?search=Salem', {
      token: viewer,
    });
    expect(l.body.items).toHaveLength(1);
    expect(l.body.items[0]).toMatchObject({
      id: ownerId,
      emiratesId: PROFILE.emiratesId,
      passportNo: PROFILE.passportNo,
      nationality: 'UAE',
      altPhone: PROFILE.altPhone,
      address: PROFILE.address,
      bankName: PROFILE.bankName,
      bankAccountName: PROFILE.bankAccountName,
      iban: 'AE070331234567890123456',
      bankAccountNo: PROFILE.bankAccountNo,
      notes: PROFILE.notes,
      unitCount: 0,
    });
  });

  it('search matches email, second phone, Emirates ID and passport number', async () => {
    for (const term of ['salem@example', '557770002', '7654321', 'p98765']) {
      const l = await w.json<{ items: { id: string }[] }>(
        `/api/staff/owners?search=${encodeURIComponent(term)}`,
        { token: viewer },
      );
      expect(l.status).toBe(200);
      expect(l.body.items.map((i) => i.id)).toEqual([ownerId]);
    }
  });

  it('data entry updates the profile; fields the request leaves out stay as they were', async () => {
    const r = await send('PATCH', `/api/staff/owners/${ownerId}`, {
      nationality: 'Oman',
      iban: 'gb82 west 1234 5698 7654 32',
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      ...PROFILE,
      nationality: 'Oman',
      iban: 'GB82WEST12345698765432',
    });
    const cleared = await send('PATCH', `/api/staff/owners/${ownerId}`, {
      bankAccountNo: null,
    });
    expect(cleared.body).toMatchObject({
      emiratesId: PROFILE.emiratesId,
      address: PROFILE.address,
      notes: PROFILE.notes,
      iban: 'GB82WEST12345698765432',
      bankAccountNo: null,
    });
    const bad = await send('PATCH', `/api/staff/owners/${ownerId}`, { iban: 'not an iban' });
    expect(bad.status).toBe(422);
    const [log] = await w.db
      .select({ before: schema.auditLog.before, after: schema.auditLog.after })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, 'owner.update'), eq(schema.auditLog.entityId, ownerId)))
      .orderBy(desc(schema.auditLog.at))
      .limit(1);
    expect((log?.before as { bankAccountNo: string }).bankAccountNo).toBe(PROFILE.bankAccountNo);
    expect((log?.after as { bankAccountNo: string | null }).bankAccountNo).toBeNull();
  });

  it('only the admin enables or disables an owner', async () => {
    const path = `/api/staff/owners/${ownerId}/status`;
    expect((await send('POST', path, { status: 'active' }, editor)).status).toBe(403);
    expect((await send('POST', path, { status: 'active' }, viewer)).status).toBe(403);
    const r = await send<{ status: string }>('POST', path, { status: 'active' }, admin);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('active');
  });
});

interface TenantRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  emiratesId: string | null;
  passportNo: string | null;
  nationality: string | null;
  notes: string;
  contractsCount: number;
  currentContract: {
    id: string;
    unitId: string;
    unitNo: string;
    buildingId: string;
    buildingNameAr: string;
    buildingNameEn: string;
    startDate: string;
    endDate: string;
    status: string;
  } | null;
}

describe('tenants: profile details, contracts count and the tenant page', () => {
  let tenantId: string;

  it('creates a tenant with ID details and finds it by them', async () => {
    const r = await send<TenantRow>('POST', '/api/staff/tenants', {
      name: 'Noura Tenant',
      phone: '+971528880001',
      email: 'noura@example.ae',
      emiratesId: '784-1992-1112223-4',
      passportNo: 'K1234567',
      nationality: 'Jordan',
    });
    expect(r.status).toBe(201);
    tenantId = r.body.id;
    expect(r.body).toMatchObject({ emiratesId: '784-1992-1112223-4', nationality: 'Jordan' });
    for (const term of ['Noura', '528880001', 'noura@example', '1112223', 'k12345']) {
      const l = await w.json<{ items: TenantRow[] }>(
        `/api/staff/tenants?search=${encodeURIComponent(term)}`,
        { token: viewer },
      );
      expect(l.body.items.map((t) => t.id)).toEqual([tenantId]);
      expect(l.body.items[0]).toMatchObject({ contractsCount: 0, currentContract: null });
    }
  });

  it('a partial update leaves the other details alone', async () => {
    const r = await send<TenantRow>('PATCH', `/api/staff/tenants/${tenantId}`, {
      company: 'Noura Trading',
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      company: 'Noura Trading',
      phone: '+971528880001',
      emiratesId: '784-1992-1112223-4',
      passportNo: 'K1234567',
      nationality: 'Jordan',
    });
    const bad = await send('PATCH', `/api/staff/tenants/${tenantId}`, { passportNo: 'x!' });
    expect(bad.status).toBe(422);
  });

  it('the list gives each tenant its contracts count and current contract', async () => {
    const [active] = await w.db
      .select({ tenantId: schema.contracts.tenantId })
      .from(schema.contracts)
      .where(eq(schema.contracts.status, 'active'))
      .limit(1);
    const tenant = await w.db.query.tenants.findFirst({
      where: eq(schema.tenants.id, active!.tenantId),
    });
    const all = await w.db
      .select()
      .from(schema.contracts)
      .where(eq(schema.contracts.tenantId, tenant!.id))
      .orderBy(desc(schema.contracts.startDate));
    const l = await w.json<{ items: TenantRow[] }>(
      `/api/staff/tenants?search=${encodeURIComponent(tenant!.name)}`,
      { token: viewer },
    );
    const item = l.body.items.find((t) => t.id === tenant!.id)!;
    expect(item.contractsCount).toBe(all.length);
    const current = all.find((c) => c.status === 'active')!;
    expect(Object.keys(item.currentContract!).sort()).toEqual(
      [
        'id',
        'unitId',
        'unitNo',
        'buildingId',
        'buildingNameAr',
        'buildingNameEn',
        'startDate',
        'endDate',
        'status',
      ].sort(),
    );
    expect(item.currentContract).toMatchObject({
      id: current.id,
      unitId: current.unitId,
      startDate: current.startDate,
      endDate: current.endDate,
      status: 'active',
    });

    const d = await w.json<TenantRow & { contracts: Record<string, unknown>[] }>(
      `/api/staff/tenants/${tenant!.id}`,
      { token: viewer },
    );
    expect(d.status).toBe(200);
    expect(d.body.name).toBe(tenant!.name);
    expect(d.body.contracts.map((c) => c['id'])).toEqual(all.map((c) => c.id));
    expect(Object.keys(d.body.contracts[0]!).sort()).toEqual(
      [
        'id',
        'status',
        'startDate',
        'endDate',
        'annualRentFils',
        'unitId',
        'unitNo',
        'buildingId',
        'buildingNameAr',
        'buildingNameEn',
      ].sort(),
    );
  });

  it('the tenant page is 404 for an unknown tenant and needs a staff token', async () => {
    expect((await w.request(`/api/staff/tenants/${MISSING}`, { token: viewer })).status).toBe(404);
    expect((await w.request(`/api/staff/tenants/${tenantId}`, { token: khalid })).status).toBe(403);
    const fresh = await w.json<TenantRow & { contracts: unknown[] }>(
      `/api/staff/tenants/${tenantId}`,
      { token: viewer },
    );
    expect(fresh.body.contracts).toEqual([]);
  });

  it('the contract detail carries the tenant profile', async () => {
    const [c] = await w.db.select().from(schema.contracts).limit(1);
    await send('PATCH', `/api/staff/tenants/${c!.tenantId}`, {
      emiratesId: '784-1990-5556667-8',
      passportNo: 'Z7654321',
      nationality: 'India',
    });
    const d = await w.json<{ tenant: Record<string, unknown> }>(`/api/staff/contracts/${c!.id}`, {
      token: viewer,
    });
    expect(d.body.tenant).toMatchObject({
      id: c!.tenantId,
      emiratesId: '784-1990-5556667-8',
      passportNo: 'Z7654321',
      nationality: 'India',
    });
    for (const k of ['name', 'phone', 'email', 'company']) expect(d.body.tenant).toHaveProperty(k);
  });
});

describe('attachments: owner and tenant files, document kinds', () => {
  it('uploads to an owner and a tenant, with and without a kind', async () => {
    const withKind = await upload('owner', fatimaId, { docKind: 'passport' });
    expect(withKind.status).toBe(201);
    expect(withKind.body.docKind).toBe('passport');
    const plain = await upload('owner', fatimaId, { docKind: '' });
    expect(plain.status).toBe(201);
    expect(plain.body.docKind).toBeNull();
    const [t] = await w.db.select({ id: schema.tenants.id }).from(schema.tenants).limit(1);
    const tenantFile = await upload('tenant', t!.id, { docKind: 'emirates_id' });
    expect(tenantFile.status).toBe(201);

    const l = await w.json<{ items: FileItem[] }>(
      `/api/staff/attachments?entityType=owner&entityId=${fatimaId}`,
      { token: viewer },
    );
    expect(l.body.items.map((i) => [i.id, i.docKind])).toEqual([
      [withKind.body.id, 'passport'],
      [plain.body.id, null],
    ]);
    const tl = await w.json<{ items: FileItem[] }>(
      `/api/staff/attachments?entityType=tenant&entityId=${t!.id}`,
      { token: viewer },
    );
    expect(tl.body.items[0]).toMatchObject({ id: tenantFile.body.id, docKind: 'emirates_id' });
  });

  it('refuses an unknown kind, a missing owner and a viewer', async () => {
    const bad = await upload('owner', fatimaId, { docKind: 'selfie' });
    expect(bad.status).toBe(422);
    expect(bad.body.error?.code).toBe('validation');
    expect((await upload('owner', MISSING)).status).toBe(404);
    expect((await upload('tenant', MISSING)).status).toBe(404);
    expect((await upload('owner', fatimaId, { token: viewer })).status).toBe(403);
  });

  it('PATCH sets and clears the kind, is audited, and is for data entry', async () => {
    const up = await upload('owner', fatimaId);
    const path = `/api/staff/attachments/${up.body.id}`;
    const set = await send<FileItem>('PATCH', path, { docKind: 'bank_letter' });
    expect(set.status).toBe(200);
    expect(set.body).toEqual({
      id: up.body.id,
      fileName: 'doc.pdf',
      mime: 'application/pdf',
      sizeBytes: PDF.length,
      createdAt: up.body.createdAt,
      docKind: 'bank_letter',
    });
    const cleared = await send<FileItem>('PATCH', path, { docKind: null });
    expect(cleared.body.docKind).toBeNull();
    expect((await send('PATCH', path, { docKind: 'selfie' })).status).toBe(422);
    expect((await send('PATCH', path, {})).status).toBe(422);
    expect((await send('PATCH', path, { docKind: 'visa' }, viewer)).status).toBe(403);
    expect(
      (await send('PATCH', `/api/staff/attachments/${MISSING}`, { docKind: 'visa' })).status,
    ).toBe(404);
    const logs = await w.db
      .select({ before: schema.auditLog.before, after: schema.auditLog.after })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, 'attachment.update'),
          eq(schema.auditLog.entityId, fatimaId),
        ),
      )
      .orderBy(schema.auditLog.at);
    expect(logs.map((l) => (l.after as { docKind: string | null }).docKind)).toEqual([
      'bank_letter',
      null,
    ]);
    expect((logs[1]?.before as { docKind: string }).docKind).toBe('bank_letter');
  });
});

/** A non-draft cheque on a unit the owner holds now. */
async function ownedCheque(ownerId: string) {
  const [row] = await w.db
    .select({
      id: schema.cheques.id,
      chequeNo: schema.cheques.chequeNo,
      contractId: schema.contracts.id,
      unitId: schema.contracts.unitId,
      startDate: schema.contracts.startDate,
      endDate: schema.contracts.endDate,
      tenantId: schema.contracts.tenantId,
    })
    .from(schema.cheques)
    .innerJoin(schema.contracts, eq(schema.contracts.id, schema.cheques.contractId))
    .innerJoin(schema.unitOwnerships, eq(schema.unitOwnerships.unitId, schema.contracts.unitId))
    .where(
      and(
        eq(schema.unitOwnerships.ownerId, ownerId),
        isNull(schema.unitOwnerships.toDate),
        ne(schema.contracts.status, 'draft'),
        sql`${schema.cheques.chequeNo} is not null`,
      ),
    )
    .limit(1);
  return row!;
}

/** A cheque, contract and unit the owner holds no share in, now or ever. */
async function strangerCheque(ownerId: string) {
  const held = w.db
    .select({ u: schema.unitOwnerships.unitId })
    .from(schema.unitOwnerships)
    .where(eq(schema.unitOwnerships.ownerId, ownerId));
  const [row] = await w.db
    .select({
      id: schema.cheques.id,
      contractId: schema.contracts.id,
      unitId: schema.contracts.unitId,
    })
    .from(schema.cheques)
    .innerJoin(schema.contracts, eq(schema.contracts.id, schema.cheques.contractId))
    .where(and(notInArray(schema.contracts.unitId, held), ne(schema.contracts.status, 'draft')))
    .limit(1);
  return row!;
}

describe('cheques: contract dates, tenant and file count', () => {
  interface StaffCheque {
    id: string;
    tenantName: string | null;
    contractId: string;
    contractStartDate: string;
    contractEndDate: string;
    attachmentCount: number;
  }

  it('list and detail carry the contract dates, tenant name and number of files', async () => {
    const [fresh] = await w.db
      .select({
        id: schema.cheques.id,
        contractId: schema.cheques.contractId,
        start: schema.contracts.startDate,
        end: schema.contracts.endDate,
        unitId: schema.contracts.unitId,
      })
      .from(schema.cheques)
      .innerJoin(schema.contracts, eq(schema.contracts.id, schema.cheques.contractId))
      .where(
        and(
          isNull(schema.cheques.imageKey),
          ne(schema.contracts.status, 'draft'),
          sql`not exists (select 1 from attachments a where a.entity_id = ${schema.cheques.id})`,
        ),
      )
      .limit(1);
    const detail = () =>
      w.json<StaffCheque>(`/api/staff/cheques/${fresh!.id}`, { token: viewer }).then((r) => r.body);
    expect(await detail()).toMatchObject({
      contractId: fresh!.contractId,
      contractStartDate: fresh!.start,
      contractEndDate: fresh!.end,
      attachmentCount: 0,
    });
    expect(typeof (await detail()).tenantName).toBe('string');

    // The image upload keeps one file row: the image counts once, and a replaced image goes.
    const image = async () => {
      const form = new FormData();
      form.set('file', new File([PNG], 'cheque.png'));
      return w.request(`/api/staff/cheques/${fresh!.id}/image`, {
        method: 'POST',
        body: form,
        token: editor,
      });
    };
    expect((await image()).status).toBe(201);
    expect((await detail()).attachmentCount).toBe(1);
    expect((await image()).status).toBe(201);
    await w.flush();
    expect((await detail()).attachmentCount).toBe(1);
    expect((await upload('cheque', fresh!.id, { docKind: 'cheque_copy' })).status).toBe(201);
    expect((await detail()).attachmentCount).toBe(2);

    const l = await w.json<{ items: StaffCheque[] }>(
      `/api/staff/cheques?unitId=${fresh!.unitId}&limit=100`,
      { token: viewer },
    );
    expect(l.body.items.find((i) => i.id === fresh!.id)).toMatchObject({
      contractId: fresh!.contractId,
      contractStartDate: fresh!.start,
      contractEndDate: fresh!.end,
      attachmentCount: 2,
    });
  });

  it('an older image with no file row of its own counts as one file', async () => {
    const [q] = await w.db
      .select({ id: schema.cheques.id })
      .from(schema.cheques)
      .where(
        and(
          isNull(schema.cheques.imageKey),
          sql`not exists (select 1 from attachments a where a.entity_id = ${schema.cheques.id})`,
        ),
      )
      .limit(1);
    await w.db
      .update(schema.cheques)
      .set({ imageKey: `cheque/${q!.id}/older.png` })
      .where(eq(schema.cheques.id, q!.id));
    const d = await w.json<StaffCheque>(`/api/staff/cheques/${q!.id}`, { token: viewer });
    expect(d.body.attachmentCount).toBe(1);
  });
});

interface OwnerDocument extends FileItem {
  source: 'profile' | 'contract' | 'cheque' | 'unit';
  unitId: string | null;
  unitNo: string | null;
  buildingNameAr: string | null;
  buildingNameEn: string | null;
  label: string | null;
}

describe('owner app: profile, cheque files and documents', () => {
  it('/me returns the owner their own profile, never the staff notes', async () => {
    await send('PATCH', `/api/staff/owners/${khalidId}`, {
      emiratesId: '784-1975-1234567-1',
      iban: 'AE07 0331 2345 6789 0123 456',
      address: 'Jumeirah 1',
      notes: 'Internal: VIP',
    });
    const me = await w.json<Record<string, unknown>>('/api/owner/me', { token: khalid });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      id: khalidId,
      emiratesId: '784-1975-1234567-1',
      iban: 'AE070331234567890123456',
      address: 'Jumeirah 1',
      passportNo: null,
      nationality: null,
      altPhone: null,
      bankName: null,
      bankAccountName: null,
      bankAccountNo: null,
    });
    expect(me.body).toHaveProperty('email');
    expect(me.body).not.toHaveProperty('notes');
    expect(JSON.stringify(me.body)).not.toContain('VIP');
  });

  it('the cheque detail has the contract dates, tenant name and its files', async () => {
    const q = await ownedCheque(khalidId);
    const file = await upload('cheque', q.id, { docKind: 'cheque_copy', name: 'copy.pdf' });
    const d = await w.json<{
      contractStartDate: string;
      contractEndDate: string;
      tenantName: string;
      files: FileItem[];
    }>(`/api/owner/cheques/${q.id}`, { token: khalid });
    expect(d.status).toBe(200);
    expect(d.body.contractStartDate).toBe(q.startDate);
    expect(d.body.contractEndDate).toBe(q.endDate);
    expect(typeof d.body.tenantName).toBe('string');
    const f = d.body.files.find((x) => x.id === file.body.id);
    expect(f).toMatchObject({
      fileName: 'copy.pdf',
      mime: 'application/pdf',
      sizeBytes: PDF.length,
    });
    expect(Object.keys(f!)).toEqual(
      expect.arrayContaining(['id', 'fileName', 'mime', 'sizeBytes', 'createdAt']),
    );
    const dl = await w.request(`/api/owner/attachments/${file.body.id}`, { token: khalid });
    expect(dl.status).toBe(200);
    // Another owner can neither open the cheque nor its file.
    expect((await w.request(`/api/owner/cheques/${q.id}`, { token: fatima })).status).toBe(404);
  });

  it("the cheque's own photo or PDF is the cheque image, with its type, and not listed again", async () => {
    const q = await ownedCheque(khalidId);
    interface Detail {
      hasImage: boolean;
      imageMime: string | null;
      files: FileItem[];
    }
    const detail = async () =>
      (await w.json<Detail>(`/api/owner/cheques/${q.id}`, { token: khalid })).body;
    const put = async (bytes: typeof PDF, name: string) => {
      const form = new FormData();
      form.set('file', new File([bytes], name));
      const r = await w.request(`/api/staff/cheques/${q.id}/image`, {
        method: 'POST',
        body: form,
        token: editor,
      });
      expect(r.status).toBe(201);
      await w.flush();
    };
    await put(PDF, 'cheque.pdf');
    let d = await detail();
    expect(d).toMatchObject({ hasImage: true, imageMime: 'application/pdf' });
    expect(d.files.some((f) => f.fileName === 'cheque.pdf')).toBe(false);
    const extra = await upload('cheque', q.id, { docKind: 'cheque_copy', name: 'copy.pdf' });
    await put(PNG, 'cheque.png');
    d = await detail();
    expect(d.imageMime).toBe('image/png');
    // Other tests share this cheque: only this test's files are checked.
    expect(d.files.map((f) => f.id)).toContain(extra.body.id);
    expect(d.files.some((f) => f.fileName === 'cheque.png' || f.fileName === 'cheque.pdf')).toBe(
      false,
    );
  });

  it('documents: own profile, units, contracts and cheques in scope; nothing else', async () => {
    const q = await ownedCheque(khalidId);
    const away = await strangerCheque(khalidId);
    const [tenantOfMine] = await w.db
      .select({ id: schema.tenants.id })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, q.tenantId));

    const mine = {
      profile: await upload('owner', khalidId, { docKind: 'emirates_id' }),
      unit: await upload('unit', q.unitId, { docKind: 'title_deed' }),
      contract: await upload('contract', q.contractId, { docKind: 'tenancy_contract' }),
      cheque: await upload('cheque', q.id),
    };
    const notMine = {
      otherProfile: await upload('owner', fatimaId, { docKind: 'passport' }),
      tenant: await upload('tenant', tenantOfMine!.id, { docKind: 'emirates_id' }),
      unit: await upload('unit', away.unitId),
      contract: await upload('contract', away.contractId),
      cheque: await upload('cheque', away.id),
    };
    for (const r of [...Object.values(mine), ...Object.values(notMine)]) expect(r.status).toBe(201);

    const docs = await w.json<{ items: OwnerDocument[] }>('/api/owner/documents', {
      token: khalid,
    });
    expect(docs.status).toBe(200);
    const byId = new Map(docs.body.items.map((d) => [d.id, d]));
    expect(byId.get(mine.profile.body.id)).toMatchObject({
      source: 'profile',
      docKind: 'emirates_id',
      unitId: null,
      unitNo: null,
      buildingNameAr: null,
      buildingNameEn: null,
      label: null,
    });
    expect(byId.get(mine.unit.body.id)).toMatchObject({
      source: 'unit',
      docKind: 'title_deed',
      unitId: q.unitId,
      label: null,
    });
    expect(byId.get(mine.unit.body.id)?.unitNo).toBeTruthy();
    expect(byId.get(mine.unit.body.id)?.buildingNameEn).toBeTruthy();
    expect(byId.get(mine.contract.body.id)).toMatchObject({
      source: 'contract',
      unitId: q.unitId,
      label: `${q.startDate} – ${q.endDate}`,
    });
    expect(byId.get(mine.cheque.body.id)).toMatchObject({
      source: 'cheque',
      unitId: q.unitId,
      label: q.chequeNo,
      docKind: null,
    });
    for (const r of Object.values(notMine)) expect(byId.has(r.body.id)).toBe(false);
    expect(docs.body.items.some((d) => (d.source as string) === 'tenant')).toBe(false);
    // Newest first.
    const times = docs.body.items.map((d) => Date.parse(d.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    // The download route agrees with the list, file by file.
    for (const r of Object.values(mine))
      expect(
        (await w.request(`/api/owner/attachments/${r.body.id}`, { token: khalid })).status,
      ).toBe(200);
    for (const r of Object.values(notMine))
      expect(
        (await w.request(`/api/owner/attachments/${r.body.id}`, { token: khalid })).status,
      ).toBe(404);
    expect((await w.request(`/api/owner/attachments/${MISSING}`, { token: khalid })).status).toBe(
      404,
    );

    // Fatima sees her own profile file and not Khalid's.
    const hers = await w.json<{ items: OwnerDocument[] }>('/api/owner/documents', {
      token: fatima,
    });
    const hersIds = new Set(hers.body.items.map((d) => d.id));
    expect(hersIds.has(notMine.otherProfile.body.id)).toBe(true);
    expect(hersIds.has(mine.profile.body.id)).toBe(false);
    expect(
      (await w.request(`/api/owner/attachments/${mine.profile.body.id}`, { token: fatima })).status,
    ).toBe(404);
    // Tenant files stay out of every owner's reach.
    expect(hers.body.items.some((d) => d.id === notMine.tenant.body.id)).toBe(false);
    expect(
      (await w.request(`/api/owner/attachments/${notMine.tenant.body.id}`, { token: fatima }))
        .status,
    ).toBe(404);
  });

  it("a draft contract's files stay with staff until it is signed", async () => {
    const q = await ownedCheque(khalidId);
    const [draft] = await w.db
      .insert(schema.contracts)
      .values({
        unitId: q.unitId,
        tenantId: q.tenantId,
        startDate: '2027-06-01',
        endDate: '2028-05-31',
        annualRentFils: 9_000_000,
        chequeCount: 4,
        status: 'draft',
      })
      .returning({ id: schema.contracts.id });
    const file = await upload('contract', draft!.id);
    expect(file.status).toBe(201);
    const docs = await w.json<{ items: OwnerDocument[] }>('/api/owner/documents', {
      token: khalid,
    });
    expect(docs.body.items.some((d) => d.id === file.body.id)).toBe(false);
    expect(
      (await w.request(`/api/owner/attachments/${file.body.id}`, { token: khalid })).status,
    ).toBe(404);
  });

  it('a unit sold on leaves its files with the new owner', async () => {
    const q = await ownedCheque(khalidId);
    const file = await upload('unit', q.unitId);
    expect(
      (await w.request(`/api/owner/attachments/${file.body.id}`, { token: khalid })).status,
    ).toBe(200);
    await w.db
      .update(schema.unitOwnerships)
      .set({ toDate: TODAY })
      .where(
        and(
          eq(schema.unitOwnerships.unitId, q.unitId),
          eq(schema.unitOwnerships.ownerId, khalidId),
          isNull(schema.unitOwnerships.toDate),
        ),
      );
    expect(
      (await w.request(`/api/owner/attachments/${file.body.id}`, { token: khalid })).status,
    ).toBe(404);
    const docs = await w.json<{ items: OwnerDocument[] }>('/api/owner/documents', {
      token: khalid,
    });
    expect(docs.body.items.some((d) => d.id === file.body.id)).toBe(false);
  });

  it('documents need an owner token', async () => {
    expect((await w.request('/api/owner/documents')).status).toBe(401);
    expect((await w.request('/api/owner/documents', { token: admin })).status).toBe(403);
  });
});

describe('settings: Vamar contact details', () => {
  const CONTACT = {
    contactPhone: '+97142221133',
    contactWhatsapp: '+971501112233',
    contactEmail: 'info@example.ae',
    contactAddress: 'Business Bay, Dubai',
  };

  it('the admin saves them, staff read them back and owners receive them', async () => {
    const before = await w.json<Record<string, unknown>>('/api/staff/settings', { token: viewer });
    expect(before.body).toMatchObject({
      contactPhone: '',
      contactWhatsapp: '',
      contactEmail: '',
      contactAddress: '',
    });
    expect((await send('PATCH', '/api/staff/settings', CONTACT, editor)).status).toBe(403);
    const saved = await send('PATCH', '/api/staff/settings', CONTACT, admin);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject(CONTACT);
    const back = await w.json<Record<string, unknown>>('/api/staff/settings', { token: viewer });
    expect(back.body).toMatchObject(CONTACT);
    const me = await w.json<{ settings: Record<string, unknown> }>('/api/owner/me', {
      token: fatima,
    });
    expect(me.body.settings).toMatchObject(CONTACT);

    // An empty value clears a line; a malformed one is refused.
    const cleared = await send('PATCH', '/api/staff/settings', { contactWhatsapp: '' }, admin);
    expect(cleared.body).toMatchObject({ ...CONTACT, contactWhatsapp: '' });
    expect(
      (await send('PATCH', '/api/staff/settings', { contactEmail: 'not-an-email' }, admin)).status,
    ).toBe(422);
  });
});
