import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { farmTabPath } from '../lib/farmTab'
import { FarmSwitch, TabBar, tabsFor } from './ui'

function Where() {
  return <output>{useLocation().pathname}</output>
}

beforeEach(() => localStorage.clear())

describe('tabsFor', () => {
  it('gives a farm that keeps both Farm, and Feed back', () => {
    expect(tabsFor('both').map((x) => x.key)).toEqual(['home', 'farm', 'log', 'feed', 'more'])
  })

  it('leaves a farm of one kind as it was', () => {
    expect(tabsFor('animals').map((x) => x.key)).toEqual(['home', 'animals', 'log', 'feed', 'more'])
    expect(tabsFor('crops').map((x) => x.key)).toEqual(['home', 'crops', 'log', 'inputs', 'more'])
    expect(tabsFor(undefined).map((x) => x.key)).toEqual(['home', 'animals', 'log', 'feed', 'more'])
  })

  it('gives a farm that makes products Products where Feed was', () => {
    expect(tabsFor('animals', true).map((x) => x.key)).toEqual(['home', 'animals', 'log', 'products', 'more'])
    expect(tabsFor('crops', true).map((x) => x.key)).toEqual(['home', 'crops', 'log', 'products', 'more'])
    expect(tabsFor('both', true).map((x) => x.key)).toEqual(['home', 'farm', 'log', 'products', 'more'])
    expect(tabsFor(undefined, true).map((x) => x.key)).toEqual(['home', 'animals', 'log', 'products', 'more'])
  })

  it('leaves a farm that makes nothing as it was', () => {
    expect(tabsFor('both', false).map((x) => x.key)).toEqual(['home', 'farm', 'log', 'feed', 'more'])
    expect(tabsFor('animals', false).map((x) => x.key)).toEqual(['home', 'animals', 'log', 'feed', 'more'])
    expect(tabsFor('crops', false).map((x) => x.key)).toEqual(['home', 'crops', 'log', 'inputs', 'more'])
  })
})

describe('the Farm tab in the bar', () => {
  const farmLink = (path: string) => {
    const { unmount } = render(
      <MemoryRouter initialEntries={[path]}>
        <TabBar keeps="both" />
      </MemoryRouter>,
    )
    const on = screen.getByRole('link', { name: 'Farm' }).classList.contains('on')
    unmount()
    return on
  }

  it('reads as active on every screen of the farm, and on no other', () => {
    for (const path of ['/animals', '/animals/a1', '/batches/b1', '/crops', '/crops/c1', '/palms/p1'])
      expect(farmLink(path), path).toBe(true)
    for (const path of ['/', '/log', '/feed', '/more']) expect(farmLink(path), path).toBe(false)
  })

  it('says it is the current page to a screen reader too', () => {
    const current = (path: string) => {
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <TabBar keeps="both" />
        </MemoryRouter>,
      )
      const value = screen.getByRole('link', { name: 'Farm' }).getAttribute('aria-current')
      unmount()
      return value
    }
    for (const path of ['/animals', '/batches/b1', '/crops/c1', '/palms/p1']) expect(current(path), path).toBe('page')
    expect(current('/feed')).toBeNull()
  })
})

describe('FarmSwitch', () => {
  it('goes to the other screen, and the Farm tab follows', () => {
    render(
      <MemoryRouter initialEntries={['/animals']}>
        <FarmSwitch on="animals" />
        <TabBar keeps="both" />
        <Where />
      </MemoryRouter>,
    )
    expect(screen.getByRole('tab', { name: 'Animals' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('link', { name: 'Farm' })).toHaveAttribute('href', '/animals')

    fireEvent.click(screen.getByRole('tab', { name: 'Crops' }))

    expect(screen.getByRole('status')).toHaveTextContent('/crops')
    expect(screen.getByRole('link', { name: 'Farm' })).toHaveAttribute('href', '/crops')
  })
})

describe('arriving on a half of the farm by any link', () => {
  it('is remembered, and the Farm tab points there at once', () => {
    render(
      <MemoryRouter initialEntries={['/crops']}>
        <TabBar keeps="both" />
        <FarmSwitch on="crops" />
      </MemoryRouter>,
    )
    expect(farmTabPath()).toBe('/crops')
    expect(screen.getByRole('link', { name: 'Farm' })).toHaveAttribute('href', '/crops')
  })
})
