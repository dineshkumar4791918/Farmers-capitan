import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Field, Input, PageHead, Pill } from '../components/ui'
import { autoBackupEnabled, setAutoBackup } from '../cloud/config'
import { sendOtp, signOut, supabaseCloudApi, verifyOtp } from '../cloud/supabase'
import { rememberSeen } from '../cloud/sync'
import { importBackup, markBackedUp } from '../db/backup'
import { cloudConflict, lastCloudUpload, uploadNow, type CloudState } from '../hooks/useCloud'
import { useToast } from '../hooks/useToast'
import type { CloudFarm } from '../cloud/api'

export default function Cloud({ s, cloud }: PageProps & { cloud: CloudState }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [auto, setAuto] = useState(autoBackupEnabled())
  const [farms, setFarms] = useState<Omit<CloudFarm, 'data'>[]>([])
  const [conflict, setConflictState] = useState(cloudConflict())
  const [last, setLast] = useState(lastCloudUpload())
  const signedIn = cloud.configured && !!cloud.session

  const refresh = async () => { try { setFarms(await supabaseCloudApi.listFarms()) } catch { /* offline */ } }
  useEffect(() => { if (signedIn) void refresh() }, [signedIn])

  if (!cloud.configured) {
    return <div className="page stack"><PageHead title={t('cloud.title')} back /><div className="banner warn">{t('cloud.notConfigured')}</div></div>
  }

  const send = async () => {
    setBusy(true)
    try { await sendOtp(email.trim()); setSent(true); toast(t('cloud.codeSent')) } catch { toast(t('cloud.failed')) } finally { setBusy(false) }
  }
  const verify = async () => {
    setBusy(true)
    try { await verifyOtp(email.trim(), code.trim()) } catch { toast(t('cloud.invalidCode')) } finally { setBusy(false) }
  }
  const doUpload = async (force = false) => {
    setBusy(true)
    const r = await uploadNow(s, force)
    setBusy(false)
    setConflictState(cloudConflict()); setLast(lastCloudUpload())
    if (r === 'uploaded') { toast(t('cloud.uploaded')); void refresh() }
    else if (r === 'offline') toast(t('cloud.offline'))
    else if (r === 'error') toast(t('cloud.failed'))
  }
  const download = async (farmId: string) => {
    if (!confirm(t('cloud.openWarning'))) return
    setBusy(true)
    try {
      const row = await supabaseCloudApi.getFarm(farmId)
      if (!row?.data) throw new Error('missing')
      await importBackup(row.data)
      rememberSeen(farmId, row.updatedAt)
      localStorage.removeItem('fc:cloudConflict')
      markBackedUp()
      setConflictState(false)
      toast(t('backup.restored'))
    } catch { toast(t('cloud.failed')) } finally { setBusy(false) }
  }
  const remove = async (farmId: string) => {
    if (!confirm(t('common.confirm'))) return
    try { await supabaseCloudApi.deleteFarm(farmId); rememberSeen(farmId, null); void refresh() } catch { toast(t('cloud.failed')) }
  }

  return (
    <div className="page stack">
      <PageHead title={t('cloud.title')} back />
      {!cloud.ready ? null : !signedIn ? (
        <div className="card">
          <p className="muted small" style={{ marginTop: 0 }}>{t('cloud.intro')}</p>
          <Field label={t('cloud.email')}><Input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} /></Field>
          {!sent ? (
            <button className="btn primary block" disabled={busy || !/.+@.+\..+/.test(email)} onClick={send}>{t('cloud.sendCode')}</button>
          ) : (
            <>
              <Field label={t('cloud.code')}><Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></Field>
              <div className="btn-row">
                <button className="btn" onClick={() => { setSent(false); setCode('') }}>{t('common.back')}</button>
                <button className="btn primary" disabled={busy || code.trim().length < 6} onClick={verify}>{t('cloud.verify')}</button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="card">
            <div className="row between">
              <div className="grow"><div className="muted small">{t('cloud.signedInAs')}</div><div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{cloud.session?.user.email}</div></div>
              <button className="btn" onClick={() => signOut()}>{t('cloud.signOut')}</button>
            </div>
          </div>

          {conflict && (
            <div className="card" style={{ borderColor: 'var(--red)' }}>
              <h2 style={{ color: 'var(--red)' }}>{t('cloud.conflictTitle')}</h2>
              <p className="muted small">{t('cloud.conflictBody')}</p>
              <div className="btn-row">
                <button className="btn primary" disabled={busy} onClick={() => download(s.farm.id)}>{t('cloud.download')}</button>
                <button className="btn danger" disabled={busy} onClick={() => doUpload(true)}>{t('cloud.overwrite')}</button>
              </div>
            </div>
          )}

          <div className="card">
            <div className="muted small">{t('cloud.lastUpload')}: {last ? new Date(last).toLocaleString() : t('cloud.never')}</div>
            <label className="row" style={{ margin: '10px 0' }}>
              <input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); setAutoBackup(e.target.checked) }} /> {t('cloud.auto')}
            </label>
            <button className="btn primary block" disabled={busy} onClick={() => doUpload(false)}>{busy ? t('cloud.uploading') : t('cloud.upload')}</button>
          </div>

          <div className="card pad0">
            <div className="muted small" style={{ padding: '10px 14px 0' }}>{t('cloud.farms')}</div>
            {farms.length === 0 ? <div className="empty">{t('common.empty')}</div> : (
              <ul className="list">
                {farms.map((fm) => (
                  <li key={fm.farmId}>
                    <div className="grow">
                      <div className="title">{fm.name} {fm.farmId === s.farm.id && <Pill tone="ok">{t('cloud.thisFarm')}</Pill>}</div>
                      <div className="meta">{new Date(fm.updatedAt).toLocaleString()}</div>
                    </div>
                    <button className="btn" style={{ minHeight: 36 }} disabled={busy} onClick={() => download(fm.farmId)}>{t('cloud.openFarm')}</button>
                    <button className="btn ghost" style={{ minHeight: 36, color: 'var(--red)' }} disabled={busy} onClick={() => remove(fm.farmId)}>✕</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
