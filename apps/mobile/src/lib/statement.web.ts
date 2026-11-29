/// <reference lib="dom" />
/**
 * Web app statement: the same HTML as the phone's PDF, opened in a new tab with the print dialog,
 * where "Save as PDF" gives the file. The tab is opened during the tap, before the statement's
 * data loads: Safari blocks a tab opened after an await, so every caller opens it first.
 */
import { statementHtml, type StatementInput } from './statement-html';

export { periodLabel, statementHtml, type StatementInput } from './statement-html';

/** The longest the print dialog waits for the statement tab to say it has loaded. */
export const STATEMENT_LOAD_TIMEOUT_MS = 5000;

/** The tab the statement will be shown in; null when the browser refused to open it. */
export type StatementTab = Window | null;

/** Call in the tap itself, before anything is awaited. */
export function openStatementTab(): StatementTab {
  return window.open('', '_blank');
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

/** The same HTML, shown in the tab with the print dialog, where "Save as PDF" gives the file. */
export async function sharePeriodStatementHtml(
  html: (fontSrc: string) => string,
  _label: string,
  tab: StatementTab = openStatementTab(),
): Promise<void> {
  if (!tab) throw new Error('popup blocked');
  const url = URL.createObjectURL(
    new Blob([html("url('/fonts/Almarai-Regular.woff2') format('woff2')")], { type: 'text/html' }),
  );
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
