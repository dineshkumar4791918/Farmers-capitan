import { describe, expect, it } from 'vitest'
import { omit } from './omit'

describe('omit', () => {
  it('drops the named keys and leaves the input alone', () => {
    const row = { id: 'a', farmId: 'f', qty: 2, note: undefined }
    const out = omit(row, 'farmId', 'note')
    expect(out).toEqual({ id: 'a', qty: 2 })
    expect('note' in out).toBe(false)
    expect(row).toEqual({ id: 'a', farmId: 'f', qty: 2, note: undefined })
  })
  it('ignores keys the object does not have', () => {
    expect(omit({ id: 'a' } as { id: string; photo?: Blob }, 'photo')).toEqual({ id: 'a' })
  })
})
