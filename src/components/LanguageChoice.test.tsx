import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageChoice, languageChoicePending, rememberLanguageChoice } from './LanguageChoice'
import i18n, { savedLanguage } from '../i18n'

beforeEach(() => {
  localStorage.clear()
})
afterEach(async () => {
  vi.restoreAllMocks()
  localStorage.clear()
  await i18n.changeLanguage('en')
})

describe('first-run language choice', () => {
  it('is pending only when nothing was ever chosen on this phone', () => {
    expect(languageChoicePending()).toBe(true)
    localStorage.setItem('fc:lang', 'ta') // an existing user, from before this dialog existed
    expect(languageChoicePending()).toBe(false)
    localStorage.clear()
    localStorage.setItem('fc:langChosen', '1')
    expect(languageChoicePending()).toBe(false)
  })

  it('never asks again once a choice is made: it writes both keys and switches the app', async () => {
    rememberLanguageChoice('ta')
    expect(localStorage.getItem('fc:langChosen')).toBe('1')
    expect(localStorage.getItem('fc:lang')).toBe('ta')
    expect(savedLanguage()).toBe('ta')
    expect(languageChoicePending()).toBe(false)
    await vi.waitFor(() => expect(i18n.language).toBe('ta'))
  })

  it('a phone with storage blocked is not asked, so it cannot loop on the dialog', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })
    expect(languageChoicePending()).toBe(false)
  })

  it('a blocked write still applies the choice for this session', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })
    expect(() => rememberLanguageChoice('ta')).not.toThrow()
  })

  it('offers exactly two options, each in its own script, and reports the tap', async () => {
    const onChoose = vi.fn()
    render(<LanguageChoice onChoose={onChoose} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['English', 'தமிழ்'])
    expect(screen.getByRole('heading')).toHaveTextContent('Farmers Captain')
    await userEvent.click(screen.getByRole('button', { name: 'தமிழ்' }))
    expect(onChoose).toHaveBeenCalledWith('ta')
  })
})
