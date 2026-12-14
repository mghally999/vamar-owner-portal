/**
 * Files of an entity (invoice images and PDFs on expenses, photos on work orders, identity papers
 * of owners and tenants): a list with open and download buttons streamed through the API, an
 * uploader for editors (several files at once, one request each), and delete. With `kinds`, each
 * file says what document it is and editors choose or change that.
 */
import { Download, FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { DOCUMENT_KINDS, type DocumentKind } from '@vamar/shared';
import { actionErrorKey } from '@/lib/action-errors';
import { downloadProtectedFile, openProtectedFile } from '@/lib/api';
import { useApiErrorText } from '@/lib/api-errors';
import { usePeopleI18n } from '@/lib/people-messages';
import { useSetDocKind } from '@/lib/people-queries';
import { useDeleteFile, useUploadFile, type FileEntityType } from '@/lib/queries-v2';
import type { Attachment } from '@/lib/types';
import { Button, Card, Select, chipClass, cx } from './primitives';

/** What the API stores: PDF and the image types phones produce (HEIC from iPhones). */
export const FILE_ACCEPT =
  'application/pdf,image/png,image/jpeg,image/webp,image/heic,.pdf,.png,.jpg,.jpeg,.webp,.heic';

/** One file of the current upload batch, until it is in the list. */
interface Pending {
  key: number;
  name: string;
  state: 'waiting' | 'uploading' | 'failed';
  error?: string;
}

export function FileList({
  entityType,
  entityId,
  files,
  canEdit,
  uploadLabel,
  emptyLabel,
  kinds = false,
}: {
  entityType: FileEntityType;
  entityId: string;
  files: Attachment[];
  canEdit: boolean;
  uploadLabel: string;
  emptyLabel: string;
  /** Show each file's document kind, and let editors pick it on upload and change it. */
  kinds?: boolean;
}) {
  const { t, p, docKind, dateTime } = usePeopleI18n();
  const errorText = useApiErrorText();
  const upload = useUploadFile();
  const remove = useDeleteFile();
  const setKind = useSetDocKind();
  const input = useRef<HTMLInputElement>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<DocumentKind | ''>('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const nextKey = useRef(0);

  function open(f: Attachment) {
    setRowError(null);
    openProtectedFile(`/api/staff/attachments/${f.id}`, {
      fileName: f.fileName,
      mime: f.mime,
    }).catch((e: unknown) => {
      setRowError(t('file_openFailed', { reason: t(actionErrorKey(e)) }));
    });
  }

  function download(f: Attachment) {
    setRowError(null);
    downloadProtectedFile(`/api/staff/attachments/${f.id}`, {
      fileName: f.fileName,
      mime: f.mime,
    }).catch((e: unknown) => {
      setRowError(p('file_download_failed', { reason: t(actionErrorKey(e)) }));
    });
  }

  function deleteFile(f: Attachment) {
    if (!window.confirm(t('file_deleteConfirm', { name: f.fileName || f.id }))) return;
    setRowError(null);
    remove.mutateAsync(f.id).catch((e: unknown) => {
      setRowError(errorText(e, t(actionErrorKey(e))));
    });
  }

  function changeKind(f: Attachment, value: string) {
    setRowError(null);
    setKind
      .mutateAsync({ id: f.id, docKind: value === '' ? null : (value as DocumentKind) })
      .catch((e: unknown) => {
        setRowError(p('file_kind_failed', { reason: t(actionErrorKey(e)) }));
      });
  }

  /** One request per file, one after the other; each file shows how it went. */
  async function onFiles(chosen: File[]) {
    const kind = kinds && newKind !== '' ? newKind : undefined;
    const batch: Pending[] = chosen.map((f) => ({
      key: nextKey.current++,
      name: f.name,
      state: 'waiting',
    }));
    // Failures of an earlier batch stay listed until a new batch starts.
    setPending(batch);
    setProgress({ done: 0, total: chosen.length });
    const mark = (key: number, next: Partial<Pending> | null) => {
      setPending((list) =>
        next === null
          ? list.filter((x) => x.key !== key)
          : list.map((x) => (x.key === key ? { ...x, ...next } : x)),
      );
    };
    for (const [i, file] of chosen.entries()) {
      const item = batch[i];
      if (!item) continue;
      mark(item.key, { state: 'uploading' });
      try {
        await upload.mutateAsync({ entityType, entityId, file, docKind: kind });
        // Uploaded: it shows in the list once the list is fetched again.
        mark(item.key, null);
      } catch (e) {
        mark(item.key, { state: 'failed', error: errorText(e) });
      }
      setProgress({ done: i + 1, total: chosen.length });
    }
    setProgress(null);
  }

  return (
    <div className="flex flex-col gap-3">
      {files.length === 0 ? (
        <p className="text-[14px] text-ink-faint">{emptyLabel}</p>
      ) : (
        <Card className="overflow-hidden">
          <ul>
            {files.map((f) => {
              const name = f.fileName || f.id;
              return (
                <li
                  key={f.id}
                  className="row-line flex flex-wrap items-center gap-3 px-4 py-3 last:border-b-0"
                >
                  {f.mime.startsWith('image/') ? (
                    <ImageIcon className="size-5 shrink-0 text-ink-soft" aria-hidden />
                  ) : (
                    <FileText className="size-5 shrink-0 text-ink-soft" aria-hidden />
                  )}
                  {/* A button, not a link: the file needs the sign-in token, which a new tab
                      opened from a plain link would not send. */}
                  <button
                    type="button"
                    onClick={() => {
                      open(f);
                    }}
                    className="min-w-0 flex-1 truncate text-start font-medium hover:underline"
                    dir="auto"
                  >
                    {name}
                  </button>
                  {kinds && canEdit ? (
                    <Select
                      value={f.docKind ?? ''}
                      aria-label={p('file_kind_of', { name })}
                      disabled={setKind.isPending && setKind.variables.id === f.id}
                      onChange={(e) => {
                        changeKind(f, e.target.value);
                      }}
                      className="h-9 w-48 text-[13px]"
                    >
                      <option value="">{p('file_kind_none')}</option>
                      {DOCUMENT_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {docKind(k)}
                        </option>
                      ))}
                    </Select>
                  ) : f.docKind ? (
                    <span className={cx(chipClass, 'bg-sunken text-ink-soft')}>
                      {docKind(f.docKind)}
                    </span>
                  ) : null}
                  {/* The size kept whole: in Arabic "1 KB · 14 ..." read as "KB · 14 1". */}
                  <span className="text-[13px] text-ink-soft tnum">
                    <bdi>{Math.max(1, Math.round(f.sizeBytes / 1024))} KB</bdi> ·{' '}
                    {dateTime(f.createdAt)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${p('file_download')} ${name}`}
                    title={p('file_download')}
                    onClick={() => {
                      download(f);
                    }}
                  >
                    <Download className="size-4" aria-hidden />
                  </Button>
                  {canEdit ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${t('file_delete')} ${name}`}
                      loading={remove.isPending && remove.variables === f.id}
                      onClick={() => {
                        deleteFile(f);
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {rowError ? (
        <p role="alert" className="text-[13px] text-danger">
          {rowError}
        </p>
      ) : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={input}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            className="sr-only"
            aria-label={uploadLabel}
            onChange={(e) => {
              const chosen = Array.from(e.target.files ?? []);
              if (chosen.length > 0) void onFiles(chosen);
              e.target.value = '';
            }}
          />
          {kinds ? (
            <Select
              value={newKind}
              aria-label={p('file_kind')}
              onChange={(e) => {
                setNewKind(e.target.value as DocumentKind | '');
              }}
              className="h-9 w-52 text-[13px]"
            >
              <option value="">{p('file_kind_none')}</option>
              {DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {docKind(k)}
                </option>
              ))}
            </Select>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            loading={progress !== null}
            onClick={() => input.current?.click()}
          >
            <Upload className="size-4" aria-hidden />
            {uploadLabel}
          </Button>
          {progress && progress.total > 1 ? (
            <span role="status" className="text-[13px] text-ink-soft tnum">
              {p('file_uploading', { done: progress.done, total: progress.total })}
            </span>
          ) : null}
        </div>
      ) : null}
      {pending.length > 0 ? (
        <ul className="flex flex-col gap-1 text-[13px]">
          {pending.map((x) => (
            <li key={x.key} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium" dir="auto">
                {x.name}
              </span>
              {x.state === 'failed' ? (
                <>
                  <span className="text-danger">{p('file_notUploaded')}:</span>
                  <span className="text-danger">{x.error}</span>
                </>
              ) : (
                <span className="text-ink-soft">
                  {x.state === 'uploading' ? p('file_inProgress') : p('file_waiting')}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
