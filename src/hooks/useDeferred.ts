import { useEffect, useState } from 'react'

/**
 * False on the first paint, true once the phone has nothing better to do.
 *
 * Home's fourth answer ("anything to decide") is the one part of the morning screen that needs
 * the farm's whole history: what a goat's feed has cost against what it has gained is every
 * feed log that goat ever had. Reading that before the first paint is what used to make a cold
 * open wait on three years of logs to draw a feed button.
 *
 * So the card waits instead. The first three answers — feed, what is wrong or due, whether the
 * feed will last — draw from the window straight away, and the reading starts when the phone is
 * idle. On a small farm nobody sees the difference; on a large one the difference is the whole
 * point.
 *
 * requestIdleCallback where there is one (Chrome, and so every Android phone this ships to),
 * a timeout everywhere else (Safari has never shipped it).
 */
export function useDeferred(timeoutMs = 300): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (ready) return
    const idle = (globalThis as { requestIdleCallback?: typeof requestIdleCallback }).requestIdleCallback
    if (idle) {
      const handle = idle(() => setReady(true), { timeout: 2000 })
      return () => (globalThis as { cancelIdleCallback?: typeof cancelIdleCallback }).cancelIdleCallback?.(handle)
    }
    const t = setTimeout(() => setReady(true), timeoutMs)
    return () => clearTimeout(t)
  }, [ready, timeoutMs])
  return ready
}
