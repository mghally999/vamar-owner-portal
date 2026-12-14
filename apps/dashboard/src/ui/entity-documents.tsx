/**
 * The documents of an owner, tenant, contract or unit: loaded from GET /attachments and shown with
 * their kinds. Owners can download their own, their contracts' and their units' files in the app.
 */
import { usePeopleI18n } from '@/lib/people-messages';
import { useAttachments } from '@/lib/people-queries';
import { ErrorState, SectionTitle, Skeleton } from './primitives';
import { FileList } from './file-list';

export function EntityDocuments({
  entityType,
  entityId,
  canEdit,
  emptyLabel,
}: {
  entityType: 'owner' | 'tenant' | 'contract' | 'unit';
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

/** A contract's or a unit's own files (the signed lease, Ejari, title deed, photos...). */
export function EntityFilesSection({
  entityType,
  entityId,
  canEdit,
}: {
  entityType: 'contract' | 'unit';
  entityId: string;
  canEdit: boolean;
}) {
  const { p } = usePeopleI18n();
  return (
    <section>
      <SectionTitle>{p(entityType === 'contract' ? 'contract_files' : 'unit_files')}</SectionTitle>
      <EntityDocuments
        entityType={entityType}
        entityId={entityId}
        canEdit={canEdit}
        emptyLabel={p(entityType === 'contract' ? 'contract_files_empty' : 'unit_files_empty')}
      />
    </section>
  );
}
