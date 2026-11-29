/**
 * Files of an entity (invoice images and PDFs on expenses, photos on work orders): a list with
 * open links streamed through the API, an uploader for editors, and delete.
 */
import { FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { actionErrorKey } from '@/lib/action-errors';
import { openProtectedFile } from '@/lib/api';
import { useApiErrorText } from '@/lib/api-errors';
import { useI18n } from '@/lib/i18n';
import { useDeleteFile, useUploadFile, type FileEntityType } from '@/lib/queries-v2';
import type { Attachment } from '@/lib/types';
import { Button, Card } from './primitives';

export function FileList({
  entityType,
  entityId,
  files,
  canEdit,
  uploadLabel,
  emptyLabel,
}: {
  entityType: FileEntityType;
  entityId: string;
  files: Attachment[];
  canEdit: boolean;
  uploadLabel: string;
  emptyLabel: string;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useApiErrorText();
  const upload = useUploadFile();
  const remove = useDeleteFile();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  function open(f: Attachment) {
    setRowError(null);
    openProtectedFile(`/api/staff/attachments/${f.id}`, {
      fileName: f.fileName,
      mime: f.mime,
    }).catch((e: unknown) => {
      setRowError(t('file_openFailed', { reason: t(actionErrorKey(e)) }));
    });
  }

  function deleteFile(f: Attachment) {
    if (!window.confirm(t('file_deleteConfirm', { name: f.fileName || f.id }))) return;
    setRowError(null);
    remove.mutateAsync(f.id).catch((e: unknown) => {
      setRowError(errorText(e, t(actionErrorKey(e))));
    });
  }

  async function onFile(file: File) {
    setError(null);
    try {
      await upload.mutateAsync({ entityType, entityId, file });
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {files.length === 0 ? (
        <p className="text-[14px] text-ink-faint">{emptyLabel}</p>
      ) : (
        <Card className="overflow-hidden">
          <ul>
            {files.map((f) => (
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
                  {f.fileName || f.id}
                </button>
                <span className="text-[13px] text-ink-soft tnum">
                  {Math.max(1, Math.round(f.sizeBytes / 1024))} KB · {dateTime(f.createdAt)}
                </span>
                {canEdit ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t('file_delete')} ${f.fileName || f.id}`}
                    loading={remove.isPending && remove.variables === f.id}
                    onClick={() => {
                      deleteFile(f);
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {rowError ? (
        <p role="alert" className="text-[13px] text-danger">
          {rowError}
        </p>
      ) : null}
      {canEdit ? (
        <div className="flex items-center gap-3">
          <input
            ref={input}
            type="file"
            accept="image/*,application/pdf"
            className="sr-only"
            aria-label={uploadLabel}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = '';
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            loading={upload.isPending}
            onClick={() => input.current?.click()}
          >
            <Upload className="size-4" aria-hidden />
            {uploadLabel}
          </Button>
          {error ? <span className="text-[13px] text-danger">{error}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
