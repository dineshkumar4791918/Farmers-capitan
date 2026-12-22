// Enter saves (backlog item 21): on a wide screen Enter in a field presses the Save button of the
// form the field is in, the one marked `data-enter`. The form is a sheet, a full-screen form, or a
// card that asks for it with `data-enter-scope` (the feed form on the Log page).
import { useEffect } from 'react'

/** Inputs that are buttons under another name: Enter already presses them. */
const BUTTON_INPUTS = new Set(['button', 'submit', 'reset', 'image', 'file'])

export function useEnterSaves(scope: '.sheet' | '.form-page, [data-enter-scope]', on: boolean): void {
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      // Composing: the Enter that accepts a Tamil word is not the Enter that saves. Repeat: a key
      // held down saves once. Prevented: another listener has already pressed Save.
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat) return
      const field = e.target
      if (!(field instanceof HTMLInputElement) || BUTTON_INPUTS.has(field.type)) return
      const save = field.closest(scope)?.querySelector<HTMLButtonElement>('[data-enter]:not(:disabled)')
      if (!save) return
      e.preventDefault()
      save.click()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [scope, on])
}
