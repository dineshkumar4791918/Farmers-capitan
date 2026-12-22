/**
 * Which half of the farm the Farm tab opens on a farm that keeps both: the one the farmer last
 * switched to. A choice of this phone, not of the farm, so it lives in localStorage.
 */
export type FarmHalf = 'animals' | 'crops'

const KEY = 'fc.farmTab'

export function rememberFarmTab(which: FarmHalf): void {
  try {
    localStorage.setItem(KEY, which)
  } catch {
    /* a phone that refuses storage opens Animals */
  }
}

export function farmTabPath(): '/animals' | '/crops' {
  try {
    return localStorage.getItem(KEY) === 'crops' ? '/crops' : '/animals'
  } catch {
    return '/animals'
  }
}
