/**
 * Keeps a left-to-right run (a phone number, a code) whole inside Arabic text. Without the
 * isolate the leading "+" of "+971..." follows the Arabic direction and lands on the wrong side.
 */
export function ltr(text: string): string {
  return `⁦${text}⁩`;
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
  return dir === null || (dir === 'rtl') === appRtl ? text : `⁨${text}⁩`;
}
