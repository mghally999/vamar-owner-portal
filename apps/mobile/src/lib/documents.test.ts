import { describe, expect, it } from 'vitest';
import { DOCUMENT_KINDS } from '@vamar/shared/schemas/enums';
import { documentKindKey, documentSourceKey, groupDocuments } from './documents';
import { messages } from './messages';
import type { DocumentItem } from './types';

function doc(over: Partial<DocumentItem>): DocumentItem {
  return {
    id: 'att-1',
    fileName: 'file.pdf',
    mime: 'application/pdf',
    sizeBytes: 1000,
    createdAt: '2026-11-01T08:00:00Z',
    docKind: null,
    source: 'profile',
    unitId: null,
    unitNo: null,
    buildingNameAr: null,
    buildingNameEn: null,
    label: null,
    ...over,
  };
}

describe('My documents', () => {
  it('groups the files by where they belong, in a fixed order, keeping the API order inside', () => {
    const groups = groupDocuments([
      doc({ id: 'u1', source: 'unit' }),
      doc({ id: 'c1', source: 'cheque' }),
      doc({ id: 'p1', source: 'profile' }),
      doc({ id: 'c2', source: 'cheque' }),
      doc({ id: 'k1', source: 'contract' }),
      doc({ id: 'x1', source: 'tenant' as never }),
    ]);
    expect(groups.map((g) => [g.source, g.items.map((d) => d.id)])).toEqual([
      ['profile', ['p1']],
      ['contract', ['k1']],
      ['cheque', ['c1', 'c2']],
      ['unit', ['u1']],
    ]);
  });

  it('leaves out a group without files, and has none for no files', () => {
    expect(groupDocuments([doc({ source: 'cheque' })]).map((g) => g.source)).toEqual(['cheque']);
    expect(groupDocuments([])).toEqual([]);
  });

  it('names every kind of document in both languages, and a file without one as a file', () => {
    for (const kind of DOCUMENT_KINDS) {
      const key = documentKindKey(kind);
      expect(key).toBe(`doc_kind_${kind}`);
      expect(messages.en[key]).toBeTruthy();
      expect(messages.ar[key]).toBeTruthy();
    }
    expect(messages.en[documentKindKey('title_deed')]).toBe('Title deed');
    expect(messages.ar[documentKindKey('emirates_id')]).toBe('الهوية الإماراتية');
    expect(documentKindKey(null)).toBe('documents_file');
    expect(documentKindKey('future_kind' as never)).toBe('documents_file');
    expect(messages.ar[documentSourceKey('profile')]).toBe('ملفي الشخصي');
  });
});
