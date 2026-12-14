/**
 * The owner's files (GET /api/owner/documents) grouped as "My documents" shows them: their own
 * papers first, then those of their contracts, cheques and units, newest first within each.
 */
import type { DocumentKind } from './shared';
import type { MessageKey } from './messages';
import type { DocumentItem, DocumentSource } from './types';

export const DOCUMENT_SOURCES: readonly DocumentSource[] = [
  'profile',
  'contract',
  'cheque',
  'unit',
];

export interface DocumentGroup {
  source: DocumentSource;
  items: DocumentItem[];
}

/** Groups in the order above; a group without files is left out, as is an unknown source. */
export function groupDocuments(items: readonly DocumentItem[]): DocumentGroup[] {
  return DOCUMENT_SOURCES.map((source) => ({
    source,
    items: items.filter((d) => d.source === source),
  })).filter((g) => g.items.length > 0);
}

/** Every kind of document, named in messages.ts (doc_kind_*); the record keeps the list whole. */
const KIND_KEYS: Record<DocumentKind, MessageKey> = {
  emirates_id: 'doc_kind_emirates_id',
  passport: 'doc_kind_passport',
  visa: 'doc_kind_visa',
  agreement: 'doc_kind_agreement',
  title_deed: 'doc_kind_title_deed',
  tenancy_contract: 'doc_kind_tenancy_contract',
  cheque_copy: 'doc_kind_cheque_copy',
  bank_letter: 'doc_kind_bank_letter',
  trade_license: 'doc_kind_trade_license',
  other: 'doc_kind_other',
};

/** The message naming a kind; a file without one (or of a kind this app does not know) is a "File". */
export function documentKindKey(kind: DocumentKind | null | undefined): MessageKey {
  return (
    (kind ? (KIND_KEYS as Partial<Record<string, MessageKey>>)[kind] : undefined) ??
    'documents_file'
  );
}

export function documentSourceKey(source: DocumentSource): MessageKey {
  return `documents_source_${source}`;
}
