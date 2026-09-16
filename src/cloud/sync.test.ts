import { describe, expect, it } from 'vitest'
import type { CloudApi, CloudFarm } from './api'
import { uploadFarm } from './sync'
import type { BackupFile } from '../db/backup'

const backup = (tag: string): BackupFile => ({ app: 'farmers-captain', version: 1, exportedAt: tag, tables: {} })

function fakeApi(): CloudApi & { rows: Map<string, CloudFarm>; clock: number } {
  const rows = new Map<string, CloudFarm>()
  const self = {
    rows, clock: 0,
    async listFarms() { return [...rows.values()].map(({ data: _d, ...r }) => r) },
    async getFarm(id: string) { return rows.get(id) ?? null },
    async insertFarm(farmId: string, name: string, data: BackupFile) {
      const row = { farmId, name, data, updatedAt: `t${++self.clock}` }; rows.set(farmId, row); return row
    },
    async updateFarmIf(farmId: string, name: string, data: BackupFile, ifUpdatedAt: string) {
      const cur = rows.get(farmId)
      if (!cur || cur.updatedAt !== ifUpdatedAt) return null
      const row = { farmId, name, data, updatedAt: `t${++self.clock}` }; rows.set(farmId, row); return row
    },
    async deleteFarm(id: string) { rows.delete(id) },
  }
  return self
}

describe('cloud upload', () => {
  it('inserts when the farm is not in the cloud yet', async () => {
    const api = fakeApi()
    const r = await uploadFarm(api, 'f', 'Farm', backup('a'), { seen: null })
    expect(r).toEqual({ status: 'uploaded', updatedAt: 't1' })
  })
  it('updates when this phone saw the latest cloud copy', async () => {
    const api = fakeApi()
    await uploadFarm(api, 'f', 'Farm', backup('a'), { seen: null })
    const r = await uploadFarm(api, 'f', 'Farm', backup('b'), { seen: 't1' })
    expect(r.status).toBe('uploaded')
    expect(api.rows.get('f')!.data!.exportedAt).toBe('b')
  })
  it('reports a conflict when another phone uploaded in between', async () => {
    const api = fakeApi()
    await uploadFarm(api, 'f', 'Farm', backup('phone1'), { seen: null })          // t1
    await uploadFarm(api, 'f', 'Farm', backup('phone2'), { seen: 't1' })           // t2 from phone 2
    const r = await uploadFarm(api, 'f', 'Farm', backup('phone1-again'), { seen: 't1' })
    expect(r).toEqual({ status: 'conflict', cloudUpdatedAt: 't2' })
    expect(api.rows.get('f')!.data!.exportedAt).toBe('phone2')
  })
  it('overwrites on force', async () => {
    const api = fakeApi()
    await uploadFarm(api, 'f', 'Farm', backup('phone1'), { seen: null })
    await uploadFarm(api, 'f', 'Farm', backup('phone2'), { seen: 't1' })
    const r = await uploadFarm(api, 'f', 'Farm', backup('forced'), { seen: 't1', force: true })
    expect(r.status).toBe('uploaded')
    expect(api.rows.get('f')!.data!.exportedAt).toBe('forced')
  })
})
