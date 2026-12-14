// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import * as XLSX from 'xlsx';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiCall, Routes } from '@/test/api';
import { at, renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function workbook(name: string, sheets: Record<string, Record<string, unknown>[]>): File {
  const wb = XLSX.utils.book_new();
  for (const [sheet, rows] of Object.entries(sheets))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheet);
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name);
}

const OWNERS_FILE = () =>
  workbook('owners.xlsx', {
    Owners: [
      {
        nameAr: 'سالم الكعبي',
        nameEn: 'Salem Al Kaabi',
        phoneE164: '050 123 4567',
        email: 'salem@example.ae',
        preferredLang: 'English',
      },
      { nameAr: 'نورة', nameEn: 'Noura', phoneE164: '12345', email: '', preferredLang: 'ar' },
    ],
    Tenants: [{ name: 'Bright Trading', phone: '0551112222', company: 'Bright LLC' }],
  });

async function upload(
  user: Awaited<ReturnType<typeof renderApp>>['user'],
  container: HTMLElement,
  file: File,
) {
  const input = container.ownerDocument.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  await user.upload(input, file);
}

describe('ImportPage', () => {
  it('maps columns, validates rows and commits the valid ones', async () => {
    const { api, user, container } = await renderApp('/import', {
      routes: {
        'POST /api/staff/import/commit': {
          rowsOk: 1,
          rowsFailed: 0,
          results: [{ row: 2, ok: true, note: 'Existing owner updated' }],
        },
      },
    });
    expect(await screen.findByText('No file chosen')).toBeTruthy();
    expect(screen.getByLabelText(/^Sheet/)).toHaveProperty('disabled', true);
    expect(screen.getByRole('link', { name: 'Download the template' }).getAttribute('href')).toBe(
      '/vamar-import-template.xlsx',
    );

    await upload(user, container, OWNERS_FILE());
    expect(await screen.findByText('owners.xlsx')).toBeTruthy();
    expect(screen.getByLabelText(/^Sheet/)).toHaveProperty('value', 'Owners');
    // Nothing is mapped yet, so every row fails validation.
    expect(screen.getByText('0 rows ready')).toBeTruthy();
    expect(screen.getByText('2 rows with errors')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import 0 rows' })).toHaveProperty('disabled', true);

    await user.click(screen.getByRole('button', { name: 'Map columns' }));
    expect(screen.getByLabelText(/^Name \(Arabic\)/)).toHaveProperty('value', 'nameAr');
    expect(screen.getByLabelText(/^Phone/)).toHaveProperty('value', 'phoneE164');
    expect(screen.getByText('1 rows ready')).toBeTruthy();
    const table = screen.getByRole('table');
    expect(within(table).getByText('+971501234567')).toBeTruthy();
    expect(within(table).getByText('en')).toBeTruthy();
    // Problems are named by the field's label, in the reader's language, not by zod.
    expect(
      within(table).getByText(/^Phone: Enter a UAE mobile number in international format/),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('Imported 1 rows. 0 failed.')).toBeTruthy();
    expect(screen.getByText('Existing owner updated')).toBeTruthy();
    const body = api.last('POST', '/api/staff/import/commit').body as Record<string, unknown>;
    expect(body).toMatchObject({
      target: 'owners',
      fileName: 'owners.xlsx',
      rows: [
        {
          row: 2,
          data: {
            nameAr: 'سالم الكعبي',
            nameEn: 'Salem Al Kaabi',
            phoneE164: '+971501234567',
            email: 'salem@example.ae',
            preferredLang: 'en',
          },
        },
      ],
    });
    // The same file, target, sheet and batch always get the same key.
    expect(body['idempotencyKey']).toMatch(/^[0-9a-f]{16}:owners:Owners:0$/);
    expect(screen.getByRole('button', { name: 'Import 1 rows' })).toHaveProperty('disabled', true);
  });

  it('offers owners only to the super admin: importing an owner gives app access', async () => {
    await renderApp('/import', { role: 'editor' });
    const target = await screen.findByLabelText(/^What does this sheet contain/);
    const values = within(target)
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(values).not.toContain('owners');
    expect(values).toContain('tenants');
    expect(target).toHaveProperty('value', 'buildings');
    expect(screen.getByText(/Owners are added by the super admin/)).toBeTruthy();
    cleanup();
    await renderApp('/import', { role: 'admin' });
    const forAdmin = await screen.findByLabelText(/^What does this sheet contain/);
    expect(forAdmin).toHaveProperty('value', 'owners');
  });

  it('switches sheet and target, and maps a column by hand', async () => {
    const { user, container } = await renderApp('/import', { lang: 'ar' });
    await upload(user, container, OWNERS_FILE());
    await screen.findByText('owners.xlsx');
    await user.selectOptions(screen.getByLabelText(/^الورقة/), 'Tenants');
    await user.selectOptions(screen.getByLabelText(/^ما الذي تحتويه/), 'tenants');
    expect(screen.getByRole('columnheader', { name: 'الشركة' })).toBeTruthy();
    expect(screen.getByLabelText(/^الشركة/)).toHaveProperty('value', 'company');
    await user.selectOptions(screen.getByLabelText(/^الشركة/), '');
    expect(within(screen.getByRole('table')).queryByText('Bright LLC')).toBeNull();
    expect(within(screen.getByRole('table')).getByText('+971551112222')).toBeTruthy();
  });

  it('shows the progress while sending and the earlier result of a repeated import', async () => {
    let finish: (v: unknown) => void = () => undefined;
    const { user, container } = await renderApp('/import', {
      routes: {
        'POST /api/staff/import/commit': () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      },
    });
    await upload(user, container, OWNERS_FILE());
    await user.click(await screen.findByRole('button', { name: 'Map columns' }));
    await user.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByRole('button', { name: 'Importing 0 of 1 rows…' })).toBeTruthy();
    finish({
      rowsOk: 0,
      rowsFailed: 1,
      results: [{ row: 2, ok: false, errors: ['phone already used by another owner'] }],
      alreadyDone: true,
    });
    expect(
      await screen.findByText(
        'This sheet was already imported; showing the earlier result. Imported 0 rows. 1 failed.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('phone already used by another owner')).toBeTruthy();
  });

  it('reviews every row of a sheet with its problems before anything is sent', async () => {
    const { api, user, container } = await renderApp('/import');
    await upload(user, container, OWNERS_FILE());
    await user.click(await screen.findByRole('button', { name: 'Map columns' }));
    expect(screen.getByRole('heading', { name: 'Review before importing' })).toBeTruthy();
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    // Each row says whether it is ready, and lists its own problems.
    expect(within(at(rows, 0)).getByText('Ready')).toBeTruthy();
    expect(within(at(rows, 1)).getByText('Has errors')).toBeTruthy();
    expect(within(at(rows, 1)).getByRole('listitem').textContent).toMatch(
      /^Phone: Enter a UAE mobile number/,
    );
    await user.click(screen.getByRole('checkbox', { name: 'Show only rows with errors' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
    expect(within(screen.getByRole('table')).getByText('Noura')).toBeTruthy();
    expect(within(screen.getByRole('table')).queryByText('Salem Al Kaabi')).toBeNull();
    expect(api.to('POST', '/api/staff/import/commit')).toEqual([]);
  });

  it('says so when no row of the sheet has errors', async () => {
    const { user, container } = await renderApp('/import');
    await upload(
      user,
      container,
      workbook('one.xlsx', {
        Owners: [{ nameAr: 'سالم', nameEn: 'Salem', phoneE164: '0501234567' }],
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Map columns' }));
    await user.click(screen.getByRole('checkbox', { name: 'Show only rows with errors' }));
    expect(screen.getByText('No row has errors.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('ImportPage manual entry', () => {
  async function manual(routes: Routes = {}, lang: 'ar' | 'en' = 'en') {
    const app = await renderApp('/import', { routes, lang });
    await app.user.click(
      await screen.findByRole('tab', { name: lang === 'en' ? 'Manual entry' : 'إدخال يدوي' }),
    );
    return app;
  }

  it('checks typed rows like a sheet, then commits the valid ones', async () => {
    const { api, user } = await manual({
      'POST /api/staff/import/commit': (c: ApiCall) => {
        const rows = (c.body as { rows: { row: number }[] }).rows;
        return {
          rowsOk: rows.length,
          rowsFailed: 0,
          results: rows.map((r) => ({ row: r.row, ok: true })),
        };
      },
    });
    expect(screen.getByRole('tab', { name: 'Manual entry' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    // No file needed: the sheet controls make way for the typed table.
    expect(screen.queryByText('No file chosen')).toBeNull();
    // The typed table and the review both have the target's columns.
    expect(screen.getAllByRole('columnheader', { name: 'Name (Arabic)' })).toHaveLength(2);
    // One empty row to start, and it is not valid yet.
    expect(screen.getByText('0 rows ready')).toBeTruthy();
    expect(screen.getByText('1 rows with errors')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import 0 rows' })).toHaveProperty('disabled', true);

    await user.type(screen.getByLabelText('Name (Arabic), row 1'), 'سالم الكعبي');
    await user.type(screen.getByLabelText('Name (English), row 1'), 'Salem Al Kaabi');
    await user.type(screen.getByLabelText('Phone, row 1'), '050 123 4567');
    await user.selectOptions(screen.getByLabelText('Language (ar/en), row 1'), 'en');
    await user.click(screen.getByRole('button', { name: 'Add row' }));
    await user.type(screen.getByLabelText('Name (Arabic), row 2'), 'نورة');
    await user.type(screen.getByLabelText('Name (English), row 2'), 'Noura');
    await user.type(screen.getByLabelText('Phone, row 2'), '12345');
    await user.click(screen.getByRole('button', { name: 'Add row' }));
    expect(screen.getByLabelText('Name (Arabic), row 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove row 3' }));
    expect(screen.queryByLabelText('Name (Arabic), row 3')).toBeNull();

    // The review shows the rows as they will be saved, with the same problems as a sheet's.
    expect(screen.getByText('1 rows ready')).toBeTruthy();
    expect(screen.getByText('1 rows with errors')).toBeTruthy();
    const review = at(screen.getAllByRole('table'), -1);
    expect(within(review).getByText('+971501234567')).toBeTruthy();
    expect(
      within(review).getByText(/^Phone: Enter a UAE mobile number in international format/),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('Imported 1 rows. 0 failed.')).toBeTruthy();
    const body = api.last('POST', '/api/staff/import/commit').body as Record<string, unknown>;
    expect(body).toMatchObject({
      target: 'owners',
      fileName: 'Manual entry',
      rows: [
        {
          row: 1,
          data: {
            nameAr: 'سالم الكعبي',
            nameEn: 'Salem Al Kaabi',
            phoneE164: '+971501234567',
            preferredLang: 'en',
          },
        },
      ],
    });
    expect(body['idempotencyKey']).toMatch(/^[0-9a-f]{16}:owners:manual:0$/);
    // The imported row leaves the table; the one with errors stays to be corrected.
    expect(screen.queryByDisplayValue('Salem Al Kaabi')).toBeNull();
    expect(screen.getByLabelText('Name (English), row 1')).toHaveProperty('value', 'Noura');
    await user.clear(screen.getByLabelText('Phone, row 1'));
    await user.type(screen.getByLabelText('Phone, row 1'), '0502223333');
    await user.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/import/commit')).toHaveLength(2);
    });
    expect(api.last('POST', '/api/staff/import/commit').body).toMatchObject({
      rows: [{ row: 1, data: { nameEn: 'Noura', phoneE164: '+971502223333' } }],
    });
  });

  it('keeps a row the server refused, with its reason, until it is corrected', async () => {
    const { user } = await manual({
      'POST /api/staff/import/commit': {
        rowsOk: 0,
        rowsFailed: 1,
        results: [{ row: 1, ok: false, errors: ['phone already used by another owner'] }],
      },
    });
    await user.type(screen.getByLabelText('Name (Arabic), row 1'), 'سالم');
    await user.type(screen.getByLabelText('Name (English), row 1'), 'Salem');
    await user.type(screen.getByLabelText('Phone, row 1'), '0501234567');
    await user.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('Imported 0 rows. 1 failed.')).toBeTruthy();
    expect(screen.getByText('phone already used by another owner')).toBeTruthy();
    expect(screen.getByText('Has errors')).toBeTruthy();
    expect(screen.getByLabelText('Name (English), row 1')).toHaveProperty('value', 'Salem');
    await user.type(screen.getByLabelText('Name (English), row 1'), ' K');
    expect(screen.queryByText('phone already used by another owner')).toBeNull();
    expect(screen.queryByText('Imported 0 rows. 1 failed.')).toBeNull();
  });

  it('types dates and choices for contracts and units, in Arabic', async () => {
    const { user } = await manual({}, 'ar');
    await user.selectOptions(screen.getByLabelText(/^ما الذي تحتويه/), 'contracts');
    const start = screen.getByLabelText('تاريخ البداية، الصف 1');
    expect(start.getAttribute('type')).toBe('date');
    fireEvent.change(start, { target: { value: '2026-01-01' } });
    expect(screen.getByLabelText('جوال المستأجر، الصف 1').getAttribute('dir')).toBe('ltr');
    const review = at(screen.getAllByRole('table'), -1);
    expect(within(review).getByText('2026-01-01')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText(/^ما الذي تحتويه/), 'units');
    const type = screen.getByLabelText('النوع، الصف 1');
    expect(within(type).getByRole('option', { name: 'فيلا' })).toBeTruthy();
    await user.selectOptions(type, 'villa');
    expect(within(at(screen.getAllByRole('table'), -1)).getByText('villa')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'مسح كل الصفوف' }));
    expect(screen.getByLabelText('النوع، الصف 1')).toHaveProperty('value', '');
  });

  it('downloads an empty sheet for the chosen target, which maps itself when imported', async () => {
    let saved: Blob | null = null;
    const urlStatics = URL as unknown as Record<string, unknown>;
    urlStatics['createObjectURL'] = vi.fn((b: Blob) => {
      saved = b;
      return 'blob:template';
    });
    urlStatics['revokeObjectURL'] = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const { user } = await renderApp('/import');
    await user.selectOptions(
      await screen.findByLabelText(/^What does this sheet contain/),
      'tenants',
    );
    await user.click(screen.getByRole('button', { name: 'Empty template for this sheet' }));
    await vi.waitFor(() => {
      expect(names).toEqual(['vamar-import-tenants.xlsx']);
    });
    const blob = saved as Blob | null;
    if (!blob) throw new Error('nothing saved');
    const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
    expect(wb.SheetNames).toEqual(['Tenants']);
    const rows = XLSX.utils.sheet_to_json<string[]>(at(Object.values(wb.Sheets), 0), {
      header: 1,
    });
    expect(rows).toEqual([
      [
        'name | Name',
        'phone | Phone',
        'email | Email',
        'company | Company',
        'emiratesId | Emirates ID',
        'passportNo | Passport no.',
        'nationality | Nationality',
      ],
    ]);
  });
});
