import { useTranslation } from 'react-i18next'
import { applyUpdate, useAppUpdate } from '../lib/appUpdate'

/** "New version ready · Update": one line above every screen while a new service worker waits. The reload happens only on the tap. */
export function UpdateBanner() {
  const { t } = useTranslation()
  const { needRefresh, applying } = useAppUpdate()
  if (!needRefresh) return null
  return (
    <div className="update-bar" role="status">
      <div className="banner ok">
        <span className="grow">{t('ready.newVersion')}</span>
        <button type="button" className="btn primary" disabled={applying} onClick={() => void applyUpdate()}>
          {applying ? t('ready.updating') : t('ready.update')}
        </button>
      </div>
    </div>
  )
}
