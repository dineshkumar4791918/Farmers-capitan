import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  captureInstallPrompt,
  getInstallPrompt,
  installHint,
  isIOS,
  isInstalled,
  promptInstall,
  resetInstallPrompt,
  subscribeInstallPrompt,
  type BeforeInstallPromptEvent,
} from './install'

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.6422.80 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  ipadDesktop:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.6422.113 Mobile Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
}

describe('isIOS', () => {
  it('recognises iPhone and iPad user agents, Safari or Chrome', () => {
    expect(isIOS(UA.iphoneSafari)).toBe(true)
    expect(isIOS(UA.iphoneChrome)).toBe(true)
    expect(isIOS(UA.ipad)).toBe(true)
  })
  it('recognises iPadOS in desktop mode only by its touch points', () => {
    expect(isIOS(UA.ipadDesktop)).toBe(false)
    expect(isIOS(UA.ipadDesktop, 5)).toBe(true)
  })
  it('is false for Android and desktop', () => {
    expect(isIOS(UA.androidChrome)).toBe(false)
    expect(isIOS(UA.windows)).toBe(false)
  })
})

describe('installHint', () => {
  it('shows on iPhone Safari in the browser (navigator.standalone false, display-mode not standalone)', () => {
    expect(installHint({ userAgent: UA.iphoneSafari, standalone: false, displayModeStandalone: false })).toBe('ios')
  })
  it('shows when navigator.standalone is missing but the display mode says browser', () => {
    expect(installHint({ userAgent: UA.iphoneSafari, displayModeStandalone: false })).toBe('ios')
  })
  it('is silent once installed to the home screen, by either signal', () => {
    expect(installHint({ userAgent: UA.iphoneSafari, standalone: true, displayModeStandalone: false })).toBeNull()
    expect(installHint({ userAgent: UA.iphoneSafari, standalone: false, displayModeStandalone: true })).toBeNull()
    expect(isInstalled({ userAgent: UA.androidChrome, displayModeStandalone: true })).toBe(true)
  })
  it('is silent on Android and desktop (they get beforeinstallprompt instead)', () => {
    expect(installHint({ userAgent: UA.androidChrome, displayModeStandalone: false })).toBeNull()
    expect(installHint({ userAgent: UA.windows, displayModeStandalone: false })).toBeNull()
  })
})

describe('beforeinstallprompt capture', () => {
  beforeEach(() => resetInstallPrompt())

  function fakeWindow() {
    const handlers: Record<string, ((e: Event) => void)[]> = {}
    return {
      addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        ;(handlers[type] ??= []).push(fn as (e: Event) => void)
      },
      fire: (type: string, e: Event) => handlers[type]?.forEach((h) => h(e)),
    }
  }
  function fakeEvent(outcome: 'accepted' | 'dismissed'): BeforeInstallPromptEvent & { prevented: boolean } {
    const ev = {
      prevented: false,
      preventDefault() {
        ev.prevented = true
      },
      prompt: vi.fn(async () => {}),
      userChoice: Promise.resolve({ outcome }),
    }
    return ev as unknown as BeforeInstallPromptEvent & { prevented: boolean }
  }

  it('keeps the event, stops the browser mini-bar, and notifies subscribers', () => {
    const w = fakeWindow()
    captureInstallPrompt(w)
    const seen: (BeforeInstallPromptEvent | null)[] = []
    subscribeInstallPrompt(() => seen.push(getInstallPrompt()))
    const e = fakeEvent('accepted')
    w.fire('beforeinstallprompt', e)
    expect(e.prevented).toBe(true)
    expect(getInstallPrompt()).toBe(e)
    expect(seen).toEqual([e])
  })

  it('promptInstall shows the dialog once and reports the choice', async () => {
    const w = fakeWindow()
    captureInstallPrompt(w)
    const e = fakeEvent('accepted')
    w.fire('beforeinstallprompt', e)
    await expect(promptInstall()).resolves.toBe(true)
    expect(e.prompt).toHaveBeenCalledTimes(1)
    expect(getInstallPrompt()).toBeNull()
    await expect(promptInstall()).resolves.toBe(false)
  })

  it('a dismissed dialog reports false; appinstalled clears the stored event', async () => {
    const w = fakeWindow()
    captureInstallPrompt(w)
    w.fire('beforeinstallprompt', fakeEvent('dismissed'))
    await expect(promptInstall()).resolves.toBe(false)
    w.fire('beforeinstallprompt', fakeEvent('accepted'))
    expect(getInstallPrompt()).not.toBeNull()
    w.fire('appinstalled', new Event('appinstalled'))
    expect(getInstallPrompt()).toBeNull()
  })
})
