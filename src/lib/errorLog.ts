import type { Snapshot } from '../calc/snapshot'

/**
 * Ring buffer of the last errors on this phone (backlog item 10). Nothing leaves the phone
 * unless the user sends a problem report from the More screen or the error boundary.
 * Stored text is redacted first: no email, no amount, no farm, pen, animal or feed name.
 */
export interface ErrorEntry {
  at: string
  message: string
  stack: string
  screen: string
  version: string
  userAgent: string
  language: string
}

export const ERRORS_KEY = 'fc.errors'
export const MAX_ERRORS = 20
const STACK_MAX = 2000

/** Names that must never appear in a stored error: taken from the current snapshot. */
export interface RedactNames {
  currency?: string
  names: string[]
}

let currentNames: RedactNames = { names: [] }

export function redactNamesFrom(s: Pick<Snapshot, 'farm' | 'pens' | 'animals' | 'feedItems'>): RedactNames {
  const names = [
    s.farm.name,
    ...s.pens.map((p) => p.name),
    ...s.animals.map((a) => a.tagNo),
    ...s.feedItems.map((f) => f.name),
  ]
  return { currency: s.farm.currency, names: names.map((n) => n.trim()).filter((n) => n.length > 0) }
}

/** Remembered for the global handlers, which have no snapshot at hand. */
export function setRedactNames(n: RedactNames): void {
  currentNames = n
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c)

export function redact(text: string, names: RedactNames = currentNames): string {
  let out = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/[\d][\d,]*(?:\.\d+)?\s?\/\s?kg\b/gi, '[amount]')
  const cur = ['₹', 'Rs\\.?', 'INR', ...(names.currency ? [escapeRe(names.currency)] : [])].join('|')
  out = out.replace(new RegExp(`(?:${cur})\\s?[\\d][\\d,]*(?:\\.\\d+)?`, 'gi'), '[amount]')
  const list = [...new Set(names.names)].sort((a, b) => b.length - a.length)
  for (const name of list) {
    // Whole-word only, so a pen called "A" does not eat every letter a.
    out = out.replace(new RegExp(escapeRe(name), 'gi'), (m: string, offset: number, whole: string) =>
      isWordChar(whole[offset - 1]) || isWordChar(whole[offset + m.length]) ? m : '[name]',
    )
  }
  return out
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export function readErrors(): ErrorEntry[] {
  try {
    const raw = storage()?.getItem(ERRORS_KEY)
    const v: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? (v as ErrorEntry[]) : []
  } catch {
    return []
  }
}

function writeErrors(entries: ErrorEntry[]): void {
  try {
    storage()?.setItem(ERRORS_KEY, JSON.stringify(entries))
  } catch {
    /* storage full or blocked: the report just has less */
  }
}

function appVersion(): string {
  try {
    return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''
  } catch {
    return ''
  }
}

/** Adds one error to the buffer (newest last, oldest dropped past MAX_ERRORS). Never throws. */
export function recordError(err: unknown, screen?: string, names: RedactNames = currentNames): ErrorEntry | null {
  try {
    const e = err instanceof Error ? err : undefined
    const message = e?.message ?? (typeof err === 'string' ? err : safeString(err))
    const entry: ErrorEntry = {
      at: new Date().toISOString(),
      message: redact(message, names),
      stack: redact((e?.stack ?? '').slice(0, STACK_MAX), names),
      screen: redact(screen ?? currentPath(), names),
      version: appVersion(),
      userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
      language:
        typeof document === 'undefined'
          ? ''
          : document.documentElement.lang || (typeof navigator === 'undefined' ? '' : navigator.language),
    }
    const prev = readErrors()
    const last = prev[prev.length - 1]
    // The same error twice within two seconds (StrictMode double render, boundary plus window handler) counts once.
    if (
      last &&
      last.message === entry.message &&
      last.screen === entry.screen &&
      Date.parse(entry.at) - Date.parse(last.at) < 2000
    )
      return last
    writeErrors([...prev, entry].slice(-MAX_ERRORS))
    return entry
  } catch {
    return null
  }
}

function safeString(v: unknown): string {
  try {
    return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)
  } catch {
    return 'unknown error'
  }
}

function currentPath(): string {
  try {
    return typeof location === 'undefined' ? '' : location.pathname
  } catch {
    return ''
  }
}

/** Global handlers for uncaught errors and rejections. Call once at startup. */
export function installErrorLog(): void {
  if (typeof window === 'undefined') return
  window.addEventListener('error', (ev) => {
    recordError(ev.error ?? ev.message)
  })
  window.addEventListener('unhandledrejection', (ev) => {
    recordError(ev.reason)
  })
}

export interface ReportContext {
  version: string
  device: string
  language: string
}

/** The email body: version, device, language, count, then the entries newest first. */
export function errorReportBody(entries: ErrorEntry[], ctx: ReportContext): string {
  const head = [
    `Farmers Captain problem report`,
    `Version: ${ctx.version}`,
    `Device: ${ctx.device}`,
    `Language: ${ctx.language}`,
    `Errors recorded: ${entries.length}`,
  ]
  const body = [...entries]
    .reverse()
    .map((e, i) =>
      [
        '',
        `--- ${i + 1}${i === 0 ? ' (newest)' : ''} ---`,
        `Time: ${e.at}`,
        `Screen: ${e.screen}`,
        `Version: ${e.version}`,
        `Message: ${e.message}`,
        ...(e.stack ? [`Stack: ${e.stack}`] : []),
      ].join('\n'),
    )
  return [...head, ...body, ''].join('\n')
}
