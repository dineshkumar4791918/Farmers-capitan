import type { SyncApi } from './engine'

/** A Postgres / PostgREST error as thrown by supabase.rpc(). `code` is the SQLSTATE (42501 = insufficient_privilege). */
export class RpcError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message)
    this.name = 'RpcError'
  }
}

/** SyncApi over supabase.rpc(). The Supabase client is imported lazily so the app bundle stays small when the cloud is not configured. */
export const supabaseApi: SyncApi = {
  async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { supabase } = await import('../cloud/supabase')
    const { data, error } = await supabase().rpc(name, args)
    if (error) throw new RpcError(error.message, error.code)
    return data as T
  },
}
