import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { cropSeasons, cropTypeName, type CropSeason } from '../calc/crop'
import { standingYears } from '../calc/standing'
import { unitLabel } from '../lib/units'
import { FarmSwitch, Money, PageHead, Pill, RowBody } from '../components/ui'
import { num } from '../lib/format'
import { useIsOwner } from '../sync/role'
import { CropIcon } from '../components/SpeciesIcon'
import { OwnerNote } from '../components/NoteCard'
import { SyncMark } from '../components/SyncMark'
import { useOpenFirst } from '../hooks/useOpenFirst'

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
  const { pathname } = useLocation()
  const isOwner = useIsOwner()
  const [showEnded, setShowEnded] = useState(false)
  // Groves, seasons and fodder on one screen in three groups (docs/REDESIGN.md), because to a
  // farmer they are all "my crops"; what differs is the figure each row carries — a season's
  // total, a grove's year (items 15, 16, 17).
  const seasons = useMemo(() => cropSeasons(s, f.targets), [s, f])
  const standing = useMemo(() => standingYears(s, f.targets).filter((y) => y.target.type === 'batch'), [s, f])
  const groveRows = standing.filter((c) => showEnded || c.active)
  const seasonRows = seasons.filter((c) => (showEnded || c.active) && c.type?.shape !== 'fodder')
  const fodderRows = seasons.filter((c) => (showEnded || c.active) && c.type?.shape === 'fodder')
  const plotName = (id?: string) => s.pens.find((p) => p.id === id)?.name
  const nothing = groveRows.length + seasonRows.length + fodderRows.length === 0

  // The first row on screen, in the order the three groups are drawn.
  const firstId = groveRows[0]?.target.row.id ?? (seasonRows[0] ?? fodderRows[0])?.lot.id
  useOpenFirst('/crops', firstId && `/crops/${firstId}`)

  const seasonRow = (c: CropSeason) => {
    const unit = unitLabel(t, c.unit)
    return (
      <li key={c.lot.id} className="clickable">
        <RowBody current={pathname === `/crops/${c.lot.id}`} onClick={() => nav(`/crops/${c.lot.id}`)}>
          <CropIcon type={c.type} done={!c.active} />
          <div className="grow">
            <div className="title">
              {c.lot.name}
              {!c.active && <Pill tone="dim">{t('crops.ended')}</Pill>}
              <SyncMark row={c.lot} />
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
  }

  return (
    <div className="page stack">
      <PageHead title={t('crops.title')} />
      {s.farm.keeps === 'both' && <FarmSwitch on="crops" />}
      <OwnerNote farm={s.farm} />
      {seasons.length + standing.length > 0 && (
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
      )}
      {groveRows.length > 0 && (
        <div className="card pad0">
          <div className="section-label">{t('crops.groves')}</div>
          <ul className="list">
            {groveRows.map((c) => {
              const unit = unitLabel(t, c.unit)
              return (
                <li key={c.target.row.id} className="clickable">
                  <RowBody
                    current={pathname === `/crops/${c.target.row.id}`}
                    onClick={() => nav(`/crops/${c.target.row.id}`)}
                  >
                    <CropIcon type={c.type} done={!c.active} />
                    <div className="grow">
                      <div className="title">
                        {c.name}
                        {!c.active && <Pill tone="dim">{t('crops.felled')}</Pill>}
                        <SyncMark row={c.target.row} />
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
      {seasonRows.length > 0 && (
        <div className="card pad0">
          <div className="section-label">{t('crops.seasons')}</div>
          <ul className="list">{seasonRows.map(seasonRow)}</ul>
        </div>
      )}
      {fodderRows.length > 0 && (
        <div className="card pad0">
          <div className="section-label">{t('crops.fodderGroup')}</div>
          <ul className="list">{fodderRows.map(seasonRow)}</ul>
        </div>
      )}
      {nothing && (
        <div className="card empty-card">
          <div className="trio" aria-hidden="true">
            {['paddy', 'coconut', 'banana'].map((n) => (
              <span key={n} className="tile-icon">
                <img src={`/icons/${n}.svg`} alt="" width={32} height={32} />
              </span>
            ))}
          </div>
          <h2>{t('crops.emptyTitle')}</h2>
          <p>{seasons.length + standing.length === 0 ? t('crops.empty') : t('common.empty')}</p>
          {isOwner && seasons.length + standing.length === 0 && (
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
      )}
      {isOwner && !nothing && (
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
