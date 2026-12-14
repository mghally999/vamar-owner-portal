/**
 * Import: rows from an Excel sheet (parsed in the browser with SheetJS: pick the sheet and
 * target, map columns) or typed by hand in a table. Either way every row is checked with the
 * shared zod schemas and listed with its problems for review, then the valid rows are committed
 * in one request per batch with an idempotency key.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type * as Xlsx from 'xlsx';
import type { WorkBook } from 'xlsx';

// SheetJS is ~400 KB; it is loaded only when a file is chosen, never in the main bundle.
let xlsx: typeof Xlsx | null = null;
const loadXlsx = async () => (xlsx ??= await import('xlsx'));
import { actionErrorKey } from '@/lib/action-errors';
import { request } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { IMPORT_BATCH_SIZE } from '@/lib/batch';
import { saveFile, sheetNames } from '@/lib/export';
import { issueMessageKey, kindOfField } from '@/lib/form-errors';
import { useI18n } from '@/lib/i18n';
import {
  autoMapColumns,
  cellText,
  fieldControl,
  FIELDS,
  fileFingerprint,
  IMPORT_TARGETS,
  importBatches,
  rowIssue,
  SCHEMAS,
  shapeRow,
  templateHeader,
  type Target,
} from '@/lib/import-rows';
import type { MessageKey } from '@/lib/messages';
import {
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  PageHeader,
  SectionTitle,
  Select,
  Toast,
  cx,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { ResponsiveTable } from '@/ui/responsive-table';

type Mode = 'file' | 'manual';

interface CommitResult {
  rowsOk: number;
  rowsFailed: number;
  results: { row: number; ok: boolean; errors?: string[]; note?: string }[];
  alreadyDone?: boolean;
}

/** A row typed by hand: its cells by field key, and a stable id for React and for its results. */
interface ManualRow {
  id: number;
  cells: Record<string, string>;
}

/** Each field read from the cell of the same name: manual rows need no column mapping. */
function ownColumns(target: Target): Record<string, string> {
  return Object.fromEntries(FIELDS[target].map((f) => [f.key, f.key]));
}

