// Photos in the cloud (Deferred: photos in backups and cloud): a Supabase Storage bucket
// `photos`, one object per animal at `<farm id>/<animal id>`, read by any member of the farm
// and written by its owners (policies in supabase/migrations/0017_photos.sql). The sync engine
// drives it through this small interface (src/sync/engine.ts PhotoStore); the client is
// imported lazily, like the RPC client, so the bundle stays small when the cloud is off.

import type { PhotoStore } from '../sync/engine'

export const PHOTO_BUCKET = 'photos'

export const supabasePhotos: PhotoStore = {
  async put(path, blob) {
    const { supabase } = await import('./supabase')
    const { error } = await supabase()
      .storage.from(PHOTO_BUCKET)
      .upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' })
    if (error) throw error
  },
  async get(path) {
    const { supabase } = await import('./supabase')
    const { data, error } = await supabase().storage.from(PHOTO_BUCKET).download(path)
    if (error) {
      // Not there is an answer, not a failure: the photo was cleared, or never uploaded.
      const status =
        (error as { status?: number; statusCode?: string | number }).statusCode ?? (error as { status?: number }).status
      if (String(status) === '404' || /not found/i.test(error.message)) return null
      throw error
    }
    return data
  },
  async remove(path) {
    const { supabase } = await import('./supabase')
    const { error } = await supabase().storage.from(PHOTO_BUCKET).remove([path])
    if (error) throw error
  },
}
