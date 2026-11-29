import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  autoMapColumns,
  cellText,
  coerce,
  excelSerialToDate,
  FIELDS,
  IMPORT_TARGETS,
  importBatches,
  rowIssue,
  SCHEMAS,
  shapeRow,
} from './import-rows';

const owner = (cells: Record<string, unknown>) => {
  const mapping = Object.fromEntries(FIELDS.owners.map((f) => [f.key, f.key]));
  return SCHEMAS.owners.safeParse(shapeRow('owners', mapping, cells));
};

describe('owner rows', () => {
  const base = { nameAr: 'مالك', nameEn: 'Owner' };

  it('accepts a UAE mobile in any common spelling', () => {
    for (const phone of ['0501234567', '971501234567', '+971 50 123 4567', '00971501234567']) {
      expect(owner({ ...base, phoneE164: phone }).success, phone).toBe(true);
    }
  });

  it('refuses 12345 and a foreign number with an Arabic and English message', () => {
    const short = owner({ ...base, phoneE164: '12345' });
    expect(coerce('phoneE164', '12345')).toBe('+97112345');
    // Arabic-Indic digits, as typed on an Arabic keyboard, are phone digits too.
    expect(coerce('phoneE164', '٠٥٠١٢٣٤٥٦٧')).toBe('+971501234567');
    expect(short.success).toBe(false);
    const message = short.error?.issues[0]?.message ?? '';
    expect(message).toContain('UAE mobile');
    expect(message).toContain('إماراتي');
    expect(owner({ ...base, phoneE164: '+14155550123' }).success).toBe(false);
  });

  it('keeps an unknown language so it is refused instead of becoming Arabic', () => {
    expect(coerce('preferredLang', 'fr')).toBe('fr');
    expect(owner({ ...base, phoneE164: '0501234567', preferredLang: 'fr' }).success).toBe(false);
    expect(coerce('preferredLang', 'English')).toBe('en');
    expect(coerce('preferredLang', 'العربية')).toBe('ar');
  });
});

describe('cells', () => {
  it('Excel date serials, Date objects and text dates become YYYY-MM-DD', () => {
    expect(excelSerialToDate(46023)).toBe('2026-01-01');
    expect(coerce('startDate', 46023)).toBe('2026-01-01');
    expect(coerce('dueDate', new Date(Date.UTC(2026, 6, 1)))).toBe('2026-07-01');
    expect(coerce('endDate', ' 2026-12-31 ')).toBe('2026-12-31');
  });

  it('amounts typed with separators or Arabic digits, shares with a percent sign', () => {
    expect(coerce('annualRentAed', '63,000')).toBe(63000);
    expect(coerce('amountAed', '١٥٬٧٥٠.٥٠')).toBe(15750.5);
    expect(coerce('amountAed', 'lots')).toBe('lots');
    expect(coerce('amountAed', 30000)).toBe(30000);
    expect(coerce('sharePct', '60%')).toBe(60);
    expect(coerce('sharePct', 'half')).toBe('half');
  });

  it('numbers, text and empty cells', () => {
    expect(coerce('seq', '2')).toBe(2);
    expect(coerce('unitNo', 1204)).toBe('1204');
    expect(coerce('chequeNo', 836466)).toBe('836466');
    expect(coerce('type', 'Villa')).toBe('villa');
    expect(coerce('nameAr', '   ')).toBeUndefined();
    expect(coerce('nameAr', null)).toBeUndefined();
    expect(cellText(true)).toBe('true');
    expect(cellText({ a: 1 })).toBe('{"a":1}');
    expect(cellText(undefined)).toBe('');
  });
});

