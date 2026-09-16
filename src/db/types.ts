// All money values are integers in the smallest currency unit (paise).
// All dates are ISO 'YYYY-MM-DD' strings.
//
// Every synced table carries three optional sync fields at the end of its type
// (updatedAt, deletedAt, createdBy). On a worker's phone the money fields
// (purchase prices, sale prices, costs, market rates) are never present: the
// server strips them and the Dexie hooks drop them from local writes.

export type AnimalSpecies = 'goat' | 'sheep' | 'cow' | 'buffalo' | 'other'
export type BatchSpecies = 'chicken' | 'duck' | 'quail' | 'other'
export type Species = AnimalSpecies | BatchSpecies
export type TargetType = 'animal' | 'batch' | 'pen'
export type Session = 'morning' | 'noon' | 'evening'
export type Language = 'en' | 'ta'

export interface Farm {
  id: string
  name: string
  currency: string
  language: Language
  speciesWeights: Record<string, number>
  createdAt: string
  /** Custom or edited growth curves (see calc/growthCurve.ts); built-ins are overridden by id. */
  growthCurves?: GrowthCurve[]
  /** Market rate per kg live weight by species (paise), with the date it was entered. Not indexed. */
  marketRates?: Record<string, { perKgLive: number; enteredOn: string }>
  /** True for the sample farm seeded by "Try with a demo farm"; Home shows a banner with a delete button. */
  demo?: boolean
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
  /** Per-species health schedules (see calc/healthSchedule.ts); undefined = the built-in defaults, [] = none. Not indexed. */
  healthSchedules?: HealthScheduleRow[]
}

