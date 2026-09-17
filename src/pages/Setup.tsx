import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { createFarm } from '../db/farm'
import type { Language } from '../db/types'
import { Field, Input, Select } from '../components/ui'
import { savedLanguage, setLanguage } from '../i18n'
import { DemoStart } from '../components/Demo'
import { markWalkthroughPending } from '../components/Walkthrough'
import { Link } from 'react-router-dom'
import { isCloudConfigured } from '../cloud/config'

export default function Setup() {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState('INR')
  // Pre-set from the first-run chooser (or a language chosen earlier), so this field and the
  // language the screen is written in never disagree.
  const [language, setLang] = useState<Language>(savedLanguage)
  const [busy, setBusy] = useState(false)

  const start = async () => {
    if (!name.trim()) return
    setBusy(true)
    markWalkthroughPending()
    await createFarm(db, { name, currency, language })
  }

  return (
    <div className="page" style={{ paddingTop: 40 }}>
      <div className="stack">
        <img src="/icon.svg" alt="" width={64} height={64} />
        <h1>{t('setup.title')}</h1>
        <p className="muted">{t('setup.intro')}</p>
        <Field label={t('setup.farmName')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label={t('setup.language')}>
          <Select
            value={language}
            onChange={(e) => {
              const l = e.target.value as Language
              setLang(l)
              setLanguage(l)
            }}
            options={[
              { value: 'en', label: t('settings.english') },
              { value: 'ta', label: t('settings.tamil') },
            ]}
          />
        </Field>
        <Field label={t('setup.currency')}>
          <Select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            options={['INR', 'LKR', 'USD', 'EUR', 'GBP', 'AED'].map((c) => ({ value: c, label: c }))}
          />
        </Field>
        <button className="btn primary block big" disabled={!name.trim() || busy} onClick={start}>
          {t('setup.start')}
        </button>
        <DemoStart disabled={busy} />
        {isCloudConfigured() && (
          <Link to="/more/cloud" className="btn block">
            {t('sync.signInExisting')}
          </Link>
        )}
      </div>
    </div>
  )
}
