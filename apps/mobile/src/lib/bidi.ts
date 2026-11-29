/**
 * Keeps a left-to-right run (a phone number, a code) whole inside Arabic text. Without the
 * isolate the leading "+" of "+971..." follows the Arabic direction and lands on the wrong side.
 */
export function ltr(text: string): string {
  return `\u2066${text}\u2069`;
}

/** Hebrew, Arabic and their presentation forms. */
const RTL = /[\u{0590}-\u{08FF}\u{FB1D}-\u{FDFF}\u{FE70}-\u{FEFC}]/u;
/** A letter that sets a direction: Latin (with its accents) or right to left. */
const STRONG = /[A-Za-z\u{00C0}-\u{024F}]|[\u{0590}-\u{08FF}\u{FB1D}-\u{FDFF}\u{FE70}-\u{FEFC}]/u;

/**
 * The direction staff text (a note, a reason, a description) reads in, from its first letter:
 * Arabic notes are right to left in the English app too. Text without letters (a number, an
 * invoice no.) has none and returns null.
 */
export function textDirection(text: string): 'rtl' | 'ltr' | null {
  const first = STRONG.exec(text)?.[0];
  if (!first) return null;
  return RTL.test(first) ? 'rtl' : 'ltr';
}

/**
 * A value of the other direction inside a sentence ("Reason: رصيد غير كافٍ" in English): kept in
 * a first-strong isolate so its full stop and numbers stay with it. Unchanged when it reads the
 * same way as the app.
 */
export function isolateIfForeign(text: string, appRtl: boolean): string {
  const dir = textDirection(text);
  return dir === null || (dir === 'rtl') === appRtl ? text : `\u2068${text}\u2069`;
}

/**
 * A number, a unit (V1, 1204), a cheque, case or invoice number inside Arabic text: kept in a
 * left-to-right isolate, so it stays where it is written and does not turn the line left to right
 * ("V1  حصتك 30%" read as "%حصتك 30  V1"). English text needs none and is left as it is.
 */
export function ltrIn(lang: 'ar' | 'en', text: string): string {
  // Arabic text (a tenant's Arabic name) reads right to left as it is.
  return lang === 'ar' && text !== '' && textDirection(text) !== 'rtl' ? ltr(text) : text;
}

/** A percentage, the app's one way: the number then %, kept together in Arabic ("72%"). */
export function percentText(pct: number | string, lang: 'ar' | 'en'): string {
  return ltrIn(lang, `${String(pct)}%`);
}

/** A negative amount in Arabic keeps its minus in front ("-5,075 درهم", not "5,075-"). */
export function signedIn(lang: 'ar' | 'en', text: string): string {
  if (lang !== 'ar') return text;
  return text.replace(/^[-−][\d.,]+/, (n) => ltr(n));
}
