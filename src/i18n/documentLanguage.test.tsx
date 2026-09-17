// The <html lang> attribute follows the language the app is actually showing. Without it a
// Tamil page is announced by an English voice, and index.html ships lang="en" for everyone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LANG_KEY, markDocumentLanguage, setLanguage } from '.'

describe('document language', () => {
  beforeEach(() => {
    document.documentElement.lang = 'en'
    localStorage.clear()
  })
  afterEach(async () => {
    localStorage.clear()
    vi.resetModules()
    const { setLanguage: reset } = await import('.')
    reset('en')
  })

  it('setLanguage moves the attribute with the interface', () => {
    setLanguage('ta')
    expect(document.documentElement.lang).toBe('ta')
    setLanguage('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('markDocumentLanguage is a no-op without a document, so node tests can import i18n', () => {
    const doc = globalThis.document
    // @ts-expect-error deleting the global is the point of the test
    delete globalThis.document
    expect(() => markDocumentLanguage('ta')).not.toThrow()
    globalThis.document = doc
  })

  it('a returning Tamil phone gets lang="ta" at import, without touching the language', async () => {
    localStorage.setItem(LANG_KEY, 'ta')
    document.documentElement.lang = 'en'
    vi.resetModules()
    await import('.')
    expect(document.documentElement.lang).toBe('ta')
  })
})
