import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { Field, Input, PageHead } from '../components/ui'
import { rememberSeen } from '../cloud/sync'
import { clearLocalPrefs, wipeAllTables } from '../db/wipe'
import type { CloudState } from '../hooks/useCloud'
import { useToast } from '../hooks/useToast'
import { savedLanguage, setLanguage } from '../i18n'

export default function Privacy({ s, cloud }: PageProps & { cloud: CloudState }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const word = t('onboard.deleteWord')
  const signedIn = cloud.configured && !!cloud.session

  const askDelete = () => { if (confirm(t('onboard.deleteAllConfirm'))) { setTyped(''); setConfirming(true) } }
  const deleteAll = async () => {
    if (typed.trim() !== word) return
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
      const m = await import('../cloud/supabase')
      await m.supabaseCloudApi.deleteFarm(s.farm.id)
      rememberSeen(s.farm.id, null)
      await m.signOut()
      toast(t('onboard.deleted'))
    } catch { toast(t('cloud.failed')) } finally { setBusy(false) }
  }

  return (
    <div className="page stack">
      <PageHead title={t('onboard.privacy')} back />
      <div className="card prose">
        <p>{t('onboard.p1')}</p>
        <p>{t('onboard.p2')}</p>
        <p>{t('onboard.p3')}</p>
        <p>{t('onboard.p4')}</p>
      </div>

      <div className="card">
        <h2>{t('onboard.deleteAll')}</h2>
        <p className="muted small" style={{ marginTop: 0 }}>{t('onboard.deleteAllHint')}</p>
        {!confirming ? (
          <button type="button" className="btn danger block" disabled={busy} onClick={askDelete}>{t('onboard.deleteAll')}</button>
        ) : (
          <>
            <Field label={t('onboard.typeDelete', { word })}>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoCapitalize="characters" autoComplete="off" />
            </Field>
            <div className="btn-row">
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>{t('common.cancel')}</button>
              <button type="button" className="btn danger" disabled={busy || typed.trim() !== word} onClick={deleteAll}>{t('common.delete')}</button>
            </div>
          </>
        )}
      </div>

      {signedIn && (
        <div className="card">
          <h2>{t('onboard.deleteCloud')}</h2>
          <p className="muted small" style={{ marginTop: 0 }}>{t('onboard.deleteCloudHint')}</p>
          <button type="button" className="btn danger block" disabled={busy} onClick={deleteCloud}>{t('onboard.deleteCloud')}</button>
        </div>
      )}
    </div>
  )
}
