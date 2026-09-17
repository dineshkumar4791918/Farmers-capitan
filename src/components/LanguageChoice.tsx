import type { Language } from '../db/types'
import { LANG_KEY, setLanguage } from '../i18n'

/**
 * "Has this phone ever chosen a language?" — its own key, separate from `fc:lang`, so the
 * question is asked exactly once and an existing user who already has a stored language is
 * never asked at all.
 */
const CHOSEN_KEY = 'fc:langChosen'

/**
 * True when the first-run chooser should be offered: nothing was ever chosen on this phone.
 *
 * Read synchronously (localStorage is synchronous), so App can decide before its first render
 * and a returning user never sees the dialog flash. A phone with storage blocked throws here;
 * it answers "no": the app then opens in English rather than asking on every single load.
 */
export function languageChoicePending(): boolean {
  try {
    return !localStorage.getItem(CHOSEN_KEY) && !localStorage.getItem(LANG_KEY)
  } catch {
    return false
  }
}

/** Applies the choice and writes both keys, so neither the app nor this dialog asks again. */
export function rememberLanguageChoice(lang: Language): void {
  try {
    localStorage.setItem(CHOSEN_KEY, '1')
  } catch {
    /* storage blocked: the choice still applies for this session */
  }
  setLanguage(lang) // writes fc:lang and switches i18next
}

/**
 * The very first screen on a brand-new phone: two taps to the app.
 *
 * Every word here is a literal, not a `t()` key. The whole point of the screen is that the
 * reader has not chosen a language yet, so each option is written in its own script and the
 * reader picks out theirs. There is no third option, no Cancel and no way to dismiss it.
 */
export function LanguageChoice({ onChoose }: { onChoose: (lang: Language) => void }) {
  return (
    <div className="lang-choice">
      <div className="lang-card">
        <img src="/icon.svg" alt="" width={72} height={72} />
        <h1>Farmers Captain</h1>
        <p className="muted">Choose your language · மொழியைத் தேர்ந்தெடுக்கவும்</p>
        <button type="button" className="btn block big lang-pick" lang="en" onClick={() => onChoose('en')}>
          English
        </button>
        <button type="button" className="btn block big lang-pick" lang="ta" onClick={() => onChoose('ta')}>
          தமிழ்
        </button>
      </div>
    </div>
  )
}
