/**
 * Excel import: parse in the browser (SheetJS), pick the sheet and target, map columns, dry-run
 * with the shared zod schemas, then commit in one request with an idempotency key.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type * as Xlsx from 'xlsx';
import type { WorkBook } from 'xlsx';

// SheetJS is ~400 KB; it is loaded only when a file is chosen, never in the main bundle.
let xlsx: typeof Xlsx | null = null;
const loadXlsx = async () => (xlsx ??= await import('xlsx'));
import { actionErrorKey } from '@/lib/action-errors';
import { request } from '@/lib/api';
import { IMPORT_BATCH_SIZE } from '@/lib/batch';
import { issueMessageKey, kindOfField } from '@/lib/form-errors';
import { useI18n } from '@/lib/i18n';
import {
  autoMapColumns,
  cellText,
  FIELDS,
  fileFingerprint,
  IMPORT_TARGETS,
  importBatches,
  rowIssue,
  SCHEMAS,
  shapeRow,
  type Target,
} from '@/lib/import-rows';
import type { MessageKey } from '@/lib/messages';
import { Button, Card, Field, PageHeader, SectionTitle, Select, Toast } from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { ResponsiveTable } from '@/ui/responsive-table';

export function ImportPage() {
  const { t, lang, pick } = useI18n();
  const qc = useQueryClient();
  const [failure, setFailure] = useState<string | null>(null);
  const [wb, setWb] = useState<WorkBook | null>(null);
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState('');
  const [target, setTarget] = useState<Target>('owners');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{
    rowsOk: number;
    rowsFailed: number;
    results: { row: number; ok: boolean; errors?: string[]; note?: string }[];
    alreadyDone?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fingerprint, setFingerprint] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const rows = useMemo(() => {
    if (!wb || !sheet) return [] as Record<string, unknown>[];
    const ws = wb.Sheets[sheet];
    return ws && xlsx ? xlsx.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }) : [];
  }, [wb, sheet]);
  const columns = useMemo(() => (rows[0] ? Object.keys(rows[0]) : []), [rows]);

  // Dry run: shape each row with the mapping and validate with the shared schema.
  const dryRun = useMemo(() => {
    const schema = SCHEMAS[target];
    return rows.map((r, i) => {
      const data = shapeRow(target, mapping, r);
      const parsed = schema.safeParse(data);
      return {
        row: i + 2,
        data,
        ok: parsed.success,
        // Each problem in the reader's language, named by the field's label, not zod's English.
        errors: parsed.success
          ? []
          : parsed.error.issues.map((is) => {
              // The column's name and a translated message, never zod's English text. A
              // schema that wrote its own words in both languages ("English · عربي") keeps them
              // where the general message would only say "not valid".
              const key = String(is.path[0] ?? '');
              const field = FIELDS[target].find((f) => f.key === key);
              const label = field ? field.label[lang] : key || t('import_issue_row');
              const value = data[key];
              const general = issueMessageKey({ code: is.code, input: value }, kindOfField(key));
              const own = rowIssue(is, data).text;
              return `${label}: ${general === 'form_invalid' && own ? pick(own.ar, own.en) : t(general)}`;
            }),
      };
    });
  }, [rows, mapping, target, lang, pick, t]);
  const okRows = dryRun.filter((r) => r.ok);

  async function onFile(file: File) {
    setFailure(null);
    let book: WorkBook;
    let print: string;
    try {
      const buf = await file.arrayBuffer();
      const { read } = await loadXlsx();
      book = read(buf, { type: 'array' });
      print = await fileFingerprint(buf);
    } catch {
      // A corrupt or password-protected file, or the reader that did not load.
      setFailure(t('import_readFailed'));
      return;
    }
    setFingerprint(print);
    setWb(book);
    setFileName(file.name);
    setSheet(book.SheetNames[0] ?? '');
    setMapping({});
    setResult(null);
  }

  function autoMap(tg: Target, cols: string[]) {
    setMapping(autoMapColumns(tg, cols));
  }

  async function commit() {
    setBusy(true);
    setFailure(null);
    const batches = importBatches(target, okRows, IMPORT_BATCH_SIZE);
    const total = {
      rowsOk: 0,
      rowsFailed: 0,
      results: [] as NonNullable<typeof result>['results'],
      alreadyDone: false,
    };
    let done = 0;
    try {
      let sent = 0;
      for (const [i, batch] of batches.entries()) {
        setProgress({ done: sent, total: okRows.length });
        sent += batch.length;
        const r = await request<NonNullable<typeof result>>('/api/staff/import/commit', {
          method: 'POST',
          body: JSON.stringify({
            target,
            fileName,
            idempotencyKey: `${fingerprint}:${target}:${sheet}:${String(i)}`,
            rows: batch.map((x) => ({ row: x.row, data: x.data })),
          }),
        });
        total.rowsOk += r.rowsOk;
        total.rowsFailed += r.rowsFailed;
        total.results.push(...r.results);
        total.alreadyDone ||= r.alreadyDone === true;
        done += 1;
      }
      setResult(total);
    } catch (e) {
      // Batches are committed one by one: say how far it got, the rest can be sent again.
      const reason = t(actionErrorKey(e));
      setFailure(
        done > 0
          ? t('import_failedPartly', { done, total: batches.length, reason })
          : t('import_failed', { reason }),
      );
      if (done > 0) setResult(total);
    } finally {
      // Whatever was committed shows up on the other pages.
      if (done > 0) void qc.invalidateQueries();
      setProgress(null);
      setBusy(false);
    }
  }

  return (
    <Page>
      <PageHeader
        title={t('import_title')}
        subtitle={t('import_intro')}
        actions={
          <a
            href="/vamar-import-template.xlsx"
            download
            className="inline-flex h-11 items-center rounded-md border border-line-strong px-4 text-[15px] font-medium hover:bg-sunken"
          >
            {t('import_template')}
          </a>
        }
      />
      <Card className="grid gap-4 p-5 sm:grid-cols-3">
        <Field label={t('import_pickFile')} required>
          <div className="flex h-11 items-center gap-3">
            <label className="inline-flex h-11 cursor-pointer items-center rounded-md border border-line-strong bg-elevated px-3 text-[15px] font-medium hover:bg-sunken">
              {t('import_chooseFile')}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                }}
              />
            </label>
            <span className="truncate text-[15px] text-ink-soft" dir="auto">
              {fileName || t('import_noFile')}
            </span>
          </div>
        </Field>
        <Field label={t('import_sheet')} required>
          <Select
            value={sheet}
            onChange={(e) => {
              setSheet(e.target.value);
            }}
            disabled={!wb}
          >
            {wb?.SheetNames.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('import_target')} required>
          <Select
            value={target}
            onChange={(e) => {
              const tg = e.target.value as Target;
              setTarget(tg);
              autoMap(tg, columns);
              setResult(null);
            }}
          >
            {IMPORT_TARGETS.map((tg) => (
              <option key={tg} value={tg}>
                {t(`import_target_${tg}` as MessageKey)}
              </option>
            ))}
          </Select>
        </Field>
      </Card>
      <p className="text-[14px] text-ink-soft">{t('import_order')}</p>
      {failure ? <Toast kind="error">{failure}</Toast> : null}

      {columns.length > 0 ? (
        <section>
          <SectionTitle
            aside={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  autoMap(target, columns);
                }}
              >
                {t('import_mapColumns')}
              </Button>
            }
          >
            {t('import_mapColumns')}
          </SectionTitle>
          <Card className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS[target].map((f) => (
              <Field
                key={f.key}
                label={lang === 'ar' ? f.label.ar : f.label.en}
                required={f.required}
              >
                <Select
                  value={mapping[f.key] ?? ''}
                  onChange={(e) => {
                    setMapping({ ...mapping, [f.key]: e.target.value });
                  }}
                >
                  <option value="">{t('import_ignore')}</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </Card>
        </section>
      ) : null}

      {rows.length > 0 ? (
        <section>
          <SectionTitle
            aside={
              <Button
                onClick={() => void commit()}
                // After a stopped import the button stays on: sending again skips the saved batches.
                disabled={okRows.length === 0 || (result !== null && failure === null)}
                loading={busy}
              >
                {progress
                  ? t('import_progress', { done: progress.done, total: progress.total })
                  : t('import_commit', { n: okRows.length })}
              </Button>
            }
          >
            {t('import_dryRun')}
          </SectionTitle>
          {result ? (
            <Toast kind={result.rowsFailed ? 'info' : 'success'}>
              {result.alreadyDone ? `${t('import_alreadyDone')} ` : ''}
              {t('import_done', { ok: result.rowsOk, failed: result.rowsFailed })}
            </Toast>
          ) : null}
          <p className="mb-2 text-[15px] text-ink-soft">
            <span className="text-status-cleared">{t('import_rowsOk', { n: okRows.length })}</span>{' '}
            ·{' '}
            <span className={dryRun.length - okRows.length ? 'text-status-bounced' : ''}>
              {t('import_rowsFailed', { n: dryRun.length - okRows.length })}
            </span>
          </p>
          <Card className="max-h-[480px] overflow-auto">
            <ResponsiveTable className="w-full min-w-[720px] text-[13px]">
              <thead>
                <tr className="row-line text-ink-soft">
                  <th className="px-3 py-2 text-start font-medium">{t('import_row')}</th>
                  {FIELDS[target].map((f) => (
                    <th key={f.key} className="px-3 py-2 text-start font-medium">
                      {lang === 'ar' ? f.label.ar : f.label.en}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-start font-medium">{t('import_errors')}</th>
                </tr>
              </thead>
              <tbody>
                {dryRun.map((r) => {
                  const server = result?.results.find((x) => x.row === r.row);
                  const serverErrors = server?.errors;
                  return (
                    <tr
                      key={r.row}
                      className={`row-line last:border-b-0 ${!r.ok || serverErrors ? 'bg-status-bounced-bg/40' : ''}`}
                    >
                      <td className="px-3 py-2 tnum text-ink-soft">{r.row}</td>
                      {FIELDS[target].map((f) => (
                        <td key={f.key} className="px-3 py-2" dir="auto">
                          {cellText(r.data[f.key])}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-status-bounced">
                        {[...r.errors, ...(serverErrors ?? [])].join('; ')}
                        {server?.note ? (
                          <span className="block text-ink-soft">{server.note}</span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </ResponsiveTable>
          </Card>
        </section>
      ) : null}
    </Page>
  );
}
