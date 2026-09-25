import { useState } from 'react'
import { Glyph } from '../components/glyphs'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { PageHead } from '../components/ui'
import { exportBackup, importBackup, lastBackupAt, markBackedUp, type BackupFile } from '../db/backup'
import { useToast } from '../hooks/useToast'

export default function Backup({ s }: PageProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [last, setLast] = useState(lastBackupAt())
  const [busy, setBusy] = useState(false)

  const doExport = async () => {
    setBusy(true)
    try {
      const data = await exportBackup()
      const json = JSON.stringify(data)
      const fname = `farmers-captain-${s.farm.name.replace(/\s+/g, '-')}-${s.today}.json`
      const file = new File([json], fname, { type: 'application/json' })
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: fname })
      } else {
        const url = URL.createObjectURL(file)
        const a = document.createElement('a')
        a.href = url
        a.download = fname
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 5000)
      }
      markBackedUp()
      setLast(lastBackupAt())
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast(t('backup.failed'))
    } finally {
      setBusy(false)
    }
  }

  const doImport = async (f: File | undefined) => {
    if (!f || !confirm(t('backup.warning'))) return
    setBusy(true)
    try {
      const parsed = JSON.parse(await f.text()) as BackupFile
      await importBackup(parsed)
      toast(t('backup.restored'))
    } catch {
      toast(t('backup.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page stack">
      <PageHead title={t('backup.title')} back />
      <div className="card">
        <div className="muted small">
          {t('backup.last')}: {last ? last.toLocaleString() : t('backup.never')}
        </div>
        <p className="muted small">{t('backup.hint')}</p>
        <button className="btn primary block big" disabled={busy} onClick={doExport}>
          <Glyph name="download" /> {t('backup.export')}
        </button>
      </div>
      <div className="card">
        <p className="muted small" style={{ marginTop: 0 }}>
          {t('backup.warning')}
        </p>
        <label className="btn block">
          <Glyph name="upload" /> {t('backup.import')}
          <input
            type="file"
            accept="application/json,.json"
            hidden
            disabled={busy}
            onChange={(e) => doImport(e.target.files?.[0])}
          />
        </label>
      </div>
    </div>
  )
}
