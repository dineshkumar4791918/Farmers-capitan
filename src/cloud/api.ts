import type { BackupFile } from '../db/backup'

/** A farm backup as stored in the cloud. */
export interface CloudFarm {
  farmId: string
  name: string
  updatedAt: string
  data?: BackupFile
}

/** The small surface the sync logic needs. Implemented by Supabase; faked in tests. */
export interface CloudApi {
  listFarms(): Promise<Omit<CloudFarm, 'data'>[]>
  getFarm(farmId: string): Promise<CloudFarm | null>
  insertFarm(farmId: string, name: string, data: BackupFile): Promise<CloudFarm>
  /** Update only if the stored updatedAt still equals `ifUpdatedAt`. Returns null when it no longer matches. */
  updateFarmIf(farmId: string, name: string, data: BackupFile, ifUpdatedAt: string): Promise<CloudFarm | null>
  deleteFarm(farmId: string): Promise<void>
}
