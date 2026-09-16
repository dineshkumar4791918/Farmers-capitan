import type { KeyboardEvent } from 'react'

/**
 * Keyboard half of a `role="button"` element: Enter and Space run `handler`, as they do on a real
 * button. Pair with `tabIndex={0}` and the same handler on `onClick`.
 */
export function onActivate(handler: () => void): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    handler()
  }
}
