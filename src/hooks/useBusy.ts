import { useCallback, useRef, useState } from 'react'

export type BusyRun = <T>(fn: () => Promise<T>) => Promise<T | undefined>

/**
 * The double-tap guard behind useBusy(), without React: `run(fn)` runs fn unless a previous
 * run is still in progress, in which case it resolves to undefined without calling fn.
 */
export function busyGate(onChange?: (busy: boolean) => void): { isBusy: () => boolean; run: BusyRun } {
  let busy = false
  return {
    isBusy: () => busy,
    run: async (fn) => {
      if (busy) return undefined
      busy = true
      onChange?.(true)
      try {
        return await fn()
      } finally {
        busy = false
        onChange?.(false)
      }
    },
  }
}

/**
 * Double-tap guard for Save buttons: `busy` is true while the wrapped write runs (disable the
 * button with it) and `run` ignores a second tap that arrives before the first write finishes.
 */
export function useBusy(): [boolean, BusyRun] {
  const [busy, setBusy] = useState(false)
  const gate = useRef<ReturnType<typeof busyGate> | null>(null)
  if (!gate.current) gate.current = busyGate(setBusy)
  const run = useCallback<BusyRun>((fn) => gate.current!.run(fn), [])
  return [busy, run]
}
