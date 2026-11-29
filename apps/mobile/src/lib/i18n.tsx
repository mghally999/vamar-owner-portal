import { getLocales } from 'expo-localization';
import * as Updates from 'expo-updates';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { I18nManager, Platform } from 'react-native';
import {
  formatAmount,
  formatDate,
  formatMonth,
  formatNumber,
  type Lang,
  type PlainDate,
} from './shared';
import { messages, type MessageKey } from './messages';
import { signedIn } from './bidi';
import { pluralForm } from './plural';
import { getItem, setItem } from './storage';

interface I18n {
  lang: Lang;
  isRTL: boolean;
  ready: boolean;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  /** Counted text: `key_one`, `key_two`, `key_few` or `key_many` when the language has that form for `n`, else `key`; `{n}` is filled. */
  tn: (key: MessageKey, n: number) => string;
  money: (fils: number | null | undefined) => string;
  num: (fils: number) => string;
  date: (d: string | null | undefined) => string;
  month: (d: string) => string;
  pick: (ar: string, en: string) => string;
  /** Switch language: persists, flips RTL, and reloads the app (RN needs a restart for RTL). */
  switchLang: (l: Lang) => Promise<void>;
}

const Ctx = createContext<I18n | null>(null);

function deviceDefault(): Lang {
  const first = getLocales().at(0);
  return first?.languageCode === 'en' ? 'en' : 'ar';
}

interface WebDocument {
  documentElement: { dir: string; lang: string };
  title?: string;
  querySelector?: (
    selector: string,
  ) => { setAttribute: (name: string, value: string) => void } | null;
}

/**
 * On the web the layout direction is the page's `dir` attribute (CSS), not React Native's RTL
 * flag, which never changes there; reloading to flip it would loop. The tab title and the page
 * description follow the language too (public/index.html starts them in Arabic).
 */
function applyWebDirection(l: Lang): void {
  const doc = (globalThis as { document?: WebDocument }).document;
  const el = doc?.documentElement;
  if (!doc || !el) return;
  el.dir = l === 'ar' ? 'rtl' : 'ltr';
  el.lang = l;
  doc.title = messages[l].web_title;
  doc
    .querySelector?.('meta[name="description"]')
    ?.setAttribute('content', messages[l].web_description);
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>('ar');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void (async () => {
      const saved = await getItem('lang');
      const l: Lang = saved === 'en' || saved === 'ar' ? saved : deviceDefault();
      setLang(l);
      const rtl = l === 'ar';
      if (Platform.OS === 'web') {
        applyWebDirection(l);
      } else if (I18nManager.isRTL !== rtl) {
        // React Native applies the layout direction on the next launch, so the very first
        // start in Arabic flips the flag and reloads once instead of showing an LTR screen.
        I18nManager.allowRTL(rtl);
        I18nManager.forceRTL(rtl);
        try {
          await Updates.reloadAsync();
          return;
        } catch {
          // Reload unavailable (plain dev client): continue with the current direction.
        }
      }
      setReady(true);
    })();
  }, []);

  const switchLang = useCallback(async (l: Lang) => {
    await setItem('lang', l);
    if (Platform.OS === 'web') {
      applyWebDirection(l);
      setLang(l);
      return;
    }
    const rtl = l === 'ar';
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    setLang(l);
    try {
      await Updates.reloadAsync();
    } catch {
      // In a dev client reloadAsync may be unavailable; the new direction applies on next launch.
    }
  }, []);

  const value = useMemo<I18n>(() => {
    const dict = messages[lang];
    return {
      lang,
      isRTL: lang === 'ar',
      ready,
      t: (key, vars) => {
        let s = dict[key];
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
        return s;
      },
      tn: (key, n) => {
        const form = dict[`${key}_${pluralForm(n, lang)}` as MessageKey] as string | undefined;
        return (form ?? dict[key]).replaceAll('{n}', String(n));
      },
      // A negative amount keeps its minus in front in Arabic; others are unchanged.
      money: (fils) =>
        fils === null || fils === undefined ? '—' : signedIn(lang, formatAmount(fils, lang)),
      num: (fils) => signedIn(lang, formatNumber(fils, lang)),
      date: (d) => (d ? formatDate(d as PlainDate, lang) : '—'),
      month: (d) => formatMonth(d as PlainDate, lang),
      pick: (ar, en) => (lang === 'ar' ? ar : en),
      switchLang,
    };
  }, [lang, ready, switchLang]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** For a provider that may render outside LangProvider (its own tests): null there. */
export function useI18nIfAny(): I18n | null {
  return useContext(Ctx);
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside LangProvider');
  return v;
}
