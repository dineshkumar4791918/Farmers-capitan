// The write path of the cropTypes table (backlog item 11, item 15). Rules: a crop type needs a
// name and a harvest unit, the name is unique within the farm (case-insensitive), and a type
// that a crop lot is a season of cannot be deleted.
//
// The built-in list below is seeded as rows the first time a farm says it keeps crops. They are
// starting points, not defaults hidden behind an "unset" state: once seeded they are the
// farmer's own rows, to rename, re-time or delete like any other. Every one carries its Tamil
// name, because a Tamil reader must not meet "Groundnut" on the planting form.

import type { FarmDB } from './db'
import { newId } from './db'
import { omit } from '../lib/omit'
import type { CropScheduleRow, CropShape, CropType } from './types'
import {
  keyOf,
  live,
  markDeleted,
  sameName,
  singleFlight,
  type DeleteResult,
  type Input,
  type SaveOptions,
  type SaveResult,
} from './writePath'

export type CropTypeInput = Input<CropType>
export type CropTypeSaveReason = 'required' | 'duplicate'
export type CropTypeDeleteReason = 'in_use'

/** A live crop type with the same name (ignoring `excludeId`), trimmed and case-insensitive. */
export function findDuplicateCropType(types: CropType[], name: string, excludeId?: string): CropType | undefined {
  return live(types).find((c) => c.id !== excludeId && sameName(c.name, name))
}

/** Drops blank rows and rounds the days, the way db/farm.ts does for a health schedule row. */
export function cleanSchedules(rows: CropScheduleRow[] | undefined): CropScheduleRow[] {
  const out: CropScheduleRow[] = []
  for (const r of rows ?? []) {
    const name = r.name.trim()
    const firstDueDays = Math.round(r.firstDueDays)
    if (!name || !(firstDueDays >= 0)) continue
    const repeat = Math.round(r.repeatDays ?? 0)
    out.push({
      id: r.id,
      kind: r.kind,
      ...(r.kind === 'apply' && r.category ? { category: r.category } : {}),
      name,
      firstDueDays,
      ...(repeat > 0 ? { repeatDays: repeat } : {}),
    })
  }
  return out.sort((a, b) => a.firstDueDays - b.firstDueDays || a.name.localeCompare(b.name))
}

/** Create a crop type, or rewrite one when `replaceId` is given. Names and stages are trimmed here. */
export function saveCropType(
  db: FarmDB,
  input: CropTypeInput,
  opts: SaveOptions = {},
): Promise<SaveResult<CropTypeSaveReason>> {
  const name = input.name.trim()
  const unit = input.unit.trim()
  return singleFlight(keyOf('cropType', opts.replaceId, [input.farmId, name, unit, input.shape]), async () => {
    if (!name || !unit) return { ok: false, reason: 'required' }
    const types = await db.cropTypes.where('farmId').equals(input.farmId).toArray()
    if (findDuplicateCropType(types, name, opts.replaceId)) return { ok: false, reason: 'duplicate' }
    const fields = {
      ...omit(input, 'farmId'),
      name,
      unit,
      nameTa: input.nameTa?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      stages: (input.stages ?? []).map((x) => x.trim()).filter(Boolean),
      schedules: cleanSchedules(input.schedules),
    }
    if (fields.stages.length === 0) fields.stages = undefined as never
    if (opts.replaceId) {
      await db.cropTypes.update(opts.replaceId, fields)
      return { ok: true, id: opts.replaceId }
    }
    const id = newId()
    await db.cropTypes.add({ id, farmId: input.farmId, ...fields })
    return { ok: true, id }
  })
}

/** Whether a live crop lot is a season of this crop type. */
export async function cropTypeInUse(db: FarmDB, id: string): Promise<boolean> {
  const batches = await db.batches.toArray()
  return live(batches).some((b) => b.cropTypeId === id)
}

/** Soft-deletes the crop type; refused while a crop lot is a season of it. */
export function deleteCropType(db: FarmDB, id: string): Promise<DeleteResult<CropTypeDeleteReason>> {
  return singleFlight(keyOf('cropType-delete', id, []), async () => {
    const row = await db.cropTypes.get(id)
    if (!row || row.deletedAt) return { ok: false, reason: 'missing' }
    if (await cropTypeInUse(db, id)) return { ok: false, reason: 'in_use' }
    await markDeleted(db, 'cropTypes', id)
    return { ok: true }
  })
}

// --- the built-in starting points --------------------------------------------

type Builtin = Omit<CropType, 'id' | 'farmId' | 'updatedAt' | 'deletedAt' | 'createdBy'>

const apply = (
  id: string,
  name: string,
  category: CropScheduleRow['category'],
  firstDueDays: number,
  repeatDays?: number,
): CropScheduleRow => ({
  id,
  kind: 'apply',
  category,
  name,
  firstDueDays,
  ...(repeatDays ? { repeatDays } : {}),
})
const harvest = (id: string, name: string, firstDueDays: number, repeatDays?: number): CropScheduleRow => ({
  id,
  kind: 'harvest',
  name,
  firstDueDays,
  ...(repeatDays ? { repeatDays } : {}),
})

