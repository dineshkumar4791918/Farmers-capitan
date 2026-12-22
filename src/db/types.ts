// All money values are integers in the smallest currency unit (paise).
// All dates are ISO 'YYYY-MM-DD' strings.
//
// Every synced table carries three optional sync fields at the end of its type
// (updatedAt, deletedAt, createdBy). On a worker's phone the money fields
// (purchase prices, sale prices, costs, market rates) are never present: the
// server strips them and the Dexie hooks drop them from local writes.

/** 'tree' is a palm or a fruit tree tagged on its own (item 16): an animal that is rooted. */
export type AnimalSpecies = 'goat' | 'sheep' | 'cow' | 'buffalo' | 'other' | 'tree'
/** 'crop' is the species of a crop lot (item 15): a batch whose "birds" are plants on a plot. */
export type BatchSpecies = 'chicken' | 'duck' | 'quail' | 'other' | 'crop'
export type Species = AnimalSpecies | BatchSpecies
export type TargetType = 'animal' | 'batch' | 'pen'
export type Session = 'morning' | 'noon' | 'evening'
export type Language = 'en' | 'ta'

/**
 * What the farm keeps (item 15): animals, crops, or both. Decides which tabs, forms and
 * controls a phone shows; a farm that keeps no crops never sees a plot or a harvest button,
 * and a crop farm never sees a pen or a feed session. Missing on a farm from before item 15
 * and read as 'animals'.
 */
export type Keeps = 'animals' | 'crops' | 'both'
export const KEEPS: Keeps[] = ['animals', 'crops', 'both']

/** Whether the farm keeps animals / crops, with the pre-item-15 default. */
export const keepsAnimals = (farm: Pick<Farm, 'keeps'>): boolean => farm.keeps !== 'crops'
export const keepsCrops = (farm: Pick<Farm, 'keeps'>): boolean => farm.keeps === 'crops' || farm.keeps === 'both'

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
  /** What the farm keeps (item 15). Missing = 'animals'. Synced, so a worker's phone shows the same tabs. */
  keeps?: Keeps
  /** The owner's note to the workers, shown at the top of a worker's screens (docs/REDESIGN.md). Not money. */
  note?: string
  /** Whether the farm makes things from what it produces (item 22: paneer from milk). Missing = it does not. */
  makesProducts?: boolean
}

/** A pen holds animals; a plot (item 15) holds crop lots. Both are places with costs shared by whoever is on them. */
export type PenKind = 'pen' | 'plot'
/** Land area units of Tamil Nadu: an acre, or a cent (a hundredth of an acre). */
export type AreaUnit = 'acre' | 'cent'
export const AREA_UNITS: AreaUnit[] = ['acre', 'cent']

export interface Pen {
  id: string
  farmId: string
  name: string
  notes?: string
  /** 'plot' for a field or grove (item 15); missing = 'pen'. */
  kind?: PenKind
  /** Plot only: its area, in `areaUnit`. */
  area?: number
  areaUnit?: AreaUnit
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
  /** When the photo was last set or cleared (ISO). Synced; the photo itself travels through the cloud's photo store (src/cloud/photos.ts). */
  photoAt?: string
  /** Local only: the photoAt whose photo this phone holds and the cloud has; differs from photoAt while a copy is owed. */
  photoSynced?: string
  /** Local only: this phone set or cleared the photo and has not sent it yet. */
  photoPending?: boolean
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
  /**
   * 'tree' marks a palm or a fruit tree the farmer tags to watch on its own (item 16). Its
   * species is 'tree', `entryDate` is the day it was planted, `breed` is the variety, `penId`
   * the grove it stands in, and exiting it is felling it. Missing = an animal.
   */
  kind?: AnimalKind
  /** Tagged tree only: which standing crop it is (crop_types row), so its harvest reads in that crop's unit. */
  cropTypeId?: string
  /**
   * Tagged tree only: the day it started bearing. A coconut planted today yields nothing for
   * six years, and counting it among the bearing palms would halve the grove's yield per palm
   * for no reason. Missing means it has not started.
   */
  bearingFrom?: string
}

