import { createClient, type SupabaseClient, type Session } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL, isCloudConfigured } from './config'
import type { CloudApi, CloudFarm } from './api'
import type { BackupFile } from '../db/backup'

let client: SupabaseClient | null = null

export function supabase(): SupabaseClient {
  if (!isCloudConfigured()) throw new Error('cloud-not-configured')
  if (!client) client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  return client
}

export async function currentSession(): Promise<Session | null> {
  const { data } = await supabase().auth.getSession()
  return data.session
}

export async function sendOtp(email: string): Promise<void> {
  const { error } = await supabase().auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
  if (error) throw error
}

export async function verifyOtp(email: string, token: string): Promise<void> {
  const { error } = await supabase().auth.verifyOtp({ email, token, type: 'email' })
  if (error) throw error
}

export async function signOut(): Promise<void> {
  await supabase().auth.signOut()
}

interface Row { farm_id: string; name: string; updated_at: string; data?: BackupFile }
const toFarm = (r: Row): CloudFarm => ({ farmId: r.farm_id, name: r.name, updatedAt: r.updated_at, data: r.data })

/** CloudApi over the `farm_backups` table (see supabase/schema.sql). Row-level security scopes rows to the signed-in user. */
export const supabaseCloudApi: CloudApi = {
  async listFarms() {
    const { data, error } = await supabase().from('farm_backups').select('farm_id,name,updated_at').order('updated_at', { ascending: false })
    if (error) throw error
    return (data as Row[]).map((r) => ({ farmId: r.farm_id, name: r.name, updatedAt: r.updated_at }))
  },
  async getFarm(farmId) {
    const { data, error } = await supabase().from('farm_backups').select('farm_id,name,updated_at,data').eq('farm_id', farmId).maybeSingle()
    if (error) throw error
    return data ? toFarm(data as Row) : null
  },
  async insertFarm(farmId, name, data) {
    const session = await currentSession()
    if (!session) throw new Error('not-signed-in')
    const { data: row, error } = await supabase().from('farm_backups')
      .insert({ user_id: session.user.id, farm_id: farmId, name, data, updated_at: new Date().toISOString() })
      .select('farm_id,name,updated_at').single()
    if (error) throw error
    return toFarm(row as Row)
  },
  async updateFarmIf(farmId, name, data, ifUpdatedAt) {
    const { data: rows, error } = await supabase().from('farm_backups')
      .update({ name, data, updated_at: new Date().toISOString() })
      .eq('farm_id', farmId).eq('updated_at', ifUpdatedAt)
      .select('farm_id,name,updated_at')
    if (error) throw error
    const r = (rows as Row[])[0]
    return r ? toFarm(r) : null
  },
  async deleteFarm(farmId) {
    const { error } = await supabase().from('farm_backups').delete().eq('farm_id', farmId)
    if (error) throw error
  },
}
