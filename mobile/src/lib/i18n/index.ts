// Interface languages (2026-12-25, user: the app is international, «все основные языки»).
//
// Russian is the source text: every UI string in the code stays Russian and goes through tr() at the
// moment it is drawn. Each locale file maps the Russian text to its translation, so adding a language
// is one more JSON file plus a line in LANGUAGES. A string with no translation falls back to English,
// then to the Russian original, so a missed string never shows a key.
//
// The phone language is used unless the user picked one in Profile → Язык. Phone languages we do not
// have get English. The root layout redraws the whole app when the language changes (key={lang}),
// so tr() needs no hook. Never call tr() at module level: such a constant would keep the language the
// app started with. Keep module constants Russian and call tr(label) where they are drawn.
//
// Server messages (FastAPI `detail`, job `stage`/`error`) are Russian too and go through trServer(),
// which also matches the ones that carry numbers («Файл больше 200 МБ»).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { create } from 'zustand';

import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import hi from './locales/hi.json';
import id from './locales/id.json';
import it from './locales/it.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import pt from './locales/pt.json';
import tr_ from './locales/tr.json';
import vi from './locales/vi.json';
import zh from './locales/zh.json';

export type Lang = 'ru' | 'en' | 'vi' | 'es' | 'pt' | 'fr' | 'de' | 'it' | 'tr' | 'id' | 'zh' | 'ja' | 'ko' | 'hi';

/** In the order the picker shows them; each name is written in its own language. */
export const LANGUAGES: { id: Lang; name: string; locale: string }[] = [
  { id: 'en', name: 'English', locale: 'en-US' },
  { id: 'ru', name: 'Русский', locale: 'ru-RU' },
  { id: 'vi', name: 'Tiếng Việt', locale: 'vi-VN' },
  { id: 'es', name: 'Español', locale: 'es-ES' },
  { id: 'pt', name: 'Português (Brasil)', locale: 'pt-BR' },
  { id: 'fr', name: 'Français', locale: 'fr-FR' },
  { id: 'de', name: 'Deutsch', locale: 'de-DE' },
  { id: 'it', name: 'Italiano', locale: 'it-IT' },
  { id: 'tr', name: 'Türkçe', locale: 'tr-TR' },
  { id: 'id', name: 'Bahasa Indonesia', locale: 'id-ID' },
  { id: 'zh', name: '简体中文', locale: 'zh-CN' },
  { id: 'ja', name: '日本語', locale: 'ja-JP' },
  { id: 'ko', name: '한국어', locale: 'ko-KR' },
  { id: 'hi', name: 'हिन्दी', locale: 'hi-IN' },
];

type Dict = Record<string, string>;
const DICTS: Partial<Record<Lang, Dict>> = { en, vi, es, pt, fr, de, it, tr: tr_, id, zh, ja, ko, hi };

/** The phone's first language we have; English for the rest of the world. */
export function phoneLang(): Lang {
  try {
    for (const l of getLocales()) {
      const code = (l.languageCode ?? '').toLowerCase();
      if (LANGUAGES.some((x) => x.id === code)) return code as Lang;
    }
  } catch {}
  return 'en';
}

let current: Lang = phoneLang();

const KEY = 'hella-lang';

type LangState = {
  /** The language on screen. */
  lang: Lang;
  /** null = follow the phone. */
  picked: Lang | null;
  ready: boolean;
  pick: (l: Lang | null) => void;
};

export const useLang = create<LangState>()((set) => ({
  lang: current,
  picked: null,
  ready: false,
  pick: (picked) => {
    current = picked ?? phoneLang();
    set({ picked, lang: current });
    void (picked ? AsyncStorage.setItem(KEY, picked) : AsyncStorage.removeItem(KEY)).catch(() => {});
  },
}));

/** Reads the user's choice before the first screen is drawn (the root layout waits for `ready`). */
export async function initLang() {
  try {
    const saved = (await AsyncStorage.getItem(KEY)) as Lang | null;
    if (saved && LANGUAGES.some((x) => x.id === saved)) {
      current = saved;
      useLang.setState({ picked: saved, lang: saved });
    }
  } catch {}
  useLang.setState({ ready: true });
}

export const lang = () => current;

/** BCP 47 tag for dates and numbers (toLocaleString). */
export const locale = () => LANGUAGES.find((l) => l.id === current)?.locale ?? 'en-US';

function fill(s: string, vars?: Record<string, unknown>) {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? '') : m));
}

function lookup(src: string): string | undefined {
  if (current === 'ru') return src;
  return DICTS[current]?.[src] || en[src as keyof typeof en] || undefined;
}

/** Translate a Russian UI string. `{name}` placeholders are filled from vars. */
export function tr(src: string, vars?: Record<string, unknown>): string {
  if (!src) return src;
  return fill(lookup(src) ?? src, vars);
}

/**
 * A message from the separation server. Exact text first; then the same text with its numbers taken
 * out («Файл больше 200 МБ» → «Файл больше {0} МБ»), and the numbers put back into the translation.
 */
export function trServer(msg: string | null | undefined): string {
  if (!msg) return msg ?? '';
  if (current === 'ru') return msg;
  const exact = lookup(msg);
  if (exact) return exact;
  const nums: string[] = [];
  const key = msg.replace(/\d+(?:[.,]\d+)?/g, (n) => `{${nums.push(n) - 1}}`);
  const hit = nums.length ? lookup(key) : undefined;
  if (hit) return fill(hit, Object.fromEntries(nums.map((n, i) => [String(i), n])));
  return msg;
}

/** Word for a count. Russian has three forms; the other languages use singular for 1, else plural. */
export function plural(n: number, one: string, few: string, many: string) {
  if (current === 'ru') {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  if (['vi', 'zh', 'ja', 'ko', 'id'].includes(current)) return tr(many);
  return Math.abs(n) === 1 ? tr(one) : tr(many);
}
