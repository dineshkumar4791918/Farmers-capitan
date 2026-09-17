// Opt-in crash reporting (migration 0009).
//
// Until a farmer turns this on, nothing here does anything: the errors stay on the phone, as
// they always did, and the only way one reaches anyone is More -> Send feedback. The problem
// with that is not privacy, it is silence — an app can be broken on a phone for weeks and
// nobody hears. So this offers to carry the very same text the email would have carried.
//
// The same text, exactly: the entries are read from the buffer src/lib/errorLog.ts already
// redacts, so no address, no amount and no farm, pen, animal or feed name leaves the phone.
// Nothing is sent when the switch is off, when the phone is not signed in, or when it is not
// following a cloud farm — the report is stored against that farm and its owner reads it.
//
// What has gone is remembered as one timestamp rather than a flag per entry: the buffer is
// append-only with the newest last, so "everything up to here" is all the bookkeeping needed,
// and a failed upload simply leaves the mark where it was and tries again after the next sync.

import { RPC } from '../sync/contract'
import { readErrors, type ErrorEntry } from './errorLog'

/** Set to '1' once the farmer turns reporting on. Absent or anything else means off. */
export const CRASH_REPORTS_KEY = 'fc:crashReports'
/** `at` of the newest entry already uploaded. */
export const CRASH_REPORTS_SENT_KEY = 'fc:crashReportsSentAt'

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

const read = (key: string): string | null => {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}
const write = (key: string, value: string): void => {
  try {
    storage()?.setItem(key, value)
  } catch {
    /* storage full or blocked: the next attempt re-sends, which the server de-duplicates by nothing
       at all — a repeat is a repeat. Better than losing the switch. */
  }
}

/** Off unless the farmer turned it on. Never assume consent from silence. */
export function crashReportsOn(): boolean {
  return read(CRASH_REPORTS_KEY) === '1'
}

export function setCrashReportsOn(on: boolean): void {
  try {
    if (on) storage()?.setItem(CRASH_REPORTS_KEY, '1')
    else storage()?.removeItem(CRASH_REPORTS_KEY)
  } catch {
    /* storage unavailable: the switch simply does not stick */
  }
}

/** Entries recorded since the last successful upload, oldest first. */
export function unsentErrors(entries: ErrorEntry[] = readErrors()): ErrorEntry[] {
  const since = read(CRASH_REPORTS_SENT_KEY)
  if (!since) return entries
  const cut = Date.parse(since)
  if (Number.isNaN(cut)) return entries
  return entries.filter((e) => {
    const at = Date.parse(e.at)
    return Number.isNaN(at) || at > cut
  })
}

interface Api {
  rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>
}

/**
 * Sends what has not gone yet and returns how many the server stored. Does nothing and returns
 * 0 when the switch is off, when there is no farm to store them against, or when there is
 * nothing new. Never throws: a crash report that crashes the app would be a poor joke.
 */
export async function uploadCrashReports(api: Api, farmId: string | undefined): Promise<number> {
  if (!crashReportsOn() || !farmId) return 0
  const pending = unsentErrors()
  if (pending.length === 0) return 0
  try {
    const stored = await api.rpc<number>(RPC.reportError, { p_farm_id: farmId, p_entries: pending })
    // The mark moves on whatever the server chose to keep: entries it dropped for being past a
    // ceiling are not worth sending for ever, and the phone keeps its own copy either way.
    write(CRASH_REPORTS_SENT_KEY, pending[pending.length - 1].at)
    return typeof stored === 'number' ? stored : 0
  } catch {
    return 0 // offline, signed out, or no longer a member: the next sync tries again
  }
}
