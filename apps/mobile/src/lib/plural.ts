/**
 * Plural forms for counted text. Arabic has six (CLDR): 1 one, 2 two, 3 to 10 few, 11 to 99 many
 * (by the last two digits), and other for 0, 100, 101, 102 and the like. English has one and other.
 * Written out because Hermes has no Intl.PluralRules.
 */
import type { Lang } from './shared';

export type PluralForm = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export function pluralForm(n: number, lang: Lang): PluralForm {
  // Nothing at all is said in words where a text has the form ("No items"); else as "other".
  if (n === 0) return 'zero';
  if (lang === 'en') return n === 1 ? 'one' : 'other';
  if (n === 1) return 'one';
  if (n === 2) return 'two';
  const last2 = n % 100;
  if (last2 >= 3 && last2 <= 10) return 'few';
  if (last2 >= 11 && last2 <= 99) return 'many';
  return 'other';
}