/**
 * The twelve crops the plan names, with the durations a Tamil Nadu smallholder would recognise.
 * They are starting points and nothing more: a farmer whose groundnut comes in at ninety-five
 * days edits the row, and one who grows none deletes the crop.
 */
export const BUILTIN_CROP_TYPES: Builtin[] = [
  {
    name: 'Coconut',
    nameTa: 'தென்னை',
    shape: 'standing' as CropShape,
    unit: 'nos',
    // A coconut leaves the farm three ways at three prices, and copra is weighed rather than
    // counted (item 16). Nuts lead because they are the unit the yield is read in.
    grades: [
      { id: 'coconut-nut', name: 'Nuts', nameTa: 'தேங்காய்', unit: 'nos' },
      { id: 'coconut-tender', name: 'Tender nuts', nameTa: 'இளநீர்', unit: 'nos' },
      { id: 'coconut-copra', name: 'Copra', nameTa: 'கொப்பரை', unit: 'kg' },
    ],
    schedules: [harvest('coconut-pick', 'Pick nuts', 45, 45), apply('coconut-manure', 'Manure', 'manure', 90, 180)],
  },
  {
    name: 'Banana',
    nameTa: 'வாழை',
    shape: 'season',
    unit: 'bunch',
    stages: ['Planted', 'Flowering', 'Harvest'],
    schedules: [
      apply('banana-basal', 'Basal manure', 'manure', 0),
      apply('banana-top', 'Top dressing', 'fertilizer', 60, 60),
      harvest('banana-cut', 'Cut bunches', 330),
    ],
  },
  {
    name: 'Paddy',
    nameTa: 'நெல்',
    shape: 'season',
    unit: 'bag',
    stages: ['Sown', 'Transplanted', 'Flowering', 'Harvest'],
    schedules: [
      apply('paddy-basal', 'Basal fertilizer', 'fertilizer', 0),
      apply('paddy-top1', 'Top dressing', 'fertilizer', 25, 25),
      harvest('paddy-harvest', 'Harvest', 115),
    ],
  },
  {
    name: 'Groundnut',
    nameTa: 'நிலக்கடலை',
    shape: 'season',
    unit: 'kg',
    stages: ['Sown', 'Flowering', 'Harvest'],
    schedules: [
      apply('groundnut-basal', 'Basal fertilizer', 'fertilizer', 0),
      apply('groundnut-top', 'Top dressing', 'fertilizer', 25),
      harvest('groundnut-harvest', 'Harvest', 105),
    ],
  },
  {
    name: 'Maize',
    nameTa: 'மக்காச்சோளம்',
    shape: 'season',
    unit: 'kg',
    schedules: [apply('maize-top', 'Top dressing', 'fertilizer', 30), harvest('maize-harvest', 'Harvest', 100)],
  },
  {
    name: 'Sugarcane',
    nameTa: 'கரும்பு',
    shape: 'season',
    unit: 'tonne',
    schedules: [apply('cane-top', 'Top dressing', 'fertilizer', 45, 60), harvest('cane-harvest', 'Harvest', 330)],
  },
  {
    name: 'Brinjal',
    nameTa: 'கத்தரிக்காய்',
    shape: 'season',
    unit: 'kg',
    schedules: [apply('brinjal-top', 'Top dressing', 'fertilizer', 30, 30), harvest('brinjal-pick', 'Pick', 70, 7)],
  },
  {
    name: 'Tomato',
    nameTa: 'தக்காளி',
    shape: 'season',
    unit: 'kg',
    schedules: [apply('tomato-spray', 'Spray', 'pesticide', 30, 15), harvest('tomato-pick', 'Pick', 70, 7)],
  },
  {
    name: 'Mango',
    nameTa: 'மா',
    shape: 'standing',
    unit: 'kg',
    schedules: [apply('mango-manure', 'Manure', 'manure', 120, 365), harvest('mango-harvest', 'Harvest', 365, 365)],
  },
  {
    name: 'CO-4 grass',
    nameTa: 'CO-4 புல்',
    shape: 'fodder',
    unit: 'kg',
    schedules: [harvest('co4-cut', 'Cut', 75, 45)],
  },
  { name: 'Sorghum', nameTa: 'சோளம்', shape: 'fodder', unit: 'kg', schedules: [harvest('sorghum-cut', 'Cut', 65, 45)] },
  { name: 'Azolla', nameTa: 'அசோலா', shape: 'fodder', unit: 'kg', schedules: [harvest('azolla-cut', 'Scoop', 15, 7)] },
]

/**
 * Puts the built-ins on the farm the first time it says it keeps crops, and never again: a
 * farmer who deleted Sugarcane does not get it back the next time they open Settings. Returns
 * how many rows it added.
 */
export async function seedCropTypes(db: FarmDB, farmId: string): Promise<number> {
  const existing = await db.cropTypes.where('farmId').equals(farmId).toArray()
  if (existing.length > 0) return 0
  const rows: CropType[] = BUILTIN_CROP_TYPES.map((c) => ({ id: newId(), farmId, ...c }))
  await db.cropTypes.bulkAdd(rows)
  return rows.length
}
