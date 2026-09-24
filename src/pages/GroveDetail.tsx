import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot, Target } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { CostBar, Money, PageHead, Pill, RowBody, Tile } from '../components/ui'
import { Timeline } from '../components/Timeline'
import { BatchEventSheet } from '../components/BatchEventSheet'
import { HarvestSheet } from '../components/HarvestSheet'
import { CropPlanCard } from '../components/CropPlan'
import { FodderCard } from '../components/FodderCard'
import { MovePenSheet } from '../components/sheets'
import { db } from '../db/db'
import { closeBatch, reopenBatch } from '../db/batches'
import { exitAnimal } from '../db/animals'
import { cropTypeName } from '../calc/crop'
import { gradeName, rankPalms, standingYear, type StandingYear } from '../calc/standing'
import { unitLabel } from '../lib/units'
import { money, num } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from '../components/OwnerOnly'
import { useIsOwner } from '../sync/role'

/**
 * A grove, or one tagged palm (item 16): what it yields a year, what a nut costs to grow and
 * what it has earned. Lifetime figures, so the whole history is read (src/components/FullPage.tsx).
 *
 * One page for both, because they are the same thing at two scales — a stand of sixty and a stand
 * of one — and a farmer who tags a palm should not have to learn a second screen to read it.
 */
export default function GroveDetail({ mode }: PageProps & { mode: 'grove' | 'palm' }) {
  return <FullPage>{(s, f) => <GroveBody s={s} f={f} mode={mode} />}</FullPage>
}

function GroveBody({ s, f, mode }: { s: FullSnapshot; f: FarmSummary; mode: 'grove' | 'palm' }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const isOwner = useIsOwner()
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const row =
    mode === 'palm'
      ? s.animals.find((a) => a.id === id && a.kind === 'tree')
      : s.batches.find((b) => b.id === id && b.kind === 'grove')
  const sum = row ? f.targets.get(`${mode === 'palm' ? 'animal' : 'batch'}:${id}`) : undefined
  const [sheet, setSheet] = useState<'harvest' | 'lost' | 'plot' | null>(
    params.get('do') === 'harvest' ? 'harvest' : null,
  )
  const target = useMemo(
    () => (row ? ({ type: mode === 'palm' ? 'animal' : 'batch', row } as Target) : undefined),
    [row, mode],
  )
  const ranked = useMemo(
    () => (mode === 'grove' && row ? rankPalms(s, f.targets, row.cropTypeId) : []),
    [s, f, mode, row],
  )
  if (!row || !sum || !target)
    return (
      <div className="page">
        <PageHead title="?" back />
      </div>
    )
  const c = standingYear(s, target, sum)
  const variety = target.type === 'animal' ? target.row.breed : undefined
  const unit = unitLabel(t, c.unit)
  const plot = s.pens.find((p) => p.id === row.penId)
  const close = () => {
    setSheet(null)
    if (params.get('do')) setParams({}, { replace: true })
  }
  const toggleClose = async () => {
    if (!confirm(t('common.confirm'))) return
    if (mode === 'palm') {
      // Felling a palm is exiting an animal, which the app has always been able to record.
      await exitAnimal(db, id, { exitDate: s.today, exitType: 'dead' })
    } else if (row.status === 'active') await closeBatch(db, id, s.today)
    else await reopenBatch(db, id)
    toast(t('log.saved'))
  }

  return (
    <div className="page stack">
      <PageHead
        title={c.name}
        back
        right={
          <OwnerOnly>
            <button
              className="btn ghost"
              onClick={() => nav(mode === 'palm' ? `/palms/${id}/edit` : `/crops/grove/${id}/edit`)}
            >
              {t('common.edit')}
            </button>
          </OwnerOnly>
        }
      />
      <div className="card">
        <div className="row between">
          <div>
            <div>
              {cropTypeName(c.type, s.farm.language)}
              {mode === 'grove' ? ` · ${c.palms} ${t('crops.palms')}` : variety ? ` · ${variety}` : ''}
            </div>
            <div className="muted">
              {plot?.name ?? t('common.none')} ·{' '}
              {c.bearingPalms > 0 ? `${c.bearingPalms} ${t('crops.bearing')}` : t('crops.notBearing')}
            </div>
          </div>
          <Pill tone={c.active ? 'ok' : 'dim'}>{c.active ? t('crops.growing') : t('crops.felled')}</Pill>
        </div>
      </div>

      <div className="tiles">
        <Tile
          label={t('crops.yieldPerPalm', { unit })}
          value={c.yieldPerPalmYear !== undefined ? num(c.yieldPerPalmYear) : '–'}
          sub={
            c.priorYieldPerPalmYear !== undefined
              ? t('crops.lastYear', { n: num(c.priorYieldPerPalmYear) })
              : c.yieldPerPalmYear !== undefined
                ? t('crops.yieldHint')
                : t('crops.notBearing')
          }
        />
        <Tile
          label={t('crops.thisYear')}
          value={`${num(c.qtyYear)} ${unit}`}
          sub={`${c.palms} ${t('crops.palms').toLowerCase()}`}
        />
        <OwnerOnly>
          <Tile
            label={t('crops.perUnitStanding', { unit })}
            value={c.costPerUnit !== undefined ? money(c.costPerUnit, { decimals: 2 }) : '–'}
            sub={t('crops.perUnitStandingHint')}
          />
          <Tile label={t('animals.profit')} value={<Money v={c.profit} sign />} />
        </OwnerOnly>
      </div>

      {c.grades.length > 1 && (
        <div className="card pad0">
          <div className="muted small" style={{ padding: '10px 14px 0' }}>
            {t('crops.grades')} · {t('crops.yieldHint')}
          </div>
          <ul className="list">
            {c.grades.map((g, i) => (
              <li key={g.grade?.id ?? i}>
                <div className="grow">
                  <div className="title">{gradeName(g.grade, s.farm.language) || unitLabel(t, g.unit)}</div>
                  <div className="meta">
                    {num(g.qty)} {unitLabel(t, g.unit)}
                  </div>
                </div>
                {isOwner && g.revenue > 0 && (
                  <span className="amt">
                    <Money v={g.revenue} />
                  </span>
                )}
              </li>
            ))}
          </ul>
          {c.qtyYearAll !== undefined && c.qtyYearAll !== c.qtyYear && (
            <div className="muted small" style={{ padding: '0 14px 10px' }}>
              {t('crops.yieldAllGrades', { unit })}: {num(c.qtyYearAll)}
              {c.yieldPerPalmYearAll !== undefined ? ` · ${num(c.yieldPerPalmYearAll)} ${t('crops.perPalmShort')}` : ''}
            </div>
          )}
        </div>
      )}

      {target.type === 'batch' && <FodderCard s={s} lot={target.row} sum={sum} />}

      <OwnerOnly>
        <div className="card">
          <h2>{t('detail.costs')}</h2>
          <CostBar
            parts={[
              { label: t('crops.establishCost'), value: sum.purchasePrice, color: '#2f6b3a' },
              { label: t('crops.inputsCost'), value: sum.feedCost, color: '#b7791f' },
              { label: t('detail.health'), value: sum.healthCost, color: '#b3392f' },
              { label: t('detail.direct'), value: sum.directExpense, color: '#5b6b8a' },
              { label: t('detail.shared'), value: sum.sharedExpense, color: '#9aa39a' },
            ]}
          />
          <div className="row between" style={{ marginTop: 10 }}>
            <span className="muted">{t('detail.revenue')}</span>
            <span>
              <Money v={c.revenue} />
            </span>
          </div>
        </div>
      </OwnerOnly>

      {c.active && (
        <div className="stack">
          <div className="btn-row">
            <button className="btn primary" onClick={() => setSheet('harvest')}>
              {t('crops.logRound')}
            </button>
            <button className="btn" onClick={() => nav(`/log?target=${target.type}:${id}`)}>
              {t('crops.logInput')}
            </button>
          </div>
          <div className="btn-row">
            {mode === 'grove' && (
              <button className="btn" onClick={() => setSheet('lost')}>
                {t('crops.felled')}
              </button>
            )}
            <button className="btn" onClick={() => setSheet('plot')}>
              {t('crops.plot')}
            </button>
          </div>
        </div>
      )}

      {mode === 'grove' && <PalmsCard groveId={id} ranked={ranked} />}

      <OwnerOnly>
        <button className={'btn block ' + (c.active ? 'danger' : '')} onClick={toggleClose}>
          {mode === 'palm' ? t('crops.fell') : c.active ? t('crops.endSeason') : t('crops.reopen')}
        </button>
      </OwnerOnly>

      <CropPlanCard s={s} lotId={id} targetType={target.type} onHarvest={() => setSheet('harvest')} />

      <div className="card">
        <h2>{t('detail.timeline')}</h2>
        <Timeline s={s} type={target.type} id={id} grown={f.grownPurchases} />
      </div>

      {sheet === 'harvest' && <HarvestSheet s={s} target={target} open onClose={close} />}
      {sheet === 'plot' && (
        <MovePenSheet s={s} target={{ type: target.type, id }} current={row.penId} open onClose={close} />
      )}
      {sheet === 'lost' && mode === 'grove' && (
        <BatchEventSheet s={s} batchId={id} type="died" max={sum.currentCount ?? 0} onClose={close} />
      )}
    </div>
  )
}

