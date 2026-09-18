import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { cropSeasons, cropTypeName } from '../calc/crop'
import { standingYears } from '../calc/standing'
import { unitLabel } from '../lib/units'
import { Empty, Money, PageHead, Pill, RowBody } from '../components/ui'
import { num } from '../lib/format'
import { useIsOwner } from '../sync/role'

/**
 * Every season the farm has planted (item 15). Lifetime figures — what a season cost and what it
 * earned is every input ever applied to it — so this reads the whole history, like the Animals
 * screen it is the twin of. See src/components/FullPage.tsx.
 */
export default function Crops(_: PageProps) {
  return <FullPage>{(s, f) => <CropsBody s={s} f={f} />}</FullPage>
}

function CropsBody({ s, f }: { s: FullSnapshot; f: FarmSummary }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const isOwner = useIsOwner()
  const [showEnded, setShowEnded] = useState(false)
  // Seasons and groves on one list, because to a farmer they are both "my crops"; what differs
  // is the figure each row carries — a season's total, a grove's year (items 15, 16).
  const seasons = useMemo(() => cropSeasons(s, f.targets), [s, f])
  const standing = useMemo(() => standingYears(s, f.targets).filter((y) => y.target.type === 'batch'), [s, f])
  const rows = seasons.filter((c) => showEnded || c.active)
  const groveRows = standing.filter((c) => showEnded || c.active)
  const plotName = (id?: string) => s.pens.find((p) => p.id === id)?.name

  return (
    <div className="page stack">
      <PageHead title={t('crops.title')} />
      <div className="chips">
        <button
          type="button"
          className={'chip' + (showEnded ? ' on' : '')}
          aria-pressed={showEnded}
          onClick={() => setShowEnded((x) => !x)}
        >
          {t('animals.showExited')}
        </button>
      </div>
      {groveRows.length > 0 && (
        <div className="card pad0">
          <div className="muted small" style={{ padding: '10px 14px 0' }}>
            {t('crops.groves')}
          </div>
          <ul className="list">
            {groveRows.map((c) => {
              const unit = unitLabel(t, c.unit)
              return (
                <li key={c.target.row.id} className="clickable">
                  <RowBody onClick={() => nav(`/crops/${c.target.row.id}`)}>
                    <div className="grow">
                      <div className="title">
                        {c.name} {!c.active && <Pill tone="dim">{t('crops.felled')}</Pill>}
                      </div>
                      <div className="meta split">
                        <span className="meta-soft">
                          {cropTypeName(c.type, s.farm.language)}
                          {plotName(c.target.row.penId) && <i className="sep" />}
                          {plotName(c.target.row.penId)}
                        </span>
                        <i className="sep" />
                        <span className="meta-hard">
                          {c.palms} {t('crops.palms').toLowerCase()}
                          <i className="sep" />
                          {c.yieldPerPalmYear !== undefined
                            ? `${num(c.yieldPerPalmYear)} ${unit}`
                            : t('crops.notBearing')}
                        </span>
                      </div>
                    </div>
                    {isOwner && (
                      <div className="amt">
                        <Money v={c.profit} sign />
                      </div>
                    )}
                  </RowBody>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {rows.length === 0 && groveRows.length === 0 ? (
        <Empty text={seasons.length === 0 ? t('crops.empty') : t('common.empty')} />
      ) : rows.length === 0 ? null : (
        <div className="card pad0">
          <ul className="list">
            {rows.map((c) => {
              const unit = unitLabel(t, c.unit)
              return (
                <li key={c.lot.id} className="clickable">
                  <RowBody onClick={() => nav(`/crops/${c.lot.id}`)}>
                    <div className="grow">
                      <div className="title">
                        {c.lot.name} {!c.active && <Pill tone="dim">{t('crops.ended')}</Pill>}
                      </div>
                      <div className="meta split">
                        <span className="meta-soft">
                          {cropTypeName(c.type, s.farm.language)}
                          {plotName(c.lot.penId) && <i className="sep" />}
                          {plotName(c.lot.penId)}
                        </span>
                        <i className="sep" />
                        <span className="meta-hard">
                          {c.days} {t('common.daysShort')}
                          <i className="sep" />
                          {c.harvestedQty > 0 ? `${num(c.harvestedQty)} ${unit}` : t('crops.growing')}
                        </span>
                      </div>
                    </div>
                    {isOwner && (
                      <div className="amt">
                        <Money v={c.profit} sign />
                      </div>
                    )}
                  </RowBody>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {isOwner && (
        <div className="btn-row">
          <button className="btn primary" onClick={() => nav('/crops/new')}>
            {t('crops.addLot')}
          </button>
          <button className="btn" onClick={() => nav('/crops/grove/new')}>
            {t('crops.addGrove')}
          </button>
        </div>
      )}
    </div>
  )
}
