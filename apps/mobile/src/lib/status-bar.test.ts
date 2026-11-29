import { themes } from '@vamar/tokens';
import { describe, expect, it } from 'vitest';
import { statusBarStyle } from './status-bar';

const signedIn = { signedIn: true, locked: false, updateRequired: false };

describe('the status bar icons', () => {
  it('are light on the slate header of the default theme, and in dark mode', () => {
    expect(statusBarStyle({ ...signedIn, colors: themes.default })).toBe('light');
    expect(statusBarStyle({ ...signedIn, colors: themes.dark })).toBe('light');
  });

  it('are dark on the white header of the White theme', () => {
    expect(statusBarStyle({ ...signedIn, colors: themes.white })).toBe('dark');
  });

  it('follow the page on the sign-in screens, which have no header', () => {
    const out = { ...signedIn, signedIn: false };
    expect(statusBarStyle({ ...out, colors: themes.default })).toBe('dark');
    expect(statusBarStyle({ ...out, colors: themes.dark })).toBe('light');
  });

  it('are light over the slate lock screen, and follow the update screen in each theme', () => {
    expect(statusBarStyle({ ...signedIn, locked: true, colors: themes.white })).toBe('light');
    expect(statusBarStyle({ ...signedIn, updateRequired: true, colors: themes.default })).toBe(
      'light',
    );
    expect(statusBarStyle({ ...signedIn, updateRequired: true, colors: themes.white })).toBe(
      'dark',
    );
  });
});
