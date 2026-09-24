// The app's sync entry points. Everything else in src/sync is the engine, the mapping and
// the hooks; this file wires them to the one Dexie database and the Supabase RPC client.

import { db, wipeLocal } from '../db/db'
import { SyncEngine } from './engine'
import { supabaseApi } from './supabaseApi'
import { supabasePhotos } from '../cloud/photos'

export { SyncEngine, SyncError, type SyncApi, type SyncOutcome, type SyncStatus, type SyncStateName } from './engine'
export { useIsOwner, useRole } from './role'
export { useSyncScheduler, useSyncState, useSyncStatus } from './useSync'
export { authorOf, ensureMembers, setMembers, useMembers, type Author } from './members'

let engine: SyncEngine | undefined

/** The one engine of the app, over the app database and Supabase. */
export function getEngine(): SyncEngine {
  if (!engine) engine = new SyncEngine(db, supabaseApi, { photos: supabasePhotos })
  return engine
}

/**
 * Deletes the farm from the cloud (when this phone is its owner) and then everything on this
 * phone. For the data-deletion path of the Privacy page (backlog item 5). The app falls back
 * to the Setup screen once the local farm is gone.
 */
export async function deleteFarmEverywhere(): Promise<void> {
  const state = (await db.syncState.toArray())[0]
  if (state?.userId && state.role === 'owner') {
    await getEngine().deleteFarm(state.farmId)
    return
  }
  await wipeLocal(db)
}