export interface Pen {
  id: string
  farmId: string
  name: string
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export type AnimalStatus = 'active' | 'sold' | 'dead' | 'transferred'
export type ExitType = 'live' | 'meat' | 'dead' | 'transferred'

export interface Animal {
  id: string
  farmId: string
  tagNo: string
  species: AnimalSpecies
  breed?: string
  sex: 'male' | 'female'
  dob?: string
  entryDate: string
  entryType: 'purchased' | 'born' | 'transferred'
  purchasePrice: number
  source?: string
  motherId?: string
  penId?: string
  photo?: Blob
  notes?: string
  status: AnimalStatus
  exitDate?: string
  exitType?: ExitType
  exitWeightKg?: number
  exitWeightBasis?: 'live' | 'carcass'
  exitRatePerKg?: number
  exitPrice?: number
  exitNotes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
  /**
   * Optional sale target (kg live weight, backlog item 12). The animal page shows progress
   * towards it and the date it is reached at the current daily gain. Not money: workers see it.
   */
  targetWeightKg?: number
}

export interface Batch {
  id: string
  farmId: string
  name: string
  species: BatchSpecies
  entryDate: string
  initialCount: number
  purchasePrice: number
  penId?: string
  status: 'active' | 'closed'
  closedDate?: string
  notes?: string
  /** Age of the birds on the entry date (day-old chicks arrive at 0 or 1). Default 0. */
  ageAtArrivalDays?: number
  /** Reference growth curve id; 'none' switches the comparison off. Chicken batches default to Cobb 500. */
  growthCurveId?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export interface BatchCountEvent {
  id: string
  farmId: string
  batchId: string
  date: string
  type: 'died' | 'sold' | 'added'
  count: number
  totalWeightKg?: number
  price?: number
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

/** 'bucket' and 'mug' are the trough units of a ration (see below); plain items use kg, bundle or litre. */
export type FeedUnit = 'kg' | 'bundle' | 'litre' | 'bucket' | 'mug'

/** One dry ingredient of a ration: an existing kg feed item and the dry kg of it in one prepared batch. */
export interface RationIngredient {
  feedItemId: string
  dryKg: number
}

export interface FeedItem {
  id: string
  farmId: string
  name: string
  unit: FeedUnit
  /**
   * 'ration' marks a prepared feed (soaked or sprouted grain, see calc/ration.ts): a recipe of
   * dry ingredients per batch, the wet kg one batch yields, and a trough unit. Feed logs stay in
   * trough units; cost, stock and FCR use the dry-equivalent kg. Absent for a plain feed item.
   */
  kind?: 'ration'
  /** Ration only: dry kg of each ingredient in one prepared batch. Not indexed. */
  recipe?: RationIngredient[]
  /** Ration only: wet kg one prepared batch yields. */
  yieldWetKg?: number
  /** Ration only: wet kg of one trough unit when the unit is 'bucket' or 'mug' (1 when the unit is 'kg'). */
  unitWetKg?: number
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export interface FeedPurchase {
  id: string
  farmId: string
  feedItemId: string
  date: string
  qty: number
  totalCost: number
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export interface FeedLog {
  id: string
  farmId: string
  date: string
  session: Session
  feedItemId: string
  qty: number
  /** qty × cost per unit at logging time (paise). Missing when logged on a worker's phone, which has no purchase history; the owner's summary then prices it from the purchases on or before the log date (see calc/feed.ts). */
  costAtLog?: number
  targetType: TargetType
  targetId: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export interface WeightLog {
  id: string
  farmId: string
  date: string
  targetType: 'animal' | 'batch'
  targetId: string
  weightKg: number
  method: 'scale' | 'estimate'
  sampleSize?: number
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export type OutputType = 'milk' | 'eggs' | 'manure' | 'other'
export type OutputUnit = 'litre' | 'count' | 'kg'
export type Disposition = 'sold' | 'home' | 'fed_back'

export interface OutputLog {
  id: string
  farmId: string
  date: string
  session?: 'morning' | 'evening'
  targetType: 'animal' | 'batch'
  targetId: string
  type: OutputType
  qty: number
  unit: OutputUnit
  pricePerUnit?: number
  disposition: Disposition
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export interface HealthLog {
  id: string
  farmId: string
  date: string
  targetType: TargetType
  targetId: string
  type: 'vaccine' | 'deworm' | 'treatment' | 'checkup'
  name: string
  cost: number
  nextDueDate?: string
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export type ExpenseCategory = 'labour' | 'electricity' | 'rent' | 'water' | 'other'

export interface Expense {
  id: string
  farmId: string
  targetType: 'farm' | TargetType
  targetId?: string
  category: ExpenseCategory
  amount: number
  periodStart: string
  periodEnd: string
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export type BreedingStatus = 'expecting' | 'delivered' | 'failed'

export interface Breeding {
  id: string
  farmId: string
  motherId: string
  sireId?: string
  sireNote?: string
  matingDate?: string
  expectedDate?: string
  status: BreedingStatus
  birthDate?: string
  bornAlive?: number
  stillborn?: number
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

/** A pen move. `fromPenId` is the pen before the move, so pen history can be reconstructed. */
export interface PenMove {
  id: string
  farmId: string
  targetType: 'animal' | 'batch'
  targetId: string
  date: string
  fromPenId?: string
  penId?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

/** Typical gestation length in days, used to suggest an expected birth date. */
export const GESTATION_DAYS: Record<string, number> = { goat: 150, sheep: 147, cow: 283, buffalo: 310, other: 150 }

export const HEALTH_TYPES = ['vaccine', 'deworm', 'treatment', 'checkup'] as const

export const DEFAULT_SPECIES_WEIGHTS: Record<string, number> = {
  cow: 5,
  buffalo: 5,
  goat: 1,
  sheep: 1,
  other: 1,
  chicken: 0.05,
  duck: 0.05,
  quail: 0.05,
}

export const ANIMAL_SPECIES: AnimalSpecies[] = ['goat', 'sheep', 'cow', 'buffalo', 'other']
export const BATCH_SPECIES: BatchSpecies[] = ['chicken', 'duck', 'quail', 'other']

/** One row of a reference growth curve: expected values at a given age in days. */
export interface GrowthCurvePoint {
  day: number
  weightKg: number
  /** Cumulative feed conversion ratio to this day. */
  fcr: number
  /** Cumulative mortality to this day, in percent. */
  mortalityPct: number
}

/** A reference growth curve, built in or typed by the farmer. Stored on the farm, not in its own table. */
export interface GrowthCurve {
  id: string
  name: string
  points: GrowthCurvePoint[]
}

/** Role of this phone's account in the farm. 'owner' when no cloud account is linked. */
export type Role = 'owner' | 'worker'

/** One row per linked farm (one farm per phone): where this phone is in the sync exchange. */
export interface SyncState {
  farmId: string
  /** server_time of the last successful pull; the next pull starts PULL_OVERLAP_MS before it. Null = never pulled. */
  lastPulledAt: string | null
  /** Phone clock at the start of the last successful push; rows with updatedAt after it are still to be pushed. Null = nothing pushed yet. */
  lastPushedAt: string | null
  role: Role
  /** Auth user id the farm is linked to. Sync runs only while this user is signed in. */
  userId?: string
  /** True while there are local changes not yet pushed. */
  dirty?: boolean
  /**
   * Server clock minus phone clock, measured around the last pull. Added to a row's updatedAt
   * to form client_updated_at, so a phone whose clock lags or runs ahead still orders correctly
   * against the server's last-writer-wins stamp.
   */
  clockOffsetMs?: number
  /**
   * Pulled rows the last run skipped because they failed the row schema (src/db/schema.ts):
   * the first few, as { table, id, path, reason }. Absent when the last run skipped nothing.
   */
  lastSkipped?: SkippedRow[]
}

/** A pulled row the engine refused to store: which server table and row, and the field that failed. */
export interface SkippedRow {
  table: string
  id: string
  path: string
  reason: string
}

export type HealthScheduleType = 'vaccine' | 'deworm' | 'treatment'
/** What the first due day counts from: birth (dob, else entry), entry to the farm, or age (batches: days since entry plus age at arrival). */
export type HealthScheduleBasis = 'birth' | 'entry' | 'age'

/** One line of a species' health schedule, stored on the farm (see calc/healthSchedule.ts). */
export interface HealthScheduleRow {
  id: string
  species: Species
  type: HealthScheduleType
  name: string
  /** Days after the basis date when it is first due. */
  firstDueDays: number
  basis: HealthScheduleBasis
  /** Repeat interval after the last matching log; missing or 0 = once only. */
  repeatDays?: number
}
