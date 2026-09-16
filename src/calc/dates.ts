const DAY_MS = 86_400_000

export function todayISO(): string {
  const d = new Date()
  return toISO(d)
}

export function toISO(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** Number of calendar days from a to b (b - a). Negative if b is before a. */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / DAY_MS)
}

/** Inclusive day count of [a, b]; 0 if b is before a. */
export function inclusiveDays(a: string, b: string): number {
  const n = daysBetween(a, b) + 1
  return n > 0 ? n : 0
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function maxDate(a: string, b: string): string {
  return a > b ? a : b
}
export function minDate(a: string, b: string): string {
  return a < b ? a : b
}

export function* eachDay(from: string, to: string): Generator<string> {
  let d = from
  while (d <= to) {
    yield d
    d = addDays(d, 1)
  }
}
