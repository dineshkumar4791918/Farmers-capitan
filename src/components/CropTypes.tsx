import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { cropTypeName } from '../calc/crop'
import type { CropType } from '../db/types'
import type { Translate } from '../i18n'
import { unitLabel } from '../lib/units'

/** One line under a crop's name: what it is and how its calendar reads. */
export function describeCropType(c: CropType, t: Translate): string {
  const rows = c.schedules ?? []
  const calendar =
    rows.length === 0
      ? t('crops.planEmpty')
      : rows
          .map((r) =>
            r.repeatDays
              ? `${r.name} ${t('schedule.every', { n: r.repeatDays })}`
              : `${r.name} ${t('schedule.firstAt', { n: r.firstDueDays })}`,
          )
          .join(' · ')
  return `${t(`crops.${c.shape}`)} · ${unitLabel(t, c.unit)} · ${calendar}`
}

/**
 * Settings card: the crops the farm grows (item 15), with add and edit. The editor is a
 * full-screen page (item 12: name, Tamil name, shape, unit, stages and a calendar), and Delete
 * lives on it. Shown only on a farm that keeps crops.
 */
export function CropTypesCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const types = [...s.cropTypes].sort((a, b) =>
    cropTypeName(a, s.farm.language).localeCompare(cropTypeName(b, s.farm.language)),
  )
  return (
    <div className="card pad0 crop-types-card">
      <div style={{ padding: '14px 14px 0' }}>
        <h2>{t('crops.types')}</h2>
        <p className="muted small" style={{ margin: '0 0 6px' }}>
          {t('crops.typesHint')}
        </p>
      </div>
      {types.length === 0 && (
        <p className="muted small" style={{ padding: '0 14px 10px', margin: 0 }}>
          {t('crops.noTypes')}
        </p>
      )}
      <ul className="list">
        {types.map((c) => (
          <li key={c.id}>
            <div className="row between grow">
              <div className="grow">
                <div className="title">{cropTypeName(c, s.farm.language)}</div>
                <div className="meta">{describeCropType(c, t)}</div>
              </div>
              <button className="btn" style={{ minHeight: 36 }} onClick={() => nav(`/more/settings/crop/${c.id}`)}>
                {t('common.edit')}
              </button>
            </div>
          </li>
        ))}
        <li>
          <div className="btn-row grow">
            <button className="btn" onClick={() => nav('/more/settings/crop/new')}>
              {t('crops.addType')}
            </button>
          </div>
        </li>
      </ul>
    </div>
  )
}
