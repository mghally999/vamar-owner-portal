/**
 * Report exports done in the browser: Excel through SheetJS (loaded on demand, like the import
 * page) and a PDF file drawn by the browser itself (its own Arabic shaping and fonts), with the
 * print view ("Save as PDF" in the print dialog) where the browser cannot draw it.
 */
export interface ExportSheet {
  name: string;
  /** First row is the header. */
  rows: (string | number | null)[][];
}

/** Excel's limit on a sheet name, in characters. */
const SHEET_NAME_MAX = 31;

/**
 * Names Excel accepts for these sheets, in order: no `\ / ? * [ ] :`, no apostrophe at either
 * end, at most 31 characters, never empty or "History" (reserved), and no two alike (Excel
 * compares them ignoring case). A repeated name gets " (2)", " (3)"... within the limit; SheetJS
 * refused the whole workbook ("Worksheet with name ... already exists!") instead.
 */
export function sheetNames(names: readonly string[]): string[] {
  const taken = new Set<string>(['history']);
  return names.map((raw, i) => {
    const clean = raw
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^'+|'+$/g, '')
      .trim();
    const base = clean.slice(0, SHEET_NAME_MAX).trim() || `Sheet ${String(i + 1)}`;
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
      const suffix = ` (${String(n)})`;
      name = `${base.slice(0, SHEET_NAME_MAX - suffix.length).trim()}${suffix}`;
    }
    taken.add(name.toLowerCase());
    return name;
  });
}

export async function exportExcel(fileName: string, sheets: ExportSheet[]): Promise<void> {
  const xlsx = await import('xlsx');
  const wb = xlsx.utils.book_new();
  const names = sheetNames(sheets.map((s) => s.name));
  sheets.forEach((s, i) => {
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(s.rows), names[i] ?? s.name);
  });
  xlsx.writeFile(wb, fileName);
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

/** The report's look, shared by the print view and the PDF file; scoped to `.report`. */
export const REPORT_CSS = `.report{font-family:Almarai,Arial,sans-serif;color:#25323a;font-size:13px;line-height:1.45;display:flow-root;background:#fff}
.report *{box-sizing:border-box}
.report h1{font-size:20px;font-weight:700;margin:0 0 4px}.report h2{font-size:15px;font-weight:700;margin:20px 0 8px}
.report p.sub{color:#5e676c;margin:0 0 12px}
.report table{border-collapse:collapse;width:100%;page-break-inside:auto}
.report th,.report td{border:1px solid #d6d7d3;padding:6px 8px;text-align:start;vertical-align:top}
.report th{background:#f4f4f3;font-weight:700}
.report td.num{text-align:end;font-variant-numeric:tabular-nums;direction:ltr}`;

/** The report itself: a title, a subtitle, and one table per sheet (well-formed XHTML too). */
export function reportBody(title: string, subtitle: string, sheets: ExportSheet[]): string {
  const tables = sheets
    .map((s) => {
      const [head = [], ...body] = s.rows;
      return `<h2>${escapeHtml(s.name)}</h2><table><thead><tr>${head
        .map((c) => `<th>${escapeHtml(String(c ?? ''))}</th>`)
        .join('')}</tr></thead><tbody>${body
        .map(
          (r) =>
            `<tr>${r
              .map(
                (c) =>
                  `<td class="${typeof c === 'number' ? 'num' : ''}">${escapeHtml(String(c ?? ''))}</td>`,
              )
              .join('')}</tr>`,
        )
        .join('')}</tbody></table>`;
    })
    .join('');
  return `<h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(subtitle)}</p>${tables}`;
}

/** The print view's HTML: the report on a page of its own. */
export function printHtml(
  title: string,
  subtitle: string,
  sheets: ExportSheet[],
  dir: 'rtl' | 'ltr',
): string {
  return `<!doctype html><html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
${REPORT_CSS}
body{margin:24px}
@media print{body{margin:12mm}}
</style></head><body class="report">${reportBody(title, subtitle, sheets)}</body></html>`;
}

/** Opens the print view in a new window and asks the browser to print it. */
export function openPrintView(
  title: string,
  subtitle: string,
  sheets: ExportSheet[],
  dir: 'rtl' | 'ltr',
): boolean {
  const blob = new Blob([printHtml(title, subtitle, sheets, dir)], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'width=900,height=700');
  if (!win) {
    URL.revokeObjectURL(url);
    return false;
  }
  win.addEventListener('load', () => {
    win.focus();
    win.print();
    URL.revokeObjectURL(url);
  });
  return true;
}

/** Saves a file under its name through a download link. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // The download has started well before this; the memory is released.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/**
 * How a PDF export ended: the file was downloaded, the print view opened instead (the browser
 * could not draw the report into a picture), or that view was blocked as a pop-up too.
 */
export type PdfExport = 'downloaded' | 'printed' | 'blocked';

/**
 * Downloads the report as a PDF file. The browser draws the report (its own Arabic shaping and
 * the app's font) into page pictures, see ./pdf-render, loaded only when asked for. A browser
 * that refuses (Safari marks such a canvas unreadable, a SecurityError) gets the print view, so
 * "Save as PDF" still gives the file.
 */
export async function exportPdf(
  fileName: string,
  title: string,
  subtitle: string,
  sheets: ExportSheet[],
  dir: 'rtl' | 'ltr',
): Promise<PdfExport> {
  try {
    const { renderReportPdf } = await import('./pdf-render');
    const bytes = await renderReportPdf(REPORT_CSS, reportBody(title, subtitle, sheets), dir);
    saveFile(new Blob([bytes as BlobPart], { type: 'application/pdf' }), fileName);
    return 'downloaded';
  } catch {
    return openPrintView(title, subtitle, sheets, dir) ? 'printed' : 'blocked';
  }
}
