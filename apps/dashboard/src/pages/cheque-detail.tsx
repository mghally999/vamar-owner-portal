import { Link, useParams } from '@tanstack/react-router';
import { Download, ExternalLink, FileText, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getAccessToken, refreshStaffSession } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { splitChequeNote } from '@/lib/cheque-note';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { useCheque, useUploadChequeImage } from '@/lib/queries';
import { StatusDialog } from '@/ui/status-dialog';
import {
  Button,
  Card,
  ChequeStatusChip,
  ContractStatusChip,
  DateText,
  ErrorState,
  Money,
  PageHeader,
  SectionTitle,
  Skeleton,
  Toast,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';

export function ChequeDetailPage() {
  const chequeId = useParams({ strict: false }).chequeId ?? '';
  const { t, pick, date, dateTime } = useI18n();
  const auth = useAuth();
  const q = useCheque(chequeId);
  const upload = useUploadChequeImage();
  const fileRef = useRef<HTMLInputElement>(null);
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;

  return (
    <Page>
      <PageHeader
        title={c ? `${t('cheque_no')} ${c.chequeNo ?? '—'}` : ''}
        subtitle={
          c ? (
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <ChequeStatusChip status={c.status} />
              <Link
                to="/contracts/$contractId"
                params={{ contractId: c.contractId }}
                className="hover:underline"
              >
                {pick(c.buildingNameAr, c.buildingNameEn)} · {c.unitNo}
              </Link>
              <span>{c.tenantName}</span>
              <span>{c.bankName}</span>
            </span>
          ) : (
            <Skeleton className="h-5 w-80" />
          )
        }
        actions={
          c && auth.hasRole('editor') ? (
            <Button
              onClick={() => {
                setChanging(true);
              }}
            >
              {t('cheque_changeStatus')}
            </Button>
          ) : null
        }
      />
      {notice ? <Toast kind="success">{notice}</Toast> : null}

      <Card className="grid gap-4 px-6 py-5 sm:grid-cols-3">
        <div>
          <p className="text-[13px] text-ink-soft">{t('amount')}</p>
          {c ? (
            <p className="text-hero font-semibold text-primary">
              <Money fils={c.amountFils} />
            </p>
          ) : (
            <Skeleton className="mt-2 h-9 w-40" />
          )}
        </div>
        <div>
          <p className="text-[13px] text-ink-soft">{t('dueDate')}</p>
          {c ? (
            <p className="text-heading font-semibold">
              <DateText date={c.dueDate} />
            </p>
          ) : (
            <Skeleton className="mt-2 h-7 w-32" />
          )}
        </div>
        <div>
          <p className="text-[13px] text-ink-soft">{t('status')}</p>
          {c ? (
            <p className="text-[15px]">
              {t(`cheque_status_${c.status}` as MessageKey)}
              {c.bounceReason ? (
                <span className="block text-[13px] text-status-bounced">{c.bounceReason}</span>
              ) : null}
              {c.replacedBy ? (
                <Link
                  to="/cheques/$chequeId"
                  params={{ chequeId: c.replacedBy.id }}
                  className="block text-[13px] text-ink-soft hover:underline"
                >
                  {t('cheque_replacedBy', { no: c.replacedBy.chequeNo ?? '' })}
                </Link>
              ) : null}
              {c.replacesChequeId ? (
                <Link
                  to="/cheques/$chequeId"
                  params={{ chequeId: c.replacesChequeId }}
                  className="block text-[13px] text-ink-soft hover:underline"
                >
                  {t('cheque_replaces', { no: '' })}
                </Link>
              ) : null}
            </p>
          ) : (
            <Skeleton className="mt-2 h-5 w-24" />
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="lg:col-span-3">
          <SectionTitle
            aside={
              auth.hasRole('editor') && c ? (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,application/pdf,.pdf,.heic"
                    className="sr-only"
                    aria-label={t('cheque_file_upload')}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f)
                        void upload.mutateAsync({ id: chequeId, file: f }).then(() => {
                          setNotice(t('cheque_file_uploaded'));
                        });
                      e.target.value = '';
                    }}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={upload.isPending}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="size-4" aria-hidden />
                    {c.hasImage ? t('cheque_file_replace') : t('cheque_file_upload')}
                  </Button>
                </>
              ) : null
            }
          >
            {t('cheque_file')}
          </SectionTitle>
          {!c ? (
            <Skeleton className="h-64 w-full" />
          ) : !c.hasImage ? (
            <Card className="px-5 py-8 text-[15px] text-ink-soft">
              {t('cheque_noImage')}
              {auth.hasRole('editor') ? (
                <span className="mt-1 block text-[13px] text-ink-faint">
                  {t('cheque_file_types')}
                </span>
              ) : null}
            </Card>
          ) : (
            <ChequeFile
              chequeId={chequeId}
              version={c.imageKey ?? ''}
              baseName={`cheque-${c.chequeNo ?? c.id}`}
            />
          )}
          {upload.isError ? (
            <p className="mt-2 text-[13px] text-danger">{t('error_generic')}</p>
          ) : null}
        </section>

        <section className="lg:col-span-2">
          <SectionTitle>{t('cheque_lease')}</SectionTitle>
          {!c ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <Card className="flex flex-col gap-4 px-5 py-4">
              <div>
                <p className="text-[13px] text-ink-soft">{t('tenant')}</p>
                <p className="text-[17px] font-semibold" dir="auto">
                  {c.tenantName}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[13px] text-ink-soft">{t('cheque_lease_start')}</p>
                  <p className="text-[15px] font-medium">
                    <bdi>
                      <DateText date={c.contractStartDate} />
                    </bdi>
                  </p>
                </div>
                <div>
                  <p className="text-[13px] text-ink-soft">{t('cheque_lease_end')}</p>
                  <p className="text-[15px] font-medium">
                    <bdi>
                      <DateText date={c.contractEndDate} />
                    </bdi>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ContractStatusChip status={c.contractStatus} />
                <Button size="sm" variant="secondary" asChild>
                  <Link to="/contracts/$contractId" params={{ contractId: c.contractId }}>
                    {t('cheque_lease_open')}
                  </Link>
                </Button>
              </div>
            </Card>
          )}
        </section>
      </div>

      <section>
        <SectionTitle>{t('cheque_timeline')}</SectionTitle>
        {!c ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <Card className="px-5 py-2">
            <ol className="flex flex-col">
              {c.timeline.map((e, i) => (
                <li key={e.id} className="relative flex gap-4 py-3 ps-6">
                  <span
                    className="absolute start-0 top-5 size-2.5 rounded-full bg-primary"
                    aria-hidden
                  />
                  {i < c.timeline.length - 1 ? (
                    <span
                      className="absolute start-[4px] top-8 bottom-0 w-px bg-line"
                      aria-hidden
                    />
                  ) : null}
                  <div className="flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[15px]">
                      <ChequeStatusChip status={e.toStatus} />
                      {e.actorName ? <span className="text-ink-soft">{e.actorName}</span> : null}
                    </p>
                    {e.note ? <ChequeNote note={e.note} t={t} date={date} /> : null}
                    <p className="mt-1 text-[13px] text-ink-faint tnum">{dateTime(e.at)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </section>

      {changing && c ? (
        <StatusDialog
          cheque={c}
          onClose={() => {
            setChanging(false);
          }}
          onDone={() => {
            setChanging(false);
            setNotice(t('cheque_statusChanged'));
          }}
        />
      ) : null}
    </Page>
  );
}

/**
 * A step's note: the staff text as written, then the bank date and an admin correction worded in
 * the page language, the date in the app's format.
 */
function ChequeNote({
  note,
  t,
  date,
}: {
  note: string;
  t: ReturnType<typeof useI18n>['t'];
  date: (d: string | null | undefined) => string;
}) {
  const parts = splitChequeNote(note);
  const lines = [
    parts.text,
    parts.correction !== null ? t('cheque_note_correction', { reason: parts.correction }) : '',
    parts.bankDate !== null ? t('cheque_note_bankDate', { date: date(parts.bankDate) }) : '',
  ].filter((l) => l !== '');
  return (
    <>
      {lines.map((l) => (
        <p key={l} className="mt-1 text-[13px] text-ink-soft" dir="auto">
          {l}
        </p>
      ))}
    </>
  );
}

/** The type of a stored cheque file: the response's own, else read from its first bytes. */
async function fileType(blob: Blob): Promise<string> {
  if (blob.type.startsWith('image/') || blob.type === 'application/pdf') return blob.type;
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const starts = (...bytes: number[]) => bytes.every((x, i) => b[i] === x);
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return 'application/octet-stream';
}

const PREVIEWABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);

const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

type FileState =
  { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; url: string; mime: string };

/**
 * The cheque's scan, fetched with the sign-in token (a plain link could not send it) and shown
 * from a blob URL: a photo inline, a PDF as Open and Download. `version` (the stored key) changes
 * when a new file is uploaded, which loads it again.
 */
function ChequeFile({
  chequeId,
  version,
  baseName,
}: {
  chequeId: string;
  version: string;
  baseName: string;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<FileState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let url: string | null = null;
    // Cleared when the file changes or the page closes: a late answer is then dropped.
    const run = { live: true };
    setState({ kind: 'loading' });
    void (async () => {
      try {
        const get = (token: string | null) =>
          fetch(`/api/staff/cheques/${chequeId}/image`, {
            headers: { authorization: `Bearer ${token ?? ''}` },
          });
        let res = await get(getAccessToken());
        // An access token that expired while the page was open: renewed once, as requests are.
        if (res.status === 401) {
          const renewed = await refreshStaffSession();
          if (renewed.ok) res = await get(renewed.token);
        }
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const mime = await fileType(blob);
        if (!run.live) return;
        url = URL.createObjectURL(new Blob([blob], { type: mime }));
        setState({ kind: 'ready', url, mime });
      } catch {
        if (run.live) setState({ kind: 'error' });
      }
    })();
    return () => {
      run.live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [chequeId, version, attempt]);

  if (state.kind === 'loading') return <Skeleton className="h-64 w-full" />;
  if (state.kind === 'error')
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-6">
        <p role="alert" className="text-[15px] text-danger">
          {t('cheque_file_failed')}
        </p>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setAttempt((n) => n + 1);
          }}
        >
          {t('retry')}
        </Button>
      </Card>
    );

  const pdf = state.mime === 'application/pdf';
  // Photos browsers can draw are shown inline; a PDF (or a HEIC photo) opens or downloads.
  const preview = PREVIEWABLE.has(state.mime);
  const fileName = `${baseName}.${EXTENSIONS[state.mime] ?? 'jpg'}`;
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" asChild>
        <a href={state.url} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="size-4" aria-hidden />
          {pdf ? t('cheque_file_openPdf') : t('cheque_file_open')}
        </a>
      </Button>
      <Button size="sm" variant="secondary" asChild>
        <a href={state.url} download={fileName}>
          <Download className="size-4" aria-hidden />
          {t('cheque_file_download')}
        </a>
      </Button>
    </div>
  );
  return !preview ? (
    <Card className="flex flex-wrap items-center gap-4 px-5 py-6">
      <FileText className="size-10 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-medium">{pdf ? t('cheque_file_pdf') : t('cheque_image')}</p>
        <p className="truncate text-[13px] text-ink-soft" dir="ltr">
          {fileName}
        </p>
      </div>
      {actions}
    </Card>
  ) : (
    <Card className="flex flex-col gap-3 p-2">
      <img
        src={state.url}
        alt={t('cheque_image')}
        className="max-h-[560px] w-full rounded-sm bg-sunken object-contain"
      />
      <div className="px-2 pb-1">{actions}</div>
    </Card>
  );
}
