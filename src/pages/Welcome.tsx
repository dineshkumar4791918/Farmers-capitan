import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DemoStart } from '../components/Demo'
import Setup from './Setup'

/**
 * The first screen a farmer handed the link sees (backlog item 13).
 *
 * It asks for nothing: the name, the icon, one line saying what the app gives back, and two
 * ways in — start my farm, or try the demo. The farm name and currency are a second step, so
 * nobody has to answer a question before they have seen what they are answering it for.
 *
 * The language dialog (src/components/LanguageChoice.tsx) runs before this on a phone that has
 * never chosen, so this screen is already in the reader's language when it appears. Nothing
 * about the cloud, sync or accounts belongs here; the one link for someone who already has a
 * farm in an account lives on the second step, beside the form it belongs with.
 *
 * The step lives in state rather than the URL: the no-farm branch in App renders this component
 * for every path except /more/cloud, so there is no router here to hold it.
 */
export default function Welcome() {
  const { t } = useTranslation()
  const [step, setStep] = useState<'welcome' | 'farm'>('welcome')

  if (step === 'farm') return <Setup onBack={() => setStep('welcome')} />

  return (
    <div className="page welcome dark">
      <div className="welcome-card">
        <img src="/icon.svg" alt="" width={88} height={88} />
        <h1>{t('app.name')}</h1>
        <p className="welcome-line">{t('setup.tagline')}</p>
        <button type="button" className="btn primary block big" onClick={() => setStep('farm')}>
          {t('setup.startMine')}
        </button>
        <DemoStart />
        <p className="muted small" style={{ margin: 0 }}>
          {t('onboard.demoHint')}
        </p>
      </div>
    </div>
  )
}
