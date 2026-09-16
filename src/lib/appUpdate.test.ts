import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyUpdate,
  bindUpdater,
  getAppUpdate,
  markNeedRefresh,
  markOfflineReady,
  resetAppUpdate,
  subscribeAppUpdate,
} from './appUpdate'

describe('appUpdate store', () => {
  beforeEach(() => resetAppUpdate())

  it('starts with nothing pending', () => {
    expect(getAppUpdate()).toEqual({ needRefresh: false, offlineReady: false, applying: false })
  })

  it('markNeedRefresh flips the flag once and notifies subscribers once', () => {
    const seen: boolean[] = []
    const unsub = subscribeAppUpdate(() => seen.push(getAppUpdate().needRefresh))
    markNeedRefresh()
    markNeedRefresh()
    expect(seen).toEqual([true])
    expect(getAppUpdate().needRefresh).toBe(true)
    unsub()
    markOfflineReady()
    expect(seen).toEqual([true]) // unsubscribed
    expect(getAppUpdate().offlineReady).toBe(true)
  })

  it('keeps the same snapshot reference while nothing changes', () => {
    const a = getAppUpdate()
    markNeedRefresh()
    const b = getAppUpdate()
    expect(b).not.toBe(a)
    markNeedRefresh()
    expect(getAppUpdate()).toBe(b)
  })

  it('applyUpdate does nothing until a new version is ready', async () => {
    const updater = vi.fn(async () => {})
    bindUpdater(updater)
    await applyUpdate()
    expect(updater).not.toHaveBeenCalled()
    expect(getAppUpdate().applying).toBe(false)
  })

  it('applyUpdate calls the bound updater with reload=true, once, and marks applying', async () => {
    let release: () => void = () => {}
    const updater = vi.fn(
      () =>
        new Promise<void>((res) => {
          release = res
        }),
    )
    bindUpdater(updater)
    markNeedRefresh()
    const p1 = applyUpdate()
    expect(getAppUpdate().applying).toBe(true)
    await applyUpdate() // second tap while applying: ignored
    expect(updater).toHaveBeenCalledTimes(1)
    expect(updater).toHaveBeenCalledWith(true)
    release()
    await p1
    expect(getAppUpdate().applying).toBe(true) // the reload, not us, ends this state
  })

  it('applyUpdate without an updater resolves', async () => {
    markNeedRefresh()
    await expect(applyUpdate()).resolves.toBeUndefined()
  })

  it('a failed updater lets the user tap again', async () => {
    bindUpdater(
      vi.fn(async () => {
        throw new Error('sw gone')
      }),
    )
    markNeedRefresh()
    await applyUpdate()
    expect(getAppUpdate().applying).toBe(false)
    expect(getAppUpdate().needRefresh).toBe(true)
  })
})
