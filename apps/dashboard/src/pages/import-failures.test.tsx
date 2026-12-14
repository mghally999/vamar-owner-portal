// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import * as XLSX from 'xlsx';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Batch from '@/lib/batch';
import { apiError, type ApiCall, type Routes } from '@/test/api';
import { renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));
// One row per batch, so a two-row sheet is sent in two requests.
vi.mock('@/lib/batch', async (importOriginal) => ({
  ...(await importOriginal<typeof Batch>()),
  IMPORT_BATCH_SIZE: 1,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The page loads lazily: wait for its file input. */
async function fileInput(doc: Document): Promise<HTMLInputElement> {
  return vi.waitFor(
    () => {
      const input = doc.querySelector<HTMLInputElement>('input[type="file"]');
      if (!input) throw new Error('no file input');
      return input;
    },
    { timeout: 30_000 },
  );
}

function workbook(rows: Record<string, unknown>[]): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Tenants');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], 'tenants.xlsx');
}

const TENANTS = () =>
  workbook([
    { name: 'Bright Trading', phone: '0551112222' },
    { name: 'Gulf Foods', phone: '0552223333' },
  ]);

async function start(routes: Routes, file = TENANTS(), lang: 'ar' | 'en' = 'en') {
  const app = await renderApp('/import', { routes, lang });
  const input = await fileInput(app.container.ownerDocument);
  await app.user.upload(input, file);
  await screen.findByText(file.name);
  return app;
}

async function mapTenants(user: Awaited<ReturnType<typeof renderApp>>['user'], lang = 'en') {
  await user.selectOptions(
    screen.getByLabelText(lang === 'en' ? /^What does this sheet contain/ : /^ما الذي تحتويه/),
    'tenants',
  );
}

describe('ImportPage failures', () => {
  it('says how many batches were saved when a later one fails, refreshes, and can send again', async () => {
    let call = 0;
    const { api, user, queryClient } = await start({
      'POST /api/staff/import/commit': (c: ApiCall) => {
        call += 1;
        const body = c.body as { rows: { row: number }[] };
        if (call === 2) throw new TypeError('Failed to fetch');
        return {
          rowsOk: 1,
          rowsFailed: 0,
          results: [{ row: body.rows[0]?.row ?? 0, ok: true }],
          alreadyDone: call > 2 && body.rows[0]?.row === 2,
        };
      },
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await mapTenants(user);
    await user.click(screen.getByRole('button', { name: 'Import 2 rows' }));
    expect(
      await screen.findByText(
        /^The import stopped after 1 of 2 batches: The server could not be reached\./,
      ),
    ).toBeTruthy();
    // The first batch is saved: the other pages are refreshed.
    expect(invalidate).toHaveBeenCalled();
    // Sending again uses the same keys, so the saved batch is skipped by the server.
    const again = screen.getByRole('button', { name: 'Import 2 rows' });
    expect(again).toHaveProperty('disabled', false);
    await user.click(again);
    expect(await screen.findByText(/Imported 2 rows\. 0 failed\./)).toBeTruthy();
    const keys = api
      .to('POST', '/api/staff/import/commit')
      .map((c) => (c.body as { idempotencyKey: string }).idempotencyKey);
    expect(keys[2]).toBe(keys[0]);
    expect(screen.queryByText(/The import stopped/)).toBeNull();
  });

  it('shows why the first batch was refused, in Arabic, without the server text', async () => {
    const { user } = await start(
      {
        'POST /api/staff/import/commit': apiError(403, 'forbidden', 'Editors only'),
      },
      TENANTS(),
      'ar',
    );
    await mapTenants(user, 'ar');
    await user.click(screen.getByRole('button', { name: /استيراد 2/ }));
    expect(await screen.findByText('توقف الاستيراد: ليست لديك صلاحية لهذا الإجراء.')).toBeTruthy();
    expect(screen.queryByText('Editors only')).toBeNull();
  });

  it('says so when the file cannot be read', async () => {
    const app = await renderApp('/import');
    const input = await fileInput(app.container.ownerDocument);
    const broken = new File(['not a workbook'], 'broken.xlsx');
    Object.defineProperty(broken, 'arrayBuffer', {
      value: () => Promise.reject(new Error('unreadable')),
    });
    await app.user.upload(input, broken);
    expect(
      await screen.findByText(
        'This file could not be read. Save it as .xlsx from Excel and choose it again.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('No file chosen')).toBeTruthy();
  });

  it('names the problems of a row by field label in the reader language', async () => {
    const { user } = await start(
      {},
      workbook([
        { name: '', phone: '0551112222' },
        { name: 'Gulf Foods', phone: '+1' },
      ]),
      'ar',
    );
    await mapTenants(user, 'ar');
    const table = screen.getByRole('table');
    expect(within(table).getByText('الاسم: هذا الحقل مطلوب.')).toBeTruthy();
    expect(
      within(table).getByText(
        'الهاتف: أدخل رقم جوال إماراتياً بالصيغة الدولية، مثل \u2066+971501234567\u2069.',
      ),
    ).toBeTruthy();
    expect(within(table).queryByText(/Invalid|expected/)).toBeNull();
  });
});