describe('new sheets', () => {
  it('every target has fields and a schema', () => {
    for (const t of IMPORT_TARGETS) {
      expect(FIELDS[t].length).toBeGreaterThan(0);
      expect(SCHEMAS[t]).toBeDefined();
    }
  });

  it('a contract row and a cheque row as they come from the template', () => {
    const map = (t: 'contracts' | 'cheques') =>
      Object.fromEntries(FIELDS[t].map((f) => [f.key, f.key]));
    const contract = shapeRow('contracts', map('contracts'), {
      building: 'Al Noor Tower',
      unitNo: 1204,
      tenantName: 'Sara Khalil',
      startDate: 46023,
      endDate: 46387,
      annualRentAed: '63,000',
      chequeCount: '4',
    });
    expect(SCHEMAS.contracts.safeParse(contract).success).toBe(true);
    const cheque = shapeRow('cheques', map('cheques'), {
      building: 'Al Noor Tower',
      unitNo: '1204',
      contractStart: '2026-01-01',
      seq: 1,
      dueDate: 46023,
      amountAed: 15750,
      chequeNo: 836466,
      bankName: 'Emirates NBD',
    });
    expect(SCHEMAS.cheques.safeParse(cheque).success).toBe(true);
  });

  it('batches never split the shares of one unit', () => {
    const rows = [
      ...Array.from({ length: 3 }, () => ({ data: { building: 'A', unitNo: '1' } })),
      ...Array.from({ length: 3 }, () => ({ data: { building: 'a ', unitNo: 2 } })),
      { data: { building: 'B', unitNo: '1' } },
    ];
    const batches = importBatches('shares', rows, 4);
    expect(batches.map((b) => b.length)).toEqual([3, 4]);
    expect(importBatches('owners', rows, 4).map((b) => b.length)).toEqual([4, 3]);
  });
});

describe('column mapping', () => {
  // The headers of every sheet of the template staff download from the import page.
  const template = (() => {
    const wb = XLSX.read(
      readFileSync(resolve(__dirname, '../../public/vamar-import-template.xlsx')),
    );
    const out: Record<string, string[]> = {};
    for (const name of wb.SheetNames) {
      const sheet = wb.Sheets[name];
      if (!sheet) continue;
      const [header] = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });
      out[name.toLowerCase()] = (header ?? []).map(String);
    }
    return out;
  })();

  it('maps every column of every template sheet to its own field, one column per field', () => {
    for (const target of IMPORT_TARGETS) {
      const headers = template[target];
      expect(headers, target).toBeDefined();
      const mapping = autoMapColumns(target, headers ?? []);
      for (const f of FIELDS[target]) {
        if (headers?.includes(f.key)) expect(mapping[f.key], `${target}.${f.key}`).toBe(f.key);
      }
      const used = Object.values(mapping);
      expect(new Set(used).size, target).toBe(used.length);
    }
  });

  it('keeps the two reasons apart, also with the letter s and labels in the header', () => {
    expect(autoMapColumns('expenses', ['reasonAr', 'reasonEn'])).toMatchObject({
      reasonAr: 'reasonAr',
      reasonEn: 'reasonEn',
    });
    // Only the Arabic reason is in the sheet: the English one is not mapped to it as well.
    const only = autoMapColumns('expenses', ['building', 'reasonAr', 'amountAed']);
    expect(only['reasonAr']).toBe('reasonAr');
    expect(only['reasonEn']).toBeUndefined();
    // "sizeSqft (المساحة)", "  address | العنوان ": the key before a space, bar or bracket.
    expect(autoMapColumns('units', ['sizeSqft (المساحة)'])['sizeSqft']).toBe('sizeSqft (المساحة)');
    expect(autoMapColumns('buildings', ['  address | العنوان '])['address']).toBe(
      '  address | العنوان ',
    );
    // A loose match by label still works for a sheet that is not the template.
    expect(autoMapColumns('tenants', ['Company name'])['company']).toBe('Company name');
  });
});

describe('dry-run issues', () => {
  it('say what is wrong without zod English, and keep the schema words in both languages', () => {
    const missing = SCHEMAS.owners.safeParse(shapeRow('owners', {}, {}));
    expect(missing.success).toBe(false);
    const issues = (missing.error?.issues ?? []).map((i) => rowIssue(i, {}));
    expect(issues.find((i) => i.field === 'nameAr')?.kind).toBe('required');
    const phone = owner({ nameAr: 'مالك', nameEn: 'Owner', phoneE164: '12345' });
    const first = phone.error?.issues[0];
    if (!first) throw new Error('no issue');
    const issue = rowIssue(first, { phoneE164: '+97112345' });
    expect(issue.field).toBe('phoneE164');
    expect(issue.text?.en).toContain('UAE mobile');
    expect(issue.text?.ar).toContain('إماراتي');
    const lang = owner({
      nameAr: 'مالك',
      nameEn: 'Owner',
      phoneE164: '0501234567',
      preferredLang: 'fr',
    });
    const langIssue = lang.error?.issues[0];
    if (!langIssue) throw new Error('no issue');
    expect(rowIssue(langIssue, { preferredLang: 'fr' }).text?.ar).toContain('اللغة');
    // A plain enum without its own words is named as such.
    expect(
      rowIssue({ code: 'invalid_value', path: ['type'], message: 'Invalid option' }, { type: 'x' })
        .kind,
    ).toBe('notAllowed');
  });
});
