import { daysBetween } from '../calc/dates'

let currency = 'INR'
let locale = 'en-IN'

export function setMoneyFormat(cur: string, lang: string): void {
  currency = cur || 'INR'
  locale = lang === 'ta' ? 'ta-IN' : 'en-IN'
}

const cache = new Map<string, Intl.NumberFormat>()
function nf(key: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const k = `${locale}|${key}`
  let f = cache.get(k)
  if (!f) {
    f = new Intl.NumberFormat(locale, opts)
    cache.set(k, f)
  }
  return f
}

/** Format paise as a currency string with no decimals (or a fixed number of them). */
export function money(paise: number, opts: { sign?: boolean; decimals?: number } = {}): string {
  const d = opts.decimals ?? 0
  const rupees = Math.round(paise) / 100
  const s = nf(`cur|${currency}|${d}`, {
    style: 'currency',
    currency,
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(Math.abs(rupees))
  if (rupees < 0) return `-${s}`
  return opts.sign && rupees > 0 ? `+${s}` : s
}

export function num(n: number, digits = 1): string {
  return nf(`num|${digits}`, { maximumFractionDigits: digits }).format(n)
}

export function toPaise(rupees: string | number): number {
  const v = typeof rupees === 'string' ? parseFloat(rupees) : rupees
  return Number.isFinite(v) ? Math.round(v * 100) : 0
}

export function fromPaise(paise: number | undefined): string {
  return paise === undefined ? '' : String(Math.round(paise) / 100)
}

/**
 * An ISO date (yyyy-mm-dd) as dd/mm/yyyy, the way it is written on a farm here.
 * Empty for an empty or malformed value, so a caller can show a placeholder instead.
 * `dateShort` is the same thing with a two-digit year, for tight rows.
 */
export function dateDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

export function dateShort(iso: string, today?: string): string {
  if (today && iso === today) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

export function ago(iso: string, today: string): number {
  return daysBetween(iso, today)
}
