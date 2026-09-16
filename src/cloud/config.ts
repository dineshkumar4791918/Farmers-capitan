export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? ''
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? ''

export function isCloudConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0
}

const AUTO_KEY = 'fc:cloudAuto'
export function autoBackupEnabled(): boolean {
  try { return localStorage.getItem(AUTO_KEY) !== 'off' } catch { return true }
}
export function setAutoBackup(on: boolean): void {
  try { localStorage.setItem(AUTO_KEY, on ? 'on' : 'off') } catch { /* ignore */ }
}
