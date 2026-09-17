// Opt-in crash reporting, client side: what leaves the phone, and above all what does not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ERRORS_KEY, type ErrorEntry } from './errorLog'
import {
  CRASH_REPORTS_KEY,
  CRASH_REPORTS_SENT_KEY,
  crashReportsOn,
  setCrashReportsOn,
  unsentErrors,
  uploadCrashReports,
} from './crashReports'

/** A tiny in-memory localStorage: these tests run in the node project, like errorLog's. */
function fakeStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, String(v))
    },
    removeItem: (k: string) => {
      m.delete(k)
    },
  }
}
const g = globalThis as { localStorage?: Storage }

beforeEach(() => {
  g.localStorage = fakeStorage()
})
afterEach(() => {
  delete g.localStorage
})

const entry = (at: string, message = 'boom'): ErrorEntry => ({
  at,
  message,
  stack: 'at x (y.js:1:1)',
  screen: '/animals',
  version: '0.1.0',
  userAgent: 'test',
  language: 'en',
})

const store = (entries: ErrorEntry[]) => localStorage.setItem(ERRORS_KEY, JSON.stringify(entries))

/** Records what the client sent and answers like report_error(). */
function api(stored?: number) {
  const calls: { name: string; args?: Record<string, unknown> }[] = []
  return {
    calls,
    rpc: vi.fn(async (name: string, args?: Record<string, unknown>) => {
      calls.push({ name, args })
      return (stored ?? (args!.p_entries as unknown[]).length) as never
    }),
  }
}

describe('the switch', () => {
  it('is off on a phone that has never been asked', () => {
    expect(crashReportsOn()).toBe(false)
  })

  it('turns on and off again, and off removes the key rather than storing a no', () => {
    setCrashReportsOn(true)
    expect(crashReportsOn()).toBe(true)
    expect(localStorage.getItem(CRASH_REPORTS_KEY)).toBe('1')
    setCrashReportsOn(false)
    expect(crashReportsOn()).toBe(false)
    expect(localStorage.getItem(CRASH_REPORTS_KEY)).toBeNull()
  })
})

describe('what is still to send', () => {
  it('is everything when nothing has gone yet', () => {
    store([entry('2026-09-16T01:00:00.000Z'), entry('2026-09-16T02:00:00.000Z')])
    expect(unsentErrors()).toHaveLength(2)
  })

  it('is what was recorded after the mark', () => {
    store([entry('2026-09-16T01:00:00.000Z'), entry('2026-09-16T03:00:00.000Z')])
    localStorage.setItem(CRASH_REPORTS_SENT_KEY, '2026-09-16T02:00:00.000Z')
    expect(unsentErrors().map((e) => e.at)).toEqual(['2026-09-16T03:00:00.000Z'])
  })

  it('keeps an entry with an unreadable timestamp rather than dropping it silently', () => {
    store([entry('not a date')])
    localStorage.setItem(CRASH_REPORTS_SENT_KEY, '2026-09-16T02:00:00.000Z')
    expect(unsentErrors()).toHaveLength(1)
  })
})

describe('uploading', () => {
  beforeEach(() => {
    store([entry('2026-09-16T01:00:00.000Z'), entry('2026-09-16T02:00:00.000Z')])
  })

  it('sends nothing at all while the switch is off', async () => {
    const a = api()
    expect(await uploadCrashReports(a, 'farm-1')).toBe(0)
    expect(a.rpc).not.toHaveBeenCalled()
    expect(localStorage.getItem(CRASH_REPORTS_SENT_KEY)).toBeNull()
  })

  it('sends nothing when the phone follows no cloud farm', async () => {
    setCrashReportsOn(true)
    const a = api()
    expect(await uploadCrashReports(a, undefined)).toBe(0)
    expect(a.rpc).not.toHaveBeenCalled()
  })

  it('sends the entries once switched on, against the farm, and marks how far it got', async () => {
    setCrashReportsOn(true)
    const a = api()
    expect(await uploadCrashReports(a, 'farm-1')).toBe(2)
    expect(a.calls).toHaveLength(1)
    expect(a.calls[0].name).toBe('report_error')
    expect(a.calls[0].args!.p_farm_id).toBe('farm-1')
    expect((a.calls[0].args!.p_entries as ErrorEntry[]).map((e) => e.at)).toEqual([
      '2026-09-16T01:00:00.000Z',
      '2026-09-16T02:00:00.000Z',
    ])
    expect(localStorage.getItem(CRASH_REPORTS_SENT_KEY)).toBe('2026-09-16T02:00:00.000Z')
  })

  it('does not send the same entry twice', async () => {
    setCrashReportsOn(true)
    const a = api()
    await uploadCrashReports(a, 'farm-1')
    expect(await uploadCrashReports(a, 'farm-1')).toBe(0)
    expect(a.calls).toHaveLength(1)

    store([entry('2026-09-16T01:00:00.000Z'), entry('2026-09-16T02:00:00.000Z'), entry('2026-09-16T03:00:00.000Z')])
    expect(await uploadCrashReports(a, 'farm-1')).toBe(1)
    expect((a.calls[1].args!.p_entries as ErrorEntry[]).map((e) => e.at)).toEqual(['2026-09-16T03:00:00.000Z'])
  })

  it('leaves the mark where it was when the server cannot be reached, and retries later', async () => {
    setCrashReportsOn(true)
    const broken = {
      rpc: vi.fn(async () => {
        throw new Error('offline')
      }),
    }
    expect(await uploadCrashReports(broken, 'farm-1')).toBe(0)
    expect(localStorage.getItem(CRASH_REPORTS_SENT_KEY)).toBeNull()

    const a = api()
    expect(await uploadCrashReports(a, 'farm-1')).toBe(2)
  })

  it('sends only what errorLog already redacted, never a raw buffer of its own', async () => {
    // The whole privacy claim rests on this: the payload is the stored entries, unaltered.
    setCrashReportsOn(true)
    const a = api()
    await uploadCrashReports(a, 'farm-1')
    expect(a.calls[0].args!.p_entries).toEqual(JSON.parse(localStorage.getItem(ERRORS_KEY)!))
  })

  it('moves on past entries the server dropped for being over a ceiling', async () => {
    setCrashReportsOn(true)
    const a = api(0) // the day's ceiling is spent
    expect(await uploadCrashReports(a, 'farm-1')).toBe(0)
    expect(localStorage.getItem(CRASH_REPORTS_SENT_KEY)).toBe('2026-09-16T02:00:00.000Z')
    expect(await uploadCrashReports(a, 'farm-1')).toBe(0)
    expect(a.calls).toHaveLength(1) // not retried for ever
  })
})
