import { useMemo } from 'react'
import type { Translate } from '../i18n'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import type { FarmSummary, TargetSummary } from '../calc/summary'
import { RowBody } from './ui'
import {
  batchAge,
  checkBatch,
  curveForBatch,
  referenceWeights,
  type Check,
  type OnTrack,
  type Verdict,
} from '../calc/growthCurve'
import { lastDayOnFarm } from '../calc/headcount'
import type { Batch } from '../db/types'
import { num } from '../lib/format'
import { LineChart } from './charts'

type T = Translate

/** "8 % behind" (weight) or "12 % worse" (deaths, FCR) when amber or red; "On track" when green. */
function verdictText(t: T, c: Check): string {
  if (c.verdict === undefined || c.behindPct === undefined) return '–'
  if (c.verdict === 'ok') return t('onTrack.onTrack')
  const pct = Math.round(c.behindPct)
  return t(c.kind === 'weight' ? 'onTrack.behind' : 'onTrack.worse', { pct })
}

/** "0.85 / 0.95 kg": actual over expected, with the unit once. */
function numbers(c: Check, actual: number): string {
  const d = c.kind === 'mortality' ? 1 : 2
  const unit = c.kind === 'weight' ? ' kg' : c.kind === 'mortality' ? ' %' : ''
  return `${num(actual, d)} / ${num(c.expected, d)}${unit}`
}

function worst(r: OnTrack): Verdict | undefined {
  const order: Verdict[] = ['bad', 'warn', 'ok']
  for (const v of order) if ([r.weight, r.mortality, r.fcr].some((c) => c.verdict === v)) return v
  return undefined
}

function VerdictTile({ check, label, prompt }: { check: Check; label: string; prompt: string }) {
  const { t } = useTranslation()
  const has = check.verdict !== undefined && check.actual !== undefined
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className={'value verdict ' + (has ? check.verdict : 'dim')}>{has ? verdictText(t, check) : '–'}</div>
      <div className="sub">
        {has ? (
          <>
            {numbers(check, check.actual!)}
            <br />
            {t('onTrack.day')} {check.day}
          </>
        ) : (
          prompt
        )}
      </div>
    </div>
  )
}

/** Batch page block: "Day N" header, three verdict tiles, and the weight curve beside the reference. */
export function OnTrackTiles({ s, batch, sum }: { s: Snapshot; batch: Batch; sum: TargetSummary }) {
  const { t } = useTranslation()
  const r = useMemo(() => checkBatch(s, batch, sum), [s, batch, sum])
  const curve = curveForBatch(s.farm, batch)
  const day = batchAge(batch, lastDayOnFarm({ type: 'batch', row: batch }, s.today))
  const samples = useMemo(
    () =>
      s.weightLogs
        .filter((w) => w.targetType === 'batch' && w.targetId === batch.id)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((w) => ({ date: w.date, value: w.weightKg, x: batchAge(batch, w.date) })),
    [s.weightLogs, batch],
  )
  const reference = useMemo(() => {
    if (!curve) return undefined
    const to = Math.max(7, day, ...samples.map((p) => p.x))
    return { label: curve.name, points: referenceWeights(curve, 0, to).map((p) => ({ x: p.day, value: p.weightKg })) }
  }, [curve, day, samples])
  const dayLabel = (x: number) => `${t('onTrack.day')} ${Math.round(x)}`

  return (
    <>
      <div className="row between">
        <h2>
          {t('onTrack.title')} · {t('onTrack.dayN', { n: day })}
        </h2>
        <span className="muted small">{r ? r.curve.name : t('onTrack.noCurve')}</span>
      </div>
      {r && (
        <div className="tiles three">
          <VerdictTile check={r.weight} label={t('onTrack.weight')} prompt={t('onTrack.logWeightPrompt')} />
          <VerdictTile check={r.mortality} label={t('onTrack.mortality')} prompt="" />
          <VerdictTile check={r.fcr} label={t('onTrack.fcr')} prompt={t('onTrack.noFcr')} />
        </div>
      )}
      {r && (
        <div className="muted small right" style={{ marginTop: 4 }}>
          {t('onTrack.legend')}
        </div>
      )}
      {(samples.length > 1 || (samples.length > 0 && reference)) && (
        <div className="card">
          <h2>{t('reports.weightCurve')}</h2>
          <LineChart
            points={samples}
            unit="kg"
            seriesLabel={t('onTrack.sample')}
            reference={reference}
            xOf={(p) => batchAge(batch, p.date)}
            xLabelOf={dayLabel}
            labelOf={(p) => dayLabel(batchAge(batch, p.date))}
          />
        </div>
      )}
    </>
  )
}