export type AnimalKind = 'animal' | 'tree'

/** An animal row that is a tagged tree rather than a beast (item 16). */
export const isTree = (a: Pick<Animal, 'kind'>): boolean => a.kind === 'tree'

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
  /**
   * 'crop' marks a crop lot (item 15): a season of one crop type on a plot. Its species is
   * 'crop', entryDate is the planting date, initialCount the plants (1 when the lot is counted
   * by area), purchasePrice the seed or planting cost, and penId the plot. Missing = a flock.
   */
  kind?: BatchKind
  /** Crop lot only: the crop type (crop_types row) it is a season of. */
  cropTypeId?: string
  /** Crop lot only: area planted, in `areaUnit`. */
  areaPlanted?: number
  areaUnit?: AreaUnit
  /** Crop lot only: date each named stage of the crop type was reached, by stage name. Not indexed. */
  stageDates?: Record<string, string>
  /**
   * Grove only: the day its trees started bearing (item 16). A grove planted six years ago and
   * entered today usually bears already, so the form defaults it to the planting date; a newly
   * planted grove carries the day it is expected to start, or nothing until it does.
   */
  bearingFrom?: string
}

/**
 * 'crop' is a season of a crop that ends (item 15); 'grove' is a stand of trees that does not
 * (item 16) — planted once, bearing for decades, harvested in rounds. Both are crops on a plot;
 * what separates them is that a season's arithmetic is a total and a grove's is a year.
 */
export type BatchKind = 'flock' | 'layer' | 'crop' | 'grove'

/** A batch is a season of a crop when it says so (item 15); every batch from before is a flock. */
export const isCropLot = (b: Pick<Batch, 'kind'>): boolean => b.kind === 'crop'

/** A batch is a grove of trees counted as a whole (item 16). */
export const isGrove = (b: Pick<Batch, 'kind'>): boolean => b.kind === 'grove'
/** A flock kept for eggs (Deferred: the layers shape): judged on eggs against feed, not on weight against a curve. */
export const isLayer = (b: Pick<Batch, 'kind'>): boolean => b.kind === 'layer'

/** Either kind of crop: a season on a plot, or a stand of trees on one. */
export const isCropBatch = (b: Pick<Batch, 'kind'>): boolean => isCropLot(b) || isGrove(b)

