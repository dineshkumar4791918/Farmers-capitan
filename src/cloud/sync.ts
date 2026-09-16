import type { CloudApi } from './api'
import type { BackupFile } from '../db/backup'

const SEEN_KEY = 'fc:cloudSeen:'

export function seenUpdatedAt(farmId: string): string | null {
  try { return localStorage.getItem(SEEN_KEY + farmId) } catch { return null }
}
export function rememberSeen(farmId: string, updatedAt: string | null): void {
  try {
    if (updatedAt) localStorage.setItem(SEEN_KEY + farmId, updatedAt)
    else localStorage.removeItem(SEEN_KEY + farmId)
  } catch { /* ignore */ }
}

export type UploadResult =
  | { status: 'uploaded'; updatedAt: string }
  | { status: 'conflict'; cloudUpdatedAt: string }

/**
 * Push a backup to the cloud. Safe against two phones editing the same farm: the update only
 * lands if the cloud copy is the one this phone last saw; otherwise the caller gets a conflict
 * and must choose to download or force-overwrite.
 */
export async function uploadFarm(api: CloudApi, farmId: string, name: string, data: BackupFile, opts: { force?: boolean; seen: string | null }): Promise<UploadResult> {
  const cloud = await api.getFarm(farmId)
  if (!cloud) {
    const row = await api.insertFarm(farmId, name, data)
    return { status: 'uploaded', updatedAt: row.updatedAt }
  }
  if (!opts.force && cloud.updatedAt !== opts.seen) return { status: 'conflict', cloudUpdatedAt: cloud.updatedAt }
  const row = await api.updateFarmIf(farmId, name, data, cloud.updatedAt)
  if (!row) {
    // Someone wrote between our read and our write.
    const again = await api.getFarm(farmId)
    if (opts.force && again) {
      const forced = await api.updateFarmIf(farmId, name, data, again.updatedAt)
      if (forced) return { status: 'uploaded', updatedAt: forced.updatedAt }
    }
    return { status: 'conflict', cloudUpdatedAt: again?.updatedAt ?? cloud.updatedAt }
  }
  return { status: 'uploaded', updatedAt: row.updatedAt }
}
