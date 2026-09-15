import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from './en'
import { ta } from './ta'

const LANG_KEY = 'fc:lang'

export function savedLanguage(): 'en' | 'ta' {
  try { return (localStorage.getItem(LANG_KEY) as 'en' | 'ta') || 'en' } catch { return 'en' }
}

export function setLanguage(lang: 'en' | 'ta'): void {
  try { localStorage.setItem(LANG_KEY, lang) } catch { /* ignore */ }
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
