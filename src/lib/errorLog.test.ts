import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ERRORS_KEY,
  MAX_ERRORS,
  errorReportBody,
  readErrors,
  recordError,
  redact,
  redactNamesFrom,
  setRedactNames,
} from './errorLog'

/** A tiny in-memory localStorage for the node test environment. */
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
const throwingStorage = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
} as unknown as Storage
const g = globalThis as { localStorage?: Storage }

const names = redactNamesFrom({
  farm: { id: 'f', name: 'Hill farm', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '' },
  pens: [{ id: 'p', farmId: 'f', name: 'Shed A' }],
  animals: [
    {
      id: 'a',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'male',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      purchasePrice: 600000,
      status: 'active',
    },
  ],
  feedItems: [{ id: 'fi', farmId: 'f', name: 'Concentrate', unit: 'kg' }],
})

describe('error buffer (item 10)', () => {
  beforeEach(() => {
    g.localStorage = fakeStorage()
    setRedactNames({ names: [] })
  })
  afterEach(() => {
    delete g.localStorage
  })

  it('keeps the newest 20 errors, oldest dropped', () => {
    for (let i = 0; i < 25; i++) recordError(new Error(`error ${i}`), `/screen/${i}`)
    const entries = readErrors()
    expect(entries).toHaveLength(MAX_ERRORS)
    expect(entries[0].message).toBe('error 5')
    expect(entries[entries.length - 1].message).toBe('error 24')
    expect(entries[entries.length - 1].screen).toBe('/screen/24')
    expect(JSON.parse(g.localStorage!.getItem(ERRORS_KEY)!)).toHaveLength(20)
  })

  it('records the message, a truncated stack, the screen and the version; never throws on odd input', () => {
    const err = new Error('boom')
    err.stack = 'x'.repeat(5000)
    const e = recordError(err, '/animals/1')!
    expect(e.message).toBe('boom')
    expect(e.stack).toHaveLength(2000)
    expect(e.screen).toBe('/animals/1')
    expect(e.version).toBe(__APP_VERSION__)
    expect(recordError('plain string', '/x')!.message).toBe('plain string')
    expect(recordError({ code: 7 }, '/x')!.message).toBe('{"code":7}')
    expect(recordError(undefined, '/x')!.message).toBe('undefined')
  })

  it('redacts emails, amounts and every farm, pen, animal and feed name', () => {
    const text =
      'Mail farmer@example.com: G-1 in Shed A at Hill farm ate Concentrate worth ₹6,000 at 300/kg, INR 250 and Rs. 40'
    const out = redact(text, names)
    for (const secret of [
      'farmer@example.com',
      '₹6,000',
      '6,000',
      '300/kg',
      'G-1',
      'Hill farm',
      'Shed A',
      'Concentrate',
      'INR 250',
      'Rs. 40',
    ]) {
      expect(out).not.toContain(secret)
    }
    expect(out).toContain('[email]')
    expect(out).toContain('[amount]')
    expect(out).toContain('[name]')
    // Whole words only: a name inside a longer identifier stays, and plain words are untouched.
    expect(redact('key G-10 and animal', names)).toBe('key G-10 and animal')
  })

  it('the report body has the version, device and message, newest first, and none of the redacted strings', () => {
    setRedactNames(names)
    recordError(new Error('first: G-1 weighs 30 kg'), '/animals/1')
    recordError(new Error('second at Hill farm, price ₹6,000, owner a@b.co'), '/animals/2')
    const body = errorReportBody(readErrors(), { version: '9.9.9', device: 'TestPhone/1.0', language: 'ta' })
    expect(body).toContain('Version: 9.9.9')
    expect(body).toContain('Device: TestPhone/1.0')
    expect(body).toContain('Language: ta')
    expect(body).toContain('Errors recorded: 2')
    expect(body).toContain('weighs 30 kg')
    expect(body.indexOf('second at')).toBeLessThan(body.indexOf('first:'))
    for (const secret of ['G-1', 'Hill farm', '₹6,000', '6,000', 'a@b.co']) expect(body).not.toContain(secret)
    expect(errorReportBody([], { version: '1', device: 'd', language: 'en' })).toContain('Errors recorded: 0')
  })

  it('a blocked or throwing localStorage never throws out', () => {
    g.localStorage = throwingStorage
    expect(() => recordError(new Error('x'), '/')).not.toThrow()
    expect(readErrors()).toEqual([])
    delete g.localStorage
    expect(() => recordError(new Error('y'), '/')).not.toThrow()
    expect(readErrors()).toEqual([])
  })
})