/**
 * The trees of a grove that the farmer has tagged, weakest first, with the bottom quarter marked
 * for replacing. Tagging is opt-in and most groves will have none, so the card says what it is
 * for rather than showing an empty list.
 */
function PalmsCard({
  groveId,
  ranked,
}: {
  groveId: string
  ranked: { year: StandingYear; rank: number; weak: boolean }[]
}) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const isOwner = useIsOwner()
  return (
    <div className="card pad0 palms-card">
      <div style={{ padding: '14px 14px 0' }}>
        <h2>{t('crops.taggedPalms')}</h2>
        <p className="muted small" style={{ margin: '0 0 6px' }}>
          {ranked.length === 0 ? t('crops.noTagged') : t('crops.taggedHint')}
        </p>
      </div>
      {ranked.length > 0 && (
        <ul className="list">
          {ranked.map(({ year, rank, weak }) => (
            <li key={year.target.row.id} className="clickable">
              <RowBody onClick={() => nav(`/palms/${year.target.row.id}`)}>
                <div className="grow">
                  <div className="title">
                    {year.name} {weak && <Pill tone="bad">{t('crops.replace')}</Pill>}
                  </div>
                  <div className="meta">
                    {num(year.qtyYear)} {unitLabel(t, year.unit)} ·{' '}
                    {t('crops.ranked', { n: rank, total: ranked.length })}
                  </div>
                </div>
                <span className="meta">›</span>
              </RowBody>
            </li>
          ))}
        </ul>
      )}
      {isOwner && (
        <div className="btn-row" style={{ padding: '0 14px 14px' }}>
          <button className="btn" onClick={() => nav(`/palms/new?grove=${groveId}`)}>
            {t('crops.tagPalm')}
          </button>
        </div>
      )}
    </div>
  )
}
