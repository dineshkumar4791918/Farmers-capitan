// The welcome screen's contract (backlog item 13): the first screen asks for nothing, offers
// exactly two ways in, and the second step can be left again without writing anything.
//
// The browser suite walks the same flow end to end; this holds the shape of the screen itself, so
// a field or a sign-in link added to the welcome fails here in a second rather than in Playwright.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Welcome from './Welcome'
import { db } from '../db/db'
import i18n from '../i18n'

const show = () =>
  render(
    <MemoryRouter>
      <Welcome />
    </MemoryRouter>,
  )

beforeEach(async () => {
  localStorage.clear()
  await db.farms.clear()
})
afterEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('en')
})

describe('the welcome', () => {
  it('asks for nothing: no fields, and exactly two ways in', () => {
    const { container } = show()
    expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Start my farm', 'Try with a demo farm'])
    expect(screen.getByRole('heading')).toHaveTextContent('Farmers Captain')
  })

  it('says one line about what the farmer gets, and nothing about the cloud', () => {
    const { container } = show()
    const line = container.querySelector('.welcome-line')
    expect(line).toBeInTheDocument()
    expect(line).toHaveTextContent(/goat/)
    expect(container.querySelector('.welcome')).not.toHaveTextContent(/cloud|sign in|account|sync/i)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('is already in Tamil when Tamil was chosen before it appeared', async () => {
    await i18n.changeLanguage('ta')
    show()
    expect(screen.getByRole('button', { name: 'என் பண்ணையைத் தொடங்கு' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'மாதிரி பண்ணையுடன் முயற்சி' })).toBeInTheDocument()
  })

  it('start my farm opens the second step, and Back returns with nothing written', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Start my farm' }))

    // Step two holds the two things the app cannot guess, plus the way back to the language.
    const form = screen.getByRole('heading', { name: 'Set up your farm' }).closest('.page')!
    expect(within(form as HTMLElement).getByLabelText('Farm name')).toBeInTheDocument()
    expect(within(form as HTMLElement).getByLabelText('Currency')).toBeInTheDocument()
    expect(within(form as HTMLElement).getByLabelText('Language')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Farm name'), 'Hill farm')
    await user.click(screen.getByRole('button', { name: 'Back' }))

    // Back on the welcome, and the abandoned name never reached the database.
    expect(screen.getByRole('button', { name: 'Try with a demo farm' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set up your farm' })).not.toBeInTheDocument()
    expect(await db.farms.count()).toBe(0)

    // Forward again: the form is empty, so Start cannot be pressed by mistake.
    await user.click(screen.getByRole('button', { name: 'Start my farm' }))
    expect(screen.getByLabelText('Farm name')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
  })
})