export function ImportPage() {
  const { t, lang, pick } = useI18n();
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>('file');
  const [failure, setFailure] = useState<string | null>(null);
  const [wb, setWb] = useState<WorkBook | null>(null);
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState('');
  // Importing owners gives them app access: the super admin only (the API refuses others).
  const canImportOwners = useAuth().hasRole('admin');
  const targets = IMPORT_TARGETS.filter((tg) => tg !== 'owners' || canImportOwners);
  const [target, setTarget] = useState<Target>(canImportOwners ? 'owners' : 'buildings');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CommitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [fingerprint, setFingerprint] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const nextId = useRef(2);
  const [manual, setManual] = useState<ManualRow[]>([{ id: 1, cells: {} }]);
  /** What the server said about manual rows it refused, by row id, until the row is edited. */
  const [manualServer, setManualServer] = useState<Record<number, string[]>>({});
  const [onlyErrors, setOnlyErrors] = useState(false);

  const sheetRows = useMemo(() => {
    if (!wb || !sheet) return [] as Record<string, unknown>[];
    const ws = wb.Sheets[sheet];
    return ws && xlsx ? xlsx.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }) : [];
  }, [wb, sheet]);
  const columns = useMemo(() => (sheetRows[0] ? Object.keys(sheetRows[0]) : []), [sheetRows]);

  /** The rows to check, each with the number shown for it (a sheet's starts under its header). */
  const source = useMemo(
    () =>
      mode === 'file'
        ? sheetRows.map((r, i) => ({ row: i + 2, id: null, data: shapeRow(target, mapping, r) }))
        : manual.map((r, i) => ({
            row: i + 1,
            id: r.id,
            data: shapeRow(target, ownColumns(target), r.cells),
          })),
    [mode, sheetRows, manual, target, mapping],
  );

  // Dry run: validate each shaped row with the shared schema.
  const dryRun = useMemo(() => {
    const schema = SCHEMAS[target];
    return source.map(({ row, id, data }) => {
      const parsed = schema.safeParse(data);
      return {
        row,
        id,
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
  }, [source, target, lang, pick, t]);
  const okRows = dryRun.filter((r) => r.ok);

  function clearOutcome() {
    setResult(null);
    setFailure(null);
  }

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

  /** An empty sheet for the chosen target: one header row with the columns the page expects. */
  async function downloadBlankTemplate() {
    try {
      const x = await loadXlsx();
      const header = templateHeader(target, lang);
      const ws = x.utils.aoa_to_sheet([header]);
      ws['!cols'] = header.map((h) => ({ wch: Math.max(14, h.length + 2) }));
      const book = x.utils.book_new();
      const [name = target] = sheetNames([t(`import_target_${target}` as MessageKey)]);
      x.utils.book_append_sheet(book, ws, name);
      const bytes = x.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
      saveFile(
        new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `vamar-import-${target}.xlsx`,
      );
    } catch {
      setFailure(t('error_generic'));
    }
  }

  function editCell(id: number, key: string, value: string) {
    setManual((rows) =>
      rows.map((r) => (r.id === id ? { ...r, cells: { ...r.cells, [key]: value } } : r)),
    );
    setManualServer((m) =>
      id in m ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== String(id))) : m,
    );
    clearOutcome();
  }

  function addRow() {
    const id = nextId.current;
    nextId.current += 1;
    setManual((rows) => [...rows, { id, cells: {} }]);
    clearOutcome();
  }

  function removeRow(id: number) {
    setManual((rows) => rows.filter((r) => r.id !== id));
    clearOutcome();
  }

  /**
   * After typed rows are sent, the imported ones leave the table; the refused ones stay with the
   * server's reasons, to be corrected and sent again.
   */
  function settleManual(results: CommitResult['results']) {
    const idOf = new Map(dryRun.map((r) => [r.row, r.id]));
    const imported = new Set<number>();
    const refused: Record<number, string[]> = {};
    for (const r of results) {
      const id = idOf.get(r.row);
      if (id === null || id === undefined) continue;
      if (r.ok) imported.add(id);
      else refused[id] = r.errors ?? [];
    }
    setManualServer(refused);
    setManual((rows) => {
      const left = rows.filter((r) => !imported.has(r.id));
      if (left.length > 0) return left;
      const id = nextId.current;
      nextId.current += 1;
      return [{ id, cells: {} }];
    });
  }

  async function commit() {
    setBusy(true);
    setFailure(null);
    const manualMode = mode === 'manual';
    const batches = importBatches(target, okRows, IMPORT_BATCH_SIZE);
    const total = {
      rowsOk: 0,
      rowsFailed: 0,
      results: [] as CommitResult['results'],
      alreadyDone: false,
    };
    let done = 0;
    try {
      let sent = 0;
      for (const [i, batch] of batches.entries()) {
        setProgress({ done: sent, total: okRows.length });
        sent += batch.length;
        const rows = batch.map((x) => ({ row: x.row, data: x.data }));
        // A file's batches are keyed by the file; typed rows by what was typed, so the same
        // rows sent twice (a double click, a retry) are imported once.
        const key = manualMode
          ? `${await fileFingerprint(new TextEncoder().encode(JSON.stringify(rows)).buffer)}:${target}:manual:${String(i)}`
          : `${fingerprint}:${target}:${sheet}:${String(i)}`;
        const r = await request<CommitResult>('/api/staff/import/commit', {
          method: 'POST',
          body: JSON.stringify({
            target,
            fileName: manualMode ? t('import_manual_fileName') : fileName,
            idempotencyKey: key,
            rows,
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
      if (manualMode && done > 0) settleManual(total.results);
      setProgress(null);
      setBusy(false);
    }
  }

  /** The server's problems with a reviewed row, and its note (a file's rows only have notes). */
  function serverFor(r: (typeof dryRun)[number]) {
    if (mode === 'manual') return { errors: r.id === null ? [] : (manualServer[r.id] ?? []) };
    const hit = result?.results.find((x) => x.row === r.row);
    return { errors: hit?.errors ?? [], note: hit?.note };
  }

  const showReview = mode === 'file' ? sheetRows.length > 0 : manual.length > 0;
  // A sheet sent once stays sent (sending again skips the saved batches only after a stop);
  // typed rows can always be sent again: the ones imported have left the table.
  const commitDisabled =
    okRows.length === 0 || (mode === 'file' && result !== null && failure === null);
  const reviewed = dryRun.map((r) => {
    const server = serverFor(r);
    return { ...r, allErrors: [...r.errors, ...server.errors], note: server.note };
  });
  const shown = onlyErrors ? reviewed.filter((r) => r.allErrors.length > 0) : reviewed;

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
      <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('import_mode')}>
        {(['file', 'manual'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              clearOutcome();
              setOnlyErrors(false);
            }}
            className={cx(
              'h-9 rounded-md px-3 text-[14px] font-medium',
              mode === m ? 'bg-primary text-on-primary' : 'text-ink-soft hover:bg-sunken',
            )}
          >
            {t(m === 'file' ? 'import_mode_file' : 'import_mode_manual')}
          </button>
        ))}
      </div>
      <Card className="grid gap-4 p-5 sm:grid-cols-3">
        {mode === 'file' ? (
          <>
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
          </>
        ) : (
          <p className="text-[15px] text-ink-soft sm:col-span-2">{t('import_manual_intro')}</p>
        )}
        <div className="flex flex-col gap-2">
          <Field label={t('import_target')} required>
            <Select
              value={target}
              onChange={(e) => {
                const tg = e.target.value as Target;
                setTarget(tg);
                autoMap(tg, columns);
                setResult(null);
                setManualServer({});
              }}
            >
              {targets.map((tg) => (
                <option key={tg} value={tg}>
                  {t(`import_target_${tg}` as MessageKey)}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => void downloadBlankTemplate()}
          >
            {t('import_blankTemplate')}
          </Button>
        </div>
      </Card>
      <p className="text-[14px] text-ink-soft">
        {t(canImportOwners ? 'import_order' : 'import_order_entry')}
      </p>
      {failure ? <Toast kind="error">{failure}</Toast> : null}

      {mode === 'file' && columns.length > 0 ? (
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

      {mode === 'manual' ? (
        <ManualTable
          target={target}
          rows={manual}
          onEdit={editCell}
          onAdd={addRow}
          onRemove={removeRow}
          onClear={() => {
            const id = nextId.current;
            nextId.current += 1;
            setManual([{ id, cells: {} }]);
            setManualServer({});
            clearOutcome();
          }}
        />
      ) : null}

      {showReview ? (
        <section>
          <SectionTitle
            aside={
              <Button onClick={() => void commit()} disabled={commitDisabled} loading={busy}>
                {progress
                  ? t('import_progress', { done: progress.done, total: progress.total })
                  : t('import_commit', { n: okRows.length })}
              </Button>
            }
          >
            {t('import_review')}
          </SectionTitle>
          {result ? (
            <Toast kind={result.rowsFailed ? 'info' : 'success'}>
              {result.alreadyDone ? `${t('import_alreadyDone')} ` : ''}
              {t('import_done', { ok: result.rowsOk, failed: result.rowsFailed })}
            </Toast>
          ) : null}
          <p className="mb-1 text-[14px] text-ink-soft">{t('import_review_hint')}</p>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-ink-soft">
              <span className="text-status-cleared">
                {t('import_rowsOk', { n: okRows.length })}
              </span>{' '}
              ·{' '}
              <span className={dryRun.length - okRows.length ? 'text-status-bounced' : ''}>
                {t('import_rowsFailed', { n: dryRun.length - okRows.length })}
              </span>
            </p>
            <Checkbox
              label={t('import_onlyErrors')}
              checked={onlyErrors}
              onChange={(e) => {
                setOnlyErrors(e.target.checked);
              }}
            />
          </div>
          {shown.length === 0 ? (
            <Card className="px-5 py-6 text-[15px] text-ink-soft">{t('import_noErrorRows')}</Card>
          ) : (
            <Card className="max-h-[480px] overflow-auto">
              <ResponsiveTable className="w-full min-w-[720px] text-[13px]">
                <thead>
                  <tr className="row-line text-ink-soft">
                    <th className="px-3 py-2 text-start font-medium">{t('import_row')}</th>
                    <th className="px-3 py-2 text-start font-medium">{t('status')}</th>
                    {FIELDS[target].map((f) => (
                      <th key={f.key} className="px-3 py-2 text-start font-medium">
                        {lang === 'ar' ? f.label.ar : f.label.en}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-start font-medium">{t('import_errors')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const bad = r.allErrors.length > 0;
                    return (
                      <tr
                        key={r.id ?? r.row}
                        className={`row-line last:border-b-0 ${bad ? 'bg-status-bounced-bg/40' : ''}`}
                      >
                        <td className="px-3 py-2 tnum text-ink-soft">{r.row}</td>
                        <td className="px-3 py-2">
                          <span
                            className={cx(
                              'inline-flex rounded-full px-2 py-0.5 text-[12px] font-medium whitespace-nowrap',
                              bad
                                ? 'bg-status-bounced-bg text-status-bounced'
                                : 'bg-status-cleared-bg text-status-cleared',
                            )}
                          >
                            {bad ? t('import_rowHasErrors') : t('import_rowReady')}
                          </span>
                        </td>
                        {FIELDS[target].map((f) => (
                          <td key={f.key} className="px-3 py-2" dir="auto">
                            {cellText(r.data[f.key])}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-status-bounced">
                          {bad ? (
                            <ul className="flex flex-col gap-0.5">
                              {r.allErrors.map((e) => (
                                <li key={e}>{e}</li>
                              ))}
                            </ul>
                          ) : null}
                          {r.note ? <span className="block text-ink-soft">{r.note}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </ResponsiveTable>
            </Card>
          )}
        </section>
      ) : null}
    </Page>
  );
}

/** Rows typed by hand: one input per field of the target, a row added or removed at will. */
function ManualTable({
  target,
  rows,
  onEdit,
  onAdd,
  onRemove,
  onClear,
}: {
  target: Target;
  rows: ManualRow[];
  onEdit: (id: number, key: string, value: string) => void;
  onAdd: () => void;
  onRemove: (id: number) => void;
  onClear: () => void;
}) {
  const { t, lang } = useI18n();
  return (
    <section>
      <SectionTitle
        aside={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={onClear}>
              {t('import_manual_clear')}
            </Button>
            <Button size="sm" variant="secondary" onClick={onAdd}>
              <Plus className="size-4" aria-hidden />
              {t('import_manual_add')}
            </Button>
          </div>
        }
      >
        {t('import_mode_manual')}
      </SectionTitle>
      <Card className="overflow-x-auto">
        <ResponsiveTable className="w-full min-w-[900px] text-[14px]">
          <thead>
            <tr className="row-line text-[13px] text-ink-soft">
              <th className="w-12 px-3 py-2 text-start font-medium">{t('import_row')}</th>
              {FIELDS[target].map((f) => (
                <th key={f.key} className="min-w-36 px-2 py-2 text-start font-medium">
                  {f.label[lang]}
                  {f.required ? (
                    <span className="text-danger" aria-hidden>
                      {' *'}
                    </span>
                  ) : null}
                </th>
              ))}
              <th className="w-12 px-2 py-2">
                <span className="sr-only">{t('file_delete')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="row-line last:border-b-0">
                <td className="px-3 py-2 tnum text-ink-soft">{i + 1}</td>
                {FIELDS[target].map((f) => {
                  const control = fieldControl(f.key);
                  const label = t('import_manual_cell', { field: f.label[lang], n: i + 1 });
                  const value = r.cells[f.key] ?? '';
                  const change = (v: string) => {
                    onEdit(r.id, f.key, v);
                  };
                  return (
                    <td key={f.key} className="px-2 py-2">
                      {control.kind === 'choice' ? (
                        <Select
                          value={value}
                          aria-label={label}
                          onChange={(e) => {
                            change(e.target.value);
                          }}
                        >
                          <option value="">—</option>
                          {control.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label[lang]}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          value={value}
                          aria-label={label}
                          type={
                            control.kind === 'date'
                              ? 'date'
                              : control.kind === 'phone'
                                ? 'tel'
                                : 'text'
                          }
                          inputMode={control.kind === 'number' ? 'decimal' : undefined}
                          numeric={control.kind === 'number' || control.kind === 'phone'}
                          dir={control.kind === 'text' ? 'auto' : 'ltr'}
                          onChange={(e) => {
                            change(e.target.value);
                          }}
                        />
                      )}
                    </td>
                  );
                })}
                <td className="px-2 py-2 text-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('import_manual_remove', { n: i + 1 })}
                    onClick={() => {
                      onRemove(r.id);
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      </Card>
    </section>
  );
}
