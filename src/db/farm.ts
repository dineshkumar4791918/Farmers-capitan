// The write path of the farms table (backlog item 11): creating the farm on the Setup screen
// and every settings change since, including the fields that live on the farm row (growth
// curves, health schedules, market rates).
//
// Which farm settings each role may change (backlog item 7): the owner edits everything. A
// worker only picks the language of the app; the farm name, currency, species weights, market
// rates, growth curves and health schedules belong to the owner. The pages hide the other
// fields, and farmChangesFor makes sure a worker's Save never writes them either.

import type { FarmDB } from './db'
import { newId } from './db'
import {
  DEFAULT_SPECIES_WEIGHTS,
  type Farm,
  type GrowthCurve,
  type HealthScheduleRow,
  type Keeps,
  type Language,
  type Role,
} from './types'
import { normalizePoints } from '../calc/growthCurve'
import { schedulesFor } from '../calc/healthSchedule'
import { keyOf, singleFlight, type SaveResult } from './writePath'

export type FarmSettingsChanges = Partial<
  Pick<
    Farm,
    | 'name'
    | 'currency'
    | 'language'
    | 'speciesWeights'
    | 'marketRates'
    | 'growthCurves'
    | 'healthSchedules'
    | 'keeps'
    | 'note'
    | 'makesProducts'
  >
>

/** The settings a worker may change. */
export const WORKER_FARM_FIELDS: readonly (keyof FarmSettingsChanges)[] = ['language']

/** `changes` as the role may apply them: unchanged for the owner, only the language for a worker. */
export function farmChangesFor(role: Role, changes: FarmSettingsChanges): FarmSettingsChanges {
  if (role === 'owner') return changes
  const out: FarmSettingsChanges = {}
  for (const k of WORKER_FARM_FIELDS) if (k in changes) Object.assign(out, { [k]: changes[k] })
  return out
}

export type FarmCreateReason = 'required'
/** 'forbidden': nothing in the change set is the role's to write, so nothing was written. */
export type FarmSettingsReason = 'required' | 'forbidden'

/** Creates the farm (Setup screen) with the default species weights. The name is trimmed. */
export function createFarm(
  db: FarmDB,
  input: { name: string; currency: string; language: Language; keeps?: Keeps; makesProducts?: boolean },
): Promise<SaveResult<FarmCreateReason>> {
  const name = input.name.trim()
  const key = keyOf('farm', undefined, [name, input.currency, input.language, input.keeps, input.makesProducts])
  return singleFlight(key, async () => {
    if (!name) return { ok: false, reason: 'required' }
    const id = newId()
    await db.farms.add({
      id,
      name,
      currency: input.currency,
      language: input.language,
      speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS },
      createdAt: new Date().toISOString(),
      // Absent means animals (item 15), so a farm of goats stores nothing new.
      ...(input.keeps && input.keeps !== 'animals' ? { keeps: input.keeps } : {}),
      ...(input.makesProducts ? { makesProducts: true } : {}),
    })
    return { ok: true, id }
  })
}

/** Writes the settings the role may change (farmChangesFor); refused when that leaves nothing. */
export function saveFarmSettings(
  db: FarmDB,
  role: Role,
  farmId: string,
  changes: FarmSettingsChanges,
): Promise<SaveResult<FarmSettingsReason>> {
  const allowed = farmChangesFor(role, changes)
  // Keyed on the content, so only an identical save in flight is shared (a second tap), never a different one.
  return singleFlight(
    keyOf('farm-settings', farmId, [role, JSON.stringify(allowed, (_k, v) => (v === undefined ? null : v))]),
    async () => {
      if (Object.keys(allowed).length === 0) return { ok: false, reason: 'forbidden' }
      await db.farms.update(farmId, allowed)
      return { ok: true, id: farmId }
    },
  )
}

type FarmRef = Pick<Farm, 'id'>

// --- health schedules (item 8) -------------------------------------------------

/** Adds or replaces one schedule row. Name and a first due day of 0 or more are required; a repeat of 0 is stored as "once". */
export function saveHealthScheduleRow(
  db: FarmDB,
  role: Role,
  farm: FarmRef & Pick<Farm, 'healthSchedules'>,
  row: HealthScheduleRow,
): Promise<SaveResult<FarmSettingsReason>> {
  const name = row.name.trim()
  const firstDueDays = Math.round(row.firstDueDays)
  if (!name || !(firstDueDays >= 0)) return Promise.resolve({ ok: false, reason: 'required' })
  const rep = Math.round(row.repeatDays ?? 0)
  const next: HealthScheduleRow = {
    id: row.id,
    species: row.species,
    type: row.type,
    name,
    firstDueDays,
    basis: row.basis,
    ...(rep > 0 ? { repeatDays: rep } : {}),
  }
  const others = schedulesFor(farm).filter((r) => r.id !== row.id)
  return saveFarmSettings(db, role, farm.id, { healthSchedules: [...others, next] })
}

/** Removes one schedule row (a removed default stays removed, since the list is now stored). */
export function deleteHealthScheduleRow(
  db: FarmDB,
  role: Role,
  farm: FarmRef & Pick<Farm, 'healthSchedules'>,
  id: string,
): Promise<SaveResult<FarmSettingsReason>> {
  return saveFarmSettings(db, role, farm.id, { healthSchedules: schedulesFor(farm).filter((r) => r.id !== id) })
}

/** Back to the built-in defaults: the field is removed so calc/healthSchedule.ts applies them again. */
export function resetHealthSchedules(db: FarmDB, role: Role, farmId: string): Promise<SaveResult<FarmSettingsReason>> {
  return saveFarmSettings(db, role, farmId, { healthSchedules: undefined })
}

// --- growth curves (item 1) ---------------------------------------------------

/** Adds or replaces a curve (a built-in id overrides that built-in). At least one valid point is required. */
export function saveGrowthCurve(
  db: FarmDB,
  role: Role,
  farm: FarmRef & Pick<Farm, 'growthCurves'>,
  curve: GrowthCurve,
): Promise<SaveResult<FarmSettingsReason>> {
  const points = normalizePoints(curve.points)
  if (points.length === 0) return Promise.resolve({ ok: false, reason: 'required' })
  const others = (farm.growthCurves ?? []).filter((c) => c.id !== curve.id)
  return saveFarmSettings(db, role, farm.id, { growthCurves: [...others, { id: curve.id, name: curve.name, points }] })
}

/** Removes a custom curve, or the override of a built-in one. */
export function deleteGrowthCurve(
  db: FarmDB,
  role: Role,
  farm: FarmRef & Pick<Farm, 'growthCurves'>,
  id: string,
): Promise<SaveResult<FarmSettingsReason>> {
  return saveFarmSettings(db, role, farm.id, { growthCurves: (farm.growthCurves ?? []).filter((c) => c.id !== id) })
}

// --- market rates (item 3) ----------------------------------------------------

/** Sets the buyer's rate per kg live weight for a species, stamped with the day it was entered. */
export function saveMarketRate(
  db: FarmDB,
  role: Role,
  farm: FarmRef & Pick<Farm, 'marketRates'>,
  species: string,
  perKgLive: number,
  enteredOn: string,
): Promise<SaveResult<FarmSettingsReason>> {
  if (!(perKgLive > 0) || !enteredOn) return Promise.resolve({ ok: false, reason: 'required' })
  return saveFarmSettings(db, role, farm.id, {
    marketRates: { ...(farm.marketRates ?? {}), [species]: { perKgLive, enteredOn } },
  })
}
