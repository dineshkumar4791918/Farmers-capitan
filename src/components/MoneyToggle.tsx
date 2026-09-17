import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { money } from '../lib/format'

/**
 * Home's money preference (item 13). The owner asked to be able to hide the figures while
 * people are standing around, and to have the phone remember the choice.
 *
 * It is a display preference of ONE screen, kept per phone beside the banner flags, and it is
 * not the worker rule: a worker never sees money whatever this says, because the server never
 * sends prices and <OwnerOnly> never renders them. Default hidden, so a phone that has never
 * been asked shows no money at all.
 */
export const MONEY_HIDDEN_KEY = 'fc:home:money'

/** What a hidden figure reads as. */
export const MONEY_DASH = '—'

/** Hidden unless this phone has explicitly asked to see it. Storage throws in a private window. */
function readHidden(): boolean {
  try {
    return localStorage.getItem(MONEY_HIDDEN_KEY) !== 'show'
  } catch {
    return true
  }
}

function writeHidden(hidden: boolean): void {
  try {
    localStorage.setItem(MONEY_HIDDEN_KEY, hidden ? 'hide' : 'show')
  } catch {
    /* a phone that refuses storage simply asks again next time */
  }
}

export function useMoneyHidden(): [boolean, () => void] {
  const [hidden, setHidden] = useState(readHidden)
  const toggle = useCallback(() => {
    const next = !hidden
    writeHidden(next)
    setHidden(next)
  }, [hidden])
  return [hidden, toggle]
}

const eye = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const eyeOff = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M2 12s3.6-6 10-6c1.8 0 3.4.5 4.7 1.2M22 12s-3.6 6-10 6c-1.8 0-3.4-.5-4.7-1.2" />
    <path d="M4 4l16 16" />
  </svg>
)

/** The one control, in Home's header. Owners only: it is meaningless on a worker's phone. */
export function MoneyToggle({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  const label = hidden ? t('home.showMoney') : t('home.hideMoney')
  return (
    <button
      type="button"
      className="icon-btn money-toggle"
      aria-label={label}
      aria-pressed={hidden}
      title={label}
      onClick={onToggle}
    >
      {hidden ? eyeOff : eye}
    </button>
  )
}

/** A figure on Home: the amount, or a dash of the same weight when money is hidden. */
/**
 * `v` undefined means the figure is not known yet: the history it is summed from is still
 * loading (src/components/HomeMoneyTile.tsx). It shows the same dash as a hidden figure, so the
 * tile keeps its shape and nothing below it moves when the number arrives.
 */
export function HomeMoney({ v, sign, hidden }: { v?: number; sign?: boolean; hidden: boolean }) {
  if (hidden || v === undefined) return <span className="money-off">{MONEY_DASH}</span>
  const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : ''
  return <span className={cls}>{money(v, { sign })}</span>
}

/** The same thing where a string is needed (a tile's sub-line). */
export function homeMoney(v: number | undefined, hidden: boolean): string {
  return hidden || v === undefined ? MONEY_DASH : money(v)
}
