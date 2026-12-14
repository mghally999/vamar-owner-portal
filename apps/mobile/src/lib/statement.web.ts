/// <reference lib="dom" />
/**
 * Web app statement: the same HTML as the phone's PDF, made into a real PDF file in the browser
 * (html-pdf.web.ts) and downloaded, or shared on an iPhone, with no print dialog.
 *
 * A browser that cannot draw the PDF gets the statement printed instead, where "Save as PDF"
 * gives the file. That needs a tab, and Safari blocks a tab opened after an await, so for such a
 * browser the tab is opened during the tap, before the statement's data loads: every caller calls
 * openStatementTab() first. A browser that can draw needs no tab. If drawing fails after all
 * (Safari may refuse a canvas that drew HTML: a SecurityError), it is too late to open a tab, so
 * the statement is printed from a hidden frame in the app's own page instead.
 */
import { canDrawPdf, embeddedFontSrc, htmlToPdf, savePdf } from './html-pdf.web';
import { statementHtml, type StatementInput } from './statement-html';

export { periodLabel, statementHtml, type StatementInput } from './statement-html';

/** The longest the print dialog waits for the statement tab to say it has loaded. */
export const STATEMENT_LOAD_TIMEOUT_MS = 5000;
/** How long the hidden print frame stays when the browser never says printing is over. */
export const PRINT_FRAME_LIFETIME_MS = 60_000;

/** The web app's font for a printed statement, from the app's own site. */
const FONT_URL_SRC = "url('/fonts/Almarai-Regular.woff2') format('woff2')";

/**
 * The tab a printed statement will be shown in. Null when none was opened: the browser makes a
 * PDF file instead, or refused the tab (the statement is then printed from a hidden frame).
 */
export type StatementTab = Window | null;

/** Call in the tap itself, before anything is awaited. Opens a tab only for printing. */
export function openStatementTab(): StatementTab {
  return canDrawPdf() ? null : window.open('', '_blank');
}

/** Closes a tab left empty because the statement could not be made. */
export function closeStatementTab(tab: StatementTab): void {
  tab?.close();
}

export async function shareStatement(
  input: StatementInput,
  tab: StatementTab = openStatementTab(),
): Promise<void> {
  await sharePeriodStatementHtml(
    (fontSrc) => statementHtml(input, fontSrc),
    input.periodLabel,
    tab,
  );
}

/** The PDF's file name, after the period, as on the phone. */
export function statementFileName(label: string): string {
  return `vamar-statement-${label.replace(/[\s–]+/g, '-')}.pdf`;
}

/** The statement as a PDF file; printed when this browser cannot draw it. */
export async function sharePeriodStatementHtml(
  html: (fontSrc: string) => string,
  label: string,
  tab: StatementTab = openStatementTab(),
): Promise<void> {
  if (!tab && canDrawPdf()) {
    let bytes: Uint8Array | null = null;
    try {
      bytes = await htmlToPdf(html(await embeddedFontSrc()));
    } catch {
      // Not drawn (a tainted canvas, a font that did not load): printed below instead.
    }
    if (bytes) {
      await savePdf(bytes, statementFileName(label));
      return;
    }
  }
  const page = html(FONT_URL_SRC);
  if (tab) await printInTab(page, tab);
  else await printInFrame(page);
}

/** The HTML shown in the tab opened during the tap, then the print dialog. */
async function printInTab(page: string, tab: Window): Promise<void> {
  const url = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
  // The blank tab has this page's origin, as does the blob address, so the tab keeps its window
  // (and this listener) when it loads the statement. A load of the blank page itself (Firefox can
  // fire it late) is not the statement; a browser that never tells still gets the print dialog
  // after a few seconds instead of a button spinning for good.
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      tab.removeEventListener('load', onLoad);
      resolve();
    };
    const onLoad = () => {
      if (tab.location.href === url) done();
    };
    const timer = setTimeout(done, STATEMENT_LOAD_TIMEOUT_MS);
    tab.addEventListener('load', onLoad);
    tab.location.href = url;
  });
  tab.focus();
  tab.print();
  URL.revokeObjectURL(url);
}

/**
 * The HTML printed from a frame in the app's own page: no tab is needed, so it works long after
 * the tap. The frame goes once the dialog is closed (or after a minute, if the browser never says).
 */
async function printInFrame(page: string): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, STATEMENT_LOAD_TIMEOUT_MS);
    frame.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    frame.srcdoc = page;
    document.body.appendChild(frame);
  });
  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    throw new Error('print frame has no window');
  }
  const remove = () => {
    clearTimeout(timer);
    frame.remove();
  };
  const timer = setTimeout(remove, PRINT_FRAME_LIFETIME_MS);
  win.addEventListener('afterprint', () => {
    // After the dialog's own work: removing the frame at once can cancel the print in Safari.
    setTimeout(remove, 1000);
  });
  win.focus();
  win.print();
}
