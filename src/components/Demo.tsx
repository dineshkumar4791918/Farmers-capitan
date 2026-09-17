import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { todayISO } from '../calc/dates'
import { seedDemoFarm } from '../db/demo'
import { wipeAllTables } from '../db/wipe'
import { savedLanguage } from '../i18n'
import { markWalkthroughPending } from './Walkthrough'

/**
 * "Try with a demo farm", the second of the two buttons on the welcome screen (item 13): seeds
 * the sample farm and queues the guide.
 *
 * It is a bare button now. The welcome asks for nothing and says one thing, so the "or" rule and
 * the paragraph describing the demo went with the form it used to sit under; what the demo holds
 * is on the screen a tap later, in the banner across the top of Home.
 *
 * The accessible name stays exactly "Try with a demo farm" and its Tamil twin: e2e/no-wrap.spec.ts
 * finds this button by name in both languages to seed the farm it measures.
 */
export function DemoStart() {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    markWalkthroughPending()
    await seedDemoFarm(todayISO(), savedLanguage())
  }
  return (
    <button type="button" className="btn block big demo-start" disabled={busy} onClick={start}>
      {t('onboard.tryDemo')}
    </button>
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
