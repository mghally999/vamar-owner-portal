/**
 * The status bar's time and icons sit on whatever is at the top of the screen: the screen header
 * once signed in (slate in the default theme, white in the White theme), the page itself on the
 * sign-in screens, the lock and update screens over everything. Their colour decides between
 * light and dark icons, so the clock stays readable in every theme and mode.
 */
import type { SemanticColors } from '@vamar/tokens';

/** The lock screen's own background (src/screens/lock.tsx). */
export const LOCK_BACKGROUND = '#25323a';

export interface TopOfScreen {
  signedIn: boolean;
  locked: boolean;
  updateRequired: boolean;
  colors: Pick<SemanticColors, 'bg' | 'header' | 'hero'>;
}

/** The colour behind the status bar. */
export function statusBarBackground(s: TopOfScreen): string {
  if (s.updateRequired) return s.colors.hero;
  if (!s.signedIn) return s.colors.bg;
  if (s.locked) return LOCK_BACKGROUND;
  return s.colors.header;
}

/** 'light' icons on a dark colour, 'dark' icons on a light one (`#rrggbb`). */
export function statusBarStyleOn(color: string): 'light' | 'dark' {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return 'dark';
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h ?? '0', 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.4 ? 'light' : 'dark';
}

export function statusBarStyle(s: TopOfScreen): 'light' | 'dark' {
  return statusBarStyleOn(statusBarBackground(s));
}
