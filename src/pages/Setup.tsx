import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { createFarm } from '../db/farm'
import { seedCropTypes } from '../db/cropTypes'
import { KEEPS, type Keeps, type Language } from '../db/types'
import { ChoiceField, Field, Input, Select } from '../components/ui'
import { savedLanguage, setLanguage } from '../i18n'
import { markWalkthroughPending } from '../components/Walkthrough'
import { Link } from 'react-router-dom'
import { isCloudConfigured } from '../cloud/config'

/**
 * Step two of the welcome (backlog item 13): the only two things the app cannot guess, the farm
 * name and the currency, reached by "start my farm" on the welcome screen.
 *
 * The language field stays here even though the first-run dialog already asked. A farmer who
 * tapped the wrong script on that dialog needs a way back that is on the path they are already
 * walking, not buried in Settings behind a screen they cannot read.
 *
 * The third question is what the farm keeps (item 15). It is here rather than in Settings
 * because it decides which tabs the app opens with, and a farmer who grows groundnut should not
 * have to find a goat app first and correct it afterwards. Choosing crops seeds the built-in
 * crop types, which is what puts a crop on the planting form the moment they need one.
 *
 * `onBack` returns to the welcome. Nothing is written until Start, so leaving costs nothing.
 */
export default function Setup({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState('INR')
  const [keeps, setKeeps] = useState<Keeps>('animals')
  const [makesProducts, setMakesProducts] = useState(false)
  // Pre-set from the first-run chooser (or a language chosen earlier), so this field and the
  // language the screen is written in never disagree.
  const [language, setLang] = useState<Language>(savedLanguage)
  const [busy, setBusy] = useState(false)

  const start = async () => {
    if (!name.trim()) return
    setBusy(true)
    markWalkthroughPending()
    const r = await createFarm(db, { name, currency, language, keeps, makesProducts })
    if (r.ok && keeps !== 'animals') await seedCropTypes(db, r.id)
  }

  return (
    <div className="page setup">
      {/* The chevron is decoration; the aria-label keeps the accessible name exactly "Back" so a
          reader, and the browser test, hear the word and not the punctuation. */}
      <button type="button" className="btn ghost setup-back" aria-label={t('common.back')} onClick={onBack}>
        <span aria-hidden="true">‹</span> {t('common.back')}
      </button>
      <div className="stack">
        <h1>{t('setup.title')}</h1>
        <p className="muted">{t('setup.intro')}</p>
        <Field label={t('setup.farmName')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <ChoiceField
          label={t('setup.language')}
          value={language}
          onChange={(l: Language) => {
            setLang(l)
            setLanguage(l)
          }}
          options={[
            { value: 'en', label: t('settings.english') },
            { value: 'ta', label: t('settings.tamil') },
          ]}
        />
        <ChoiceField
          label={t('crops.keeps')}
          hint={t('crops.keepsHint')}
          value={keeps}
          onChange={setKeeps}
          options={KEEPS.map((k) => ({
            value: k,
            label: t(k === 'animals' ? 'crops.keepsAnimals' : k === 'crops' ? 'crops.keepsCrops' : 'crops.keepsBoth'),
            icon: k === 'animals' ? '/icons/goat.svg' : k === 'crops' ? '/icons/paddy.svg' : '/icons/cow.svg',
          }))}
        />
        <div>
          <label className="check">
            <input type="checkbox" checked={makesProducts} onChange={(e) => setMakesProducts(e.target.checked)} />
            <span>{t('products.makes')}</span>
          </label>
          <div className="muted small">{t('products.makesHint')}</div>
        </div>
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
        {isCloudConfigured() && (
          <Link to="/more/cloud" className="btn block">
            {t('sync.signInExisting')}
          </Link>
        )}
      </div>
    </div>
  )
}
