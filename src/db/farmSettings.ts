// Which farm settings each role may change from the Settings page (backlog item 7).
//
// The owner edits everything. A worker only picks the language of the app; the farm name,
// currency, species weights and market rates belong to the owner. The page hides the other
// fields, and this filter makes sure a worker's Save never writes them either.

import type { Farm, Role } from './types'

export type FarmSettingsChanges = Partial<Pick<Farm, 'name' | 'currency' | 'language' | 'speciesWeights' | 'marketRates'>>

/** The settings a worker may change. */
export const WORKER_FARM_FIELDS: readonly (keyof FarmSettingsChanges)[] = ['language']

/** `changes` as the role may apply them: unchanged for the owner, only the language for a worker. */
export function farmChangesFor(role: Role, changes: FarmSettingsChanges): FarmSettingsChanges {
  if (role === 'owner') return changes
  const out: FarmSettingsChanges = {}
  for (const k of WORKER_FARM_FIELDS) if (k in changes) Object.assign(out, { [k]: changes[k] })
  return out
}
