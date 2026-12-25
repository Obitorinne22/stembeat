// Public documents (docs/legal, published by GitHub Pages) and the version people agree to.
import * as WebBrowser from 'expo-web-browser';

import { useLang } from './i18n';

/** Raise it when the terms or the consent text change: everyone is then asked again. */
export const DOCS_VERSION = '2026-12-25';

const BASE = 'https://obitorinne22.github.io/stembeat';

export type LegalPage = 'terms' | 'privacy' | 'consent' | 'consent-public' | 'copyright' | 'delete-account';

/** Russian pages for the Russian interface, English ones for every other language. */
export function openLegal(page: LegalPage) {
  const lang = useLang.getState().lang === 'ru' ? 'ru' : 'en';
  void WebBrowser.openBrowserAsync(`${BASE}/${lang}/${page}.html`);
}
