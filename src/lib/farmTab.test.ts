// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { farmTabPath, rememberFarmTab } from './farmTab'

describe('the Farm tab', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('opens where the farmer last was', () => {
    expect(farmTabPath()).toBe('/animals')
    rememberFarmTab('crops')
    expect(farmTabPath()).toBe('/crops')
    expect(localStorage.getItem('fc.farmTab')).toBe('crops')
    rememberFarmTab('animals')
    expect(farmTabPath()).toBe('/animals')
  })

  it('opens Animals on a phone that refuses storage', () => {
    const refuse = () => {
      throw new Error('refused')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
    expect(() => rememberFarmTab('crops')).not.toThrow()
    expect(farmTabPath()).toBe('/animals')
  })
})
