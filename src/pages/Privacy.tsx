import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { Field, Input, PageHead } from '../components/ui'
import { deleteFarmEverywhere } from '../sync'
import { clearLocalPrefs, wipeAllTables } from '../db/wipe'
import type { CloudState } from '../hooks/useCloud'
import { useToast } from '../hooks/useToast'
import { savedLanguage, setLanguage } from '../i18n'
import { FEEDBACK_EMAIL } from '../lib/feedback'
import { crashReportsOn, setCrashReportsOn } from '../lib/crashReports'
import { useSyncState } from '../sync/useSync'

/** In-page link to one of the delete cards below (a hash href alone would fight the router's scroll reset). */
function Jump({ to, children }: { to: string; children: string }) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        e.preventDefault()
        document.getElementById(to)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }}
    >
      {children}
    </a>
  )
}

export default function Privacy({ cloud }: PageProps & { cloud: CloudState }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  // Read once at first render, like every other stored preference here, so the switch never
  // flashes into the wrong position on a phone that already chose.
  const [autoReport, setAutoReport] = useState(crashReportsOn)
  const linked = useSyncState()
  // One constant for both the prompt and the check, so the word the farmer is shown can never
  // drift from the word the button accepts. Tamil asks for a Tamil word; English still asks for
  // DELETE. Trimmed and case-folded: a keyboard that capitalises, or a trailing space from a
  // long-press, must not look like a refusal.
  const word = t('onboard.deleteWord')
  const confirmed = typed.trim().toLocaleUpperCase() === word.toLocaleUpperCase()
  const signedIn = cloud.configured && !!cloud.session

  const toggleAutoReport = (on: boolean) => {
    setCrashReportsOn(on)
    setAutoReport(on)
    toast(t(on ? 'ready.autoReportThanks' : 'ready.autoReportStopped'))
  }

  const askDelete = () => {
    if (confirm(t('onboard.deleteAllConfirm'))) {
      setTyped('')
      setConfirming(true)
    }
  }
  const deleteAll = async () => {
    if (!confirmed) return
    setBusy(true)
    const lang = savedLanguage()
    await wipeAllTables()
    clearLocalPrefs()
    setLanguage(lang) // keep the chosen language for the setup screen
    nav('/', { replace: true })
  }
  const deleteCloud = async () => {
    if (!confirm(t('onboard.deleteCloudConfirm'))) return
    setBusy(true)
    try {
      await deleteFarmEverywhere()
      const m = await import('../cloud/supabase')
      await m.signOut()
      toast(t('onboard.deleted'))
      nav('/', { replace: true })
    } catch {
      toast(t('cloud.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page stack privacy">
      <PageHead title={t('onboard.privacy')} back />

      <div className="card prose">
        <h2>{t('ready.onPhoneTitle')}</h2>
        <p>{t('ready.onPhone')}</p>
        <p>{t('onboard.p3')}</p>
        <p>{t('onboard.p4')}</p>
      </div>

      <div className="card prose">
        <h2>{t('ready.cloudTitle')}</h2>
        <p>{t('ready.cloud')}</p>
      </div>

      <div className="card prose">
        <h2>{t('ready.workerTitle')}</h2>
        <p>{t('ready.worker')}</p>
      </div>

      <div className="card prose">
        <h2>{t('ready.reportTitle')}</h2>
        <p>{t('ready.report', { email: FEEDBACK_EMAIL })}</p>
      </div>

      <div className="card prose" id="auto-report">
        <h2>{t('ready.autoReportTitle')}</h2>
        <p>{t('ready.autoReport')}</p>
        {linked ? (
          <button
            type="button"
            className={autoReport ? 'btn primary block' : 'btn block'}
            aria-pressed={autoReport}
            disabled={busy}
            onClick={() => toggleAutoReport(!autoReport)}
          >
            {autoReport ? t('common.on') : t('common.off')} · {t('ready.autoReportOn')}
          </button>
        ) : (
          <p className="muted small">
            {t('ready.autoReportNeedsCloud')} <Link to="/more/cloud">{t('sync.title')}</Link>
          </p>
        )}
      </div>

      <div className="card prose">
        <h2>{t('ready.deleteTitle')}</h2>
        <p>{t('ready.deleteText')}</p>
        <ul className="prose-links">
          <li>
            <Jump to="delete-phone">{t('onboard.deleteAll')}</Jump>
          </li>
          <li>
            {signedIn ? (
              <Jump to="delete-cloud">{t('onboard.deleteCloud')}</Jump>
            ) : (
              <span>
                {t('onboard.deleteCloud')}: {t('ready.cloudSignIn')} <Link to="/more/cloud">{t('sync.title')}</Link>
              </span>
            )}
          </li>
        </ul>
      </div>

      <div className="card prose">
        <h2>{t('ready.contactTitle')}</h2>
        <p>
          {t('ready.contact')} <a href={`mailto:${FEEDBACK_EMAIL}`}>{FEEDBACK_EMAIL}</a>
        </p>
      </div>

      <div className="card" id="delete-phone">
        <h2>{t('onboard.deleteAll')}</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          {t('onboard.deleteAllHint')}
        </p>
        {!confirming ? (
          <button type="button" className="btn danger block" disabled={busy} onClick={askDelete}>
            {t('onboard.deleteAll')}
          </button>
        ) : (
          <>
            <Field label={t('onboard.typeDelete', { word })}>
              <Input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoFocus
                autoCapitalize="characters"
                autoComplete="off"
              />
            </Field>
            <div className="btn-row">
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn danger" disabled={busy || !confirmed} onClick={deleteAll}>
                {t('common.delete')}
              </button>
            </div>
          </>
        )}
      </div>

      {signedIn && (
        <div className="card" id="delete-cloud">
          <h2>{t('onboard.deleteCloud')}</h2>
          <p className="muted small" style={{ marginTop: 0 }}>
            {t('onboard.deleteCloudHint')}
          </p>
          <button type="button" className="btn danger block" disabled={busy} onClick={deleteCloud}>
            {t('onboard.deleteCloud')}
          </button>
        </div>
      )}
    </div>
  )
}
