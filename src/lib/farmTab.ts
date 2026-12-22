/**
 * Which half of the farm the Farm tab opens on a farm that keeps both: the one the farmer last
 * switched to. A choice of this phone, not of the farm, so it lives in localStorage.
 */
export type FarmHalf = 'animals' | 'crops'

/**
 * The screens each farm entry of the navigation stands for: one entry over a list and everything
 * under it, or over both lists on a farm that keeps both.
 */
export const FARM_PATHS = {
  animals: /^\/(animals|batches)(\/|$)/,
  crops: /^\/(crops|palms)(\/|$)/,
  farm: /^\/(animals|batches|crops|palms)(\/|$)/,
}

const KEY = 'fc.farmTab'

const listeners = new Set<() => void>()

/** For useSyncExternalStore: the tab bar is drawn before the screen it points at has arrived. */
export function subscribeFarmTab(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function rememberFarmTab(which: FarmHalf): void {
  try {
    localStorage.setItem(KEY, which)
  } catch {
    /* a phone that refuses storage opens Animals */
  }
  listeners.forEach((l) => l())
}

export function farmTabPath(): '/animals' | '/crops' {
  try {
    return localStorage.getItem(KEY) === 'crops' ? '/crops' : '/animals'
  } catch {
    return '/animals'
  }
}
