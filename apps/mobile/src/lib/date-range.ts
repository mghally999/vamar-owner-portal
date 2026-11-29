/**
 * A date range said once: the shared year and month are not repeated, so a week fits a title
 * line in either language ("23–29 Nov 2026", "28 Dec 2026 – 3 Jan 2027").
 */
import { formatDate, type Lang, type PlainDate } from './shared';

export function formatDateRange(from: PlainDate, to: PlainDate, lang: Lang): string {
  const end = formatDate(to, lang);
  if (from === to) return end;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))}–${end}`;
  const start = formatDate(from, lang);
  if (from.slice(0, 4) === to.slice(0, 4)) return `${start.replace(/ \d{4}$/, '')} – ${end}`;
  return `${start} – ${end}`;
}