export interface BatchCountEvent {
  id: string
  farmId: string
  batchId: string
  date: string
  type: 'died' | 'sold' | 'added'
  count: number
  totalWeightKg?: number
  /** Paise. For a sale, the total received; for an addition, what the birds or plants cost, counted in the batch's purchase price. */
  price?: number
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

/** 'bucket' and 'mug' are the trough units of a ration (see below); plain items use kg, bundle, litre, bag or nos. */
export type FeedUnit = 'kg' | 'bundle' | 'litre' | 'bucket' | 'mug' | 'bag' | 'nos'

/**
 * What a feed item is for (item 15). Feed is what animals eat; the rest are crop inputs that
 * are bought, stocked and applied to a plot or a lot exactly the way feed is logged. Missing =
 * 'feed'.
 */
export type InputCategory = 'feed' | 'fertilizer' | 'manure' | 'pesticide' | 'seed' | 'fuel' | 'water'
export const INPUT_CATEGORIES: InputCategory[] = ['feed', 'fertilizer', 'manure', 'pesticide', 'seed', 'fuel', 'water']
export const categoryOf = (item: Pick<FeedItem, 'category'>): InputCategory => item.category ?? 'feed'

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
  /** Feed, or a crop input (item 15). Missing = 'feed'. */
  category?: InputCategory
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
  /** qty × cost per unit at logging time (paise). Missing when logged on a worker's phone, which has no purchase history, and treated as missing when 0 (a ration logged before its grain was bought); the owner's summary then prices it from the purchases on or before the log date (see calc/feed.ts). */
  costAtLog?: number
  targetType: TargetType
  targetId: string
  /** Spoiled or thrown away: it left the stock and cost what it cost, but nobody ate it, so it counts for nothing in an FCR. */
  wasted?: boolean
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

/** 'harvest' (item 15) is a crop lot's produce, in the crop type's unit. */
export type OutputType = 'milk' | 'eggs' | 'manure' | 'other' | 'harvest'
/**
 * The unit of an output log. Milk, eggs and manure use OUTPUT_UNITS; a harvest (item 15)
 * carries its crop type's unit, which is a HARVEST_UNITS entry or a name the farmer typed, so
 * this is an open string rather than a picklist. src/lib/units.ts turns one into a label.
 */
export type OutputUnit = string
/** The units milk, eggs and manure are logged in. */
export const OUTPUT_UNITS = ['litre', 'count', 'kg'] as const
/** Units a crop type can pick for its harvest; anything else is a name the farmer typed. */
export const HARVEST_UNITS = ['kg', 'nos', 'bag', 'bundle', 'bunch', 'litre', 'tonne', 'quintal'] as const
export type HarvestUnit = (typeof HARVEST_UNITS)[number]
/**
 * Where an output went. 'stored' is harvest in the barn (item 15): picked and counted, not yet
 * sold, which is what the break-even price of a season is asked about. Milk and eggs never use
 * it — they are sold, used at home or fed back the day they are logged.
 */
export type Disposition = 'sold' | 'home' | 'fed_back' | 'stored'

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
  /** Harvest only: which sale grade of the crop this was (item 16), by CropGrade id. */
  grade?: string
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

/**
 * The shape of a crop (item 15): the arithmetic it gets. A Season crop is a broiler batch
 * (planted, costs, harvested, closed); a Standing crop is a dairy cow (item 16); a Fodder
 * crop is a cow whose milk you keep (item 17). The farmer picks the shape and invents the crop.
 */
export type CropShape = 'season' | 'standing' | 'fodder'
export const CROP_SHAPES: CropShape[] = ['season', 'standing', 'fodder']

/**
 * One line of a crop type's calendar, on the first-due / repeat engine of the health schedules:
 * "manure every 90 days from planting", "harvest every 50". An 'apply' row is closed by a feed
 * log of an item in its category on the lot or its plot; a 'harvest' row by a harvest log.
 */
export interface CropScheduleRow {
  id: string
  kind: 'apply' | 'harvest'
  /** 'apply' rows only: the input category that closes the row. */
  category?: InputCategory
  name: string
  /** Days after planting when it is first due. */
  firstDueDays: number
  /** Repeat interval after the last matching log; missing or 0 = once only. */
  repeatDays?: number
}

/**
 * One way a crop is sold, when a crop has more than one (item 16). A coconut leaves the farm as
 * a nut, a tender nut (இளநீர்) or as copra (கொப்பரை), and the three fetch different prices in
 * different units, so a harvest carries which one it was. The crop type's own `unit` is the
 * grade the yield is counted in; the others are recorded and priced but not added to it, because
 * nuts and kilos of copra do not sum. Converting between them is out of scope.
 */
export interface CropGrade {
  id: string
  name: string
  nameTa?: string
  /** The unit this grade is measured in; often the crop type's own, sometimes not (copra is kg). */
  unit: string
  /**
   * How many of the crop type's unit one unit of this grade stands for (1 kg of copra from
   * about 5 nuts), so the grove page can add the grade into the yield. Optional: without it
   * the grade is reported beside the yield and never inside it (item 16).
   */
  perUnit?: number
}

/** A crop the farm grows, user-defined like a feed item (item 15). Built-ins are seeded rows, editable and deletable. */
export interface CropType {
  id: string
  farmId: string
  name: string
  /** The name in Tamil, shown when the app is in Tamil. */
  nameTa?: string
  shape: CropShape
  /** Harvest unit: one of HARVEST_UNITS or a name the farmer typed. */
  unit: string
  /** Optional named stages (sown, transplanted, flowering, harvest); a lot records a date for each. Not indexed. */
  stages?: string[]
  /** The crop's calendar (see CropScheduleRow). Not indexed. */
  schedules?: CropScheduleRow[]
  /** The ways this crop is sold (item 16); empty or missing means it is sold one way, in `unit`. */
  grades?: CropGrade[]
  /**
   * Fodder only (item 17): the feed item a cutting goes into when it is fed rather than sold. A
   * harvest with disposition 'fed_back' on a lot of this crop is a purchase of that item at the
   * lot's cost per kg (calc/fodder.ts), so the goats' feed cost carries what the grass cost to
   * grow. Set on the crop type form, or made and linked the first time a lot is planted.
   */
  feedItemId?: string
  notes?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

/** What a product is mainly made from (item 22): a farm output, or another product. */
export type ProductRawType = 'milk' | 'eggs' | 'harvest' | 'manure' | 'other' | 'product'
export const PRODUCT_RAW_TYPES: ProductRawType[] = ['milk', 'eggs', 'harvest', 'manure', 'other', 'product']

/** Something the farm makes and sells (item 22), user-defined like a crop type. */
export interface Product {
  id: string
  farmId: string
  name: string
  /** The name in Tamil, shown when the app is in Tamil. */
  nameTa?: string
  /** One of HARVEST_UNITS or a name the farmer typed. */
  unit: string
  rawType: ProductRawType
  /** rawType 'harvest' only: which crop's harvest. */
  rawCropTypeId?: string
  /** rawType 'product' only: which product. */
  rawProductId?: string
  /** How many days it keeps once made. */
  keepsDays?: number
  /** Paise per unit it sells for, with the date it was entered. */
  salePrice?: number
  salePriceOn?: string
  /** Paise per unit its raw material would fetch, with the date it was entered. */
  rawPrice?: number
  rawPriceOn?: string
  /** Sync metadata (see docs/SYNC_DESIGN.md): stamped by the Dexie hooks and the sync engine. */
  updatedAt?: string
  /** Soft delete: set instead of removing the row, so the deletion reaches every phone. */
  deletedAt?: string
  /** Auth user id that first pushed the row; workers may only edit rows they created. */
  createdBy?: string
}

export type ProductLogType = 'made' | 'sold' | 'home' | 'spoiled'
/** Where an input of a batch came from: the farm's own, bought, feed stock, a plain cost, or another product. */
export type ProductInputKind = 'own' | 'bought' | 'stock' | 'cost' | 'product'

/** One thing that went into a batch. Never carries money: that is ProductLog.inputCosts. */
export interface ProductInput {
  id: string
  kind: ProductInputKind
  /** qty and unit are absent for 'cost'. */
  qty?: number
  unit?: string
  /** 'bought' only: who it came from, free text. */
  from?: string
  /** 'stock' only. */
  feedItemId?: string
  /** 'product' only. */
  productId?: string
  /** 'cost' only: what the money was for. */
  label?: string
}

export interface ProductByProduct {
  label: string
  qty: number
  unit: string
}

/** One thing that happened to a product: a batch made, or some sold, used at home or spoiled. */
export interface ProductLog {
  id: string
  farmId: string
  date: string
  productId: string
  type: ProductLogType
  qty: number
  /** 'made' only. */
  inputs?: ProductInput[]
  /** 'made' only: input id -> paise, for 'bought' and 'cost' inputs. */
  inputCosts?: Record<string, number>
  /** 'made' only. */
  byProducts?: ProductByProduct[]
  /** 'sold' only: paise per unit. */
  pricePerUnit?: number
  notes?: string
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
/** The species a flock can be: what the batch form and the schedule form offer. A crop lot is 'crop' and never picked there. */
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
/** A row the server refused, as push_changes reports it (src/sync/contract.ts PushRejection). */
export interface PushRejection {
  table: string
  id: string | null
  reason: string
}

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
  /**
   * Rejections returned by chunks of a push that then failed, kept until a run completes and
   * reverts them (src/sync/engine.ts). Stored so a restart in between forgets nothing.
   */
  carried?: PushRejection[]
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
