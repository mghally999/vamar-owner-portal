/** The documents of an owner or tenant: loaded from GET /attachments and shown with their kinds. */
import { usePeopleI18n } from '@/lib/people-messages';
import { useAttachments } from '@/lib/people-queries';
import { ErrorState, Skeleton } from './primitives';
import { FileList } from './file-list';

export function EntityDocuments({
  entityType,
  entityId,
  canEdit,
  emptyLabel,
}: {
  entityType: 'owner' | 'tenant';
  entityId: string;
  canEdit: boolean;
  emptyLabel?: string;
}) {
  const { p } = usePeopleI18n();
  const q = useAttachments(entityType, entityId);
  if (q.isPending) return <Skeleton className="h-24 w-full" />;
  if (q.isError)
    return (
      <ErrorState
        error={q.error}
        message={p('people_loadFailed')}
        onRetry={() => void q.refetch()}
      />
    );
  return (
    <div className="flex flex-col gap-2">
      <FileList
        entityType={entityType}
        entityId={entityId}
        files={q.data}
        canEdit={canEdit}
        kinds
        uploadLabel={p('people_documents_upload')}
        emptyLabel={emptyLabel ?? p('people_documents_empty')}
      />
      {canEdit ? <p className="text-[13px] text-ink-faint">{p('people_documents_hint')}</p> : null}
    </div>
  );
}
