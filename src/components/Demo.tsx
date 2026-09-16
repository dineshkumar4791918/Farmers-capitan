import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { todayISO } from '../calc/dates'
import { seedDemoFarm } from '../db/demo'
import { wipeAllTables } from '../db/wipe'
import { savedLanguage } from '../i18n'
import { markWalkthroughPending } from './Walkthrough'

/** "Try with a demo farm" on the Setup screen: seeds the sample farm and queues the guide. */
export function DemoStart({ disabled }: { disabled?: boolean }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    markWalkthroughPending()
    await seedDemoFarm(todayISO(), savedLanguage())
  }
  return (
    <div className="demo-start">
      <div className="or">
        <span>{t('onboard.or')}</span>
      </div>
      <button type="button" className="btn block big" disabled={disabled || busy} onClick={start}>
        {t('onboard.tryDemo')}
      </button>
      <p className="muted small" style={{ textAlign: 'center', margin: '8px 0 0' }}>
        {t('onboard.demoHint')}
      </p>
    </div>
  )
}

/** Home banner shown while the demo farm is loaded, with the way out. */
export function DemoBanner({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!s.farm.demo || hidden) return null
  const del = async () => {
    if (!confirm(t('onboard.deleteDemoConfirm'))) return
    setBusy(true)
    await wipeAllTables()
    nav('/', { replace: true })
  }
  return (
    <div className="banner info col">
      <div className="row between">
        <span className="grow">{t('onboard.demoBanner')}</span>
        <button type="button" className="btn ghost" aria-label={t('onboard.hide')} onClick={() => setHidden(true)}>
          ✕
        </button>
      </div>
      <button type="button" className="btn block" disabled={busy} onClick={del}>
        {t('onboard.deleteDemo')}
      </button>
    </div>
  )
}
