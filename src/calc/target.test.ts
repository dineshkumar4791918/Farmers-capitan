import { describe, expect, it } from 'vitest'
import { targetProgress } from './target'

describe('targetProgress (item 12)', () => {
  it('is nothing without a target or without a weight', () => {
    expect(targetProgress(undefined, { date: '2026-09-01', kg: 22 }, 0.2)).toBeUndefined()
    expect(targetProgress(0, { date: '2026-09-01', kg: 22 }, 0.2)).toBeUndefined()
    expect(targetProgress(35, undefined, 0.2)).toBeUndefined()
  })

  it('projects the date the target is reached at the current daily gain', () => {
    const p = targetProgress(35, { date: '2026-09-08', kg: 24 }, 0.25)
    expect(p).toMatchObject({ targetKg: 35, currentKg: 24, remainingKg: 11, reached: false, daysToTarget: 44 })
    expect(p?.pct).toBeCloseTo(68.57, 2)
    expect(p?.projectedDate).toBe('2026-10-22')
  })

  it('gives the percentage but no date when there is no gain to project from', () => {
    for (const adg of [undefined, 0, -0.1]) {
      const p = targetProgress(35, { date: '2026-09-08', kg: 24 }, adg)
      expect(p?.remainingKg).toBe(11)
      expect(p?.daysToTarget).toBeUndefined()
      expect(p?.projectedDate).toBeUndefined()
      expect(p?.adgKg).toBeUndefined()
    }
  })

  it('reports a reached target without a projection', () => {
    const p = targetProgress(35, { date: '2026-09-08', kg: 36 }, 0.25)
    expect(p).toMatchObject({ reached: true, remainingKg: 0 })
    expect(p?.pct).toBeCloseTo(102.86, 2)
    expect(p?.projectedDate).toBeUndefined()
  })
})
