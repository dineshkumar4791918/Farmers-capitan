import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { cropSeasons, cropTypeName } from '../calc/crop'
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
  const seasons = useMemo(() => cropSeasons(s, f.targets), [s, f])
  const rows = seasons.filter((c) => showEnded || c.active)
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
      {rows.length === 0 ? (
        <Empty text={seasons.length === 0 ? t('crops.empty') : t('common.empty')} />
      ) : (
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
        <button className="fab" aria-label={t('crops.addLot')} onClick={() => nav('/crops/new')}>
          +
        </button>
      )}
    </div>
  )
}
