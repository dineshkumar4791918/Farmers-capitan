// All money values are integers in the smallest currency unit (paise).
// All dates are ISO 'YYYY-MM-DD' strings.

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
}

export interface Pen {
  id: string
  farmId: string
  name: string
  notes?: string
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
}

export type FeedUnit = 'kg' | 'bundle' | 'litre'

export interface FeedItem {
  id: string
  farmId: string
  name: string
  unit: FeedUnit
}

export interface FeedPurchase {
  id: string
  farmId: string
  feedItemId: string
  date: string
  qty: number
  totalCost: number
}

export interface FeedLog {
  id: string
  farmId: string
  date: string
  session: Session
  feedItemId: string
  qty: number
  costAtLog: number
  targetType: TargetType
  targetId: string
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
