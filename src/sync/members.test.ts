import { describe, expect, it } from 'vitest'
import { authorOf, getMembers, resetMembers, setMembers } from './members'

describe('who logged a row', () => {
  const ME = 'u-me',
    OTHER = 'u-other'
  it('shows nothing on an unlinked farm, "you" for own and unknown-author rows', () => {
    expect(authorOf(OTHER, { userId: undefined, role: 'owner', members: {} })).toBeUndefined()
    expect(authorOf(ME, { userId: ME, role: 'worker', members: {} })).toEqual({ kind: 'you' })
    expect(authorOf(undefined, { userId: ME, role: 'worker', members: {} })).toEqual({ kind: 'you' })
    expect(authorOf(undefined, { userId: ME, role: 'owner', members: {} })).toEqual({ kind: 'you' })
  })
  it("a worker sees every other row as the owner's; the owner sees the member's email name", () => {
    expect(authorOf(OTHER, { userId: ME, role: 'worker', members: { [OTHER]: 'someone@x.test' } })).toEqual({
      kind: 'owner',
    })
    expect(authorOf(OTHER, { userId: ME, role: 'owner', members: { [OTHER]: 'ravi.k@x.test' } })).toEqual({
      kind: 'name',
      name: 'ravi.k',
    })
    expect(authorOf('12345678-abcd', { userId: ME, role: 'owner', members: {} })).toEqual({
      kind: 'name',
      name: '12345678',
    })
  })
  it('caches the member list by user id', () => {
    resetMembers()
    setMembers('farm', [
      { user_id: OTHER, email: 'ravi@x.test', role: 'worker', created_at: '' },
      { user_id: 'u-none', email: null, role: 'worker', created_at: '' },
    ])
    expect(getMembers()).toEqual({ [OTHER]: 'ravi@x.test' })
    resetMembers()
    expect(getMembers()).toEqual({})
  })
})
