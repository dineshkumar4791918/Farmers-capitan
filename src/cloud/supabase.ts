import { createClient, type SupabaseClient, type Session } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL, isCloudConfigured } from './config'

let client: SupabaseClient | null = null

/** The Supabase client: email one-time-code auth and the RPC functions in supabase/functions.sql (see src/sync). */
export function supabase(): SupabaseClient {
  if (!isCloudConfigured()) throw new Error('cloud-not-configured')
  if (!client)
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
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