/** A batch with no weight yet is worth a look only once it has been on the farm this long. */
export const WEIGH_BY_DAY = 7

export interface WatchBatch {
  b: Batch
  r: OnTrack
  /** The worst of the three verdicts, undefined when nothing can be judged yet. */
  w: Verdict | undefined
}

/**
 * The batches worth a look this morning (item 13): the ones behind the curve, plus one that has
 * been here a week without a weight, since weighing it is the action. A batch that is on track
 * is not a decision, so it no longer takes a row on Home.
 */
/** `s` undefined while the history it needs is still loading: no rows yet, so no rows to watch. */
export function useWatchBatches(s: Snapshot | undefined, f: FarmSummary | undefined): WatchBatch[] {
  return useMemo(
    () =>
      !s || !f
        ? []
        : s.batches
            // A crop lot is a batch underneath (item 15) but has no growth curve to be on track
            // against: its own card is the crop calendar.
            .filter((b) => b.status === 'active' && b.kind !== 'crop')
            .map((b) => ({ b, r: checkBatch(s, b, f.targets.get(`batch:${b.id}`)) }))
            .filter((x): x is { b: Batch; r: OnTrack } => x.r !== undefined)
            // A batch with no weight is "no weight yet" even when its deaths are on target: the pill
            // must not read "On track" when the one number the farmer needs has not been taken.
            .map((x) => {
              const w = worst(x.r)
              return { ...x, w: w === 'ok' && x.r.weight.verdict === undefined ? undefined : w }
            })
            .filter((x) => x.w === 'warn' || x.w === 'bad' || (x.w === undefined && x.r.day >= WEIGH_BY_DAY)),
    [s, f],
  )
}

/** One row of "Worth a look": "Lot 3 · day 24 · weight 8 % behind", tapping through to the batch. */
export function OnTrackRow({ b, r, w }: WatchBatch) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const parts = [`${t('onTrack.day')} ${r.day}`]
  parts.push(
    r.weight.verdict
      ? `${t('onTrack.weight').toLowerCase()} ${verdictText(t, r.weight).toLowerCase()}`
      : t('onTrack.noWeight').toLowerCase(),
  )
  for (const c of [r.mortality, r.fcr]) {
    if (c.verdict && c.verdict !== 'ok')
      parts.push(
        `${t(c.kind === 'mortality' ? 'onTrack.mortality' : 'onTrack.fcr').toLowerCase()} ${verdictText(t, c).toLowerCase()}`,
      )
  }
  return (
    <li className="clickable">
      <RowBody onClick={() => nav(`/batches/${b.id}`)}>
        <div className="grow">
          <div className="title">{b.name}</div>
          <div className="meta">{parts.join(' · ')}</div>
        </div>
        <span className={'pill ' + (w ?? 'dim')}>
          {w === 'ok'
            ? t('onTrack.onTrack')
            : w === 'warn'
              ? t('onTrack.behindShort')
              : w === 'bad'
                ? t('onTrack.farBehind')
                : t('onTrack.noWeight')}
        </span>
      </RowBody>
    </li>
  )
}
