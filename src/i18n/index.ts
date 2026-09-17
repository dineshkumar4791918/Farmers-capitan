import i18n from 'i18next'
import type { ParseKeys, TFunction } from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from './en'
import { ta } from './ta'

/**
 * Every dotted key of the English table (`'common.save'`, `'species.goat'`, ...).
 * Keys are typed through src/i18n/i18next.d.ts, so a misspelt literal fails tsc.
 * Use this for values that come from data, e.g. `\`species.${sp}\` satisfies TranslationKey`.
 */
export type TranslationKey = ParseKeys

/** The `t` returned by useTranslation(), for helpers that take it as a parameter. */
export type Translate = TFunction

/** Narrows a key built from a string that is known to be valid at runtime; prefer typing the source instead. */
export function asTranslationKey(key: string): TranslationKey {
  return key as TranslationKey
}

/** The language the app is showing, remembered on this phone. */
export const LANG_KEY = 'fc:lang'

export function savedLanguage(): 'en' | 'ta' {
  try {
    return (localStorage.getItem(LANG_KEY) as 'en' | 'ta') || 'en'
  } catch {
    return 'en'
  }
}

export function setLanguage(lang: 'en' | 'ta'): void {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {
    /* ignore */
  }
  void i18n.changeLanguage(lang)
  document.documentElement.lang = lang
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ta: { translation: ta } },
  lng: savedLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

export default i18n
