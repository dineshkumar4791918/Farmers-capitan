import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  dismissInstallHint,
  installHint,
  installHintDismissed,
  promptInstall,
  readInstallEnv,
  useInstallPrompt,
} from '../lib/install'

/**
 * Home card inviting installation. iOS in the browser: the Add to Home Screen steps and why
 * (only an installed app keeps its data). Android Chrome: an Install button once the browser
 * has offered `beforeinstallprompt`. Hidden once installed, or after the farmer hides it.
 */
export function InstallCard() {
  const { t } = useTranslation()
  const [dismissed, setDismissed] = useState(installHintDismissed)
  const prompt = useInstallPrompt()
  const hint = useMemo(() => installHint(readInstallEnv()), [])
  if (dismissed || (hint !== 'ios' && !prompt)) return null
  const hide = () => {
    dismissInstallHint()
    setDismissed(true)
  }
  return (
    <div className="card install-card" role="note">
      <div className="row between">
        <h2>{t('ready.installTitle')}</h2>
        <button type="button" className="btn ghost" aria-label={t('ready.dismiss')} onClick={hide}>
          ✕
        </button>
      </div>
      <p className="muted">{hint === 'ios' ? t('ready.iosHint') : t('ready.installHint')}</p>
      {hint !== 'ios' && prompt && (
        <button type="button" className="btn primary block" onClick={() => void promptInstall()}>
          {t('ready.install')}
        </button>
      )}
    </div>
  )
}
