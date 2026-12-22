import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { ChoiceField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { db } from '../db/db'
import {
  DEFAULT_SPECIES_WEIGHTS,
  KEEPS,
  keepsAnimals,
  keepsCrops,
  type Keeps,
  type Language,
  type Species,
} from '../db/types'
import { setLanguage } from '../i18n'
import { useToast } from '../hooks/useToast'
import { GrowthCurvesCard } from '../components/GrowthCurves'
import { HealthSchedulesCard } from '../components/HealthSchedules'
import { CropTypesCard } from '../components/CropTypes'
import { seedCropTypes } from '../db/cropTypes'
import { isRateStale, marketRateFor, rateAge, SELL_SPECIES } from '../calc/sellSignal'
import { dateShort, fromPaise, toPaise } from '../lib/format'
import { OwnerOnly } from '../components/OwnerOnly'
import { saveFarmSettings } from '../db/farm'
import { useRole } from '../sync/role'
import { savedTheme, setTheme, THEMES, type Theme } from '../lib/theme'

const SPECIES = Object.keys(DEFAULT_SPECIES_WEIGHTS) as Species[]

export default function Settings({ s }: PageProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const role = useRole() // a worker may only change the language (item 7)
  const [name, setName] = useState(s.farm.name)
  const [note, setNote] = useState(s.farm.note ?? '')
  const [currency, setCurrency] = useState(s.farm.currency)
  const [language, setLang] = useState<Language>(s.farm.language)
  const [keeps, setKeeps] = useState<Keeps>(s.farm.keeps ?? 'animals')
  const [makesProducts, setMakesProducts] = useState(s.farm.makesProducts === true)
  // Light or dark is this phone's choice, applied as it is picked, never synced (docs/REDESIGN.md).
  const [theme, setThemeState] = useState<Theme>(savedTheme)
  const [weights, setWeights] = useState<Record<string, string>>(
    Object.fromEntries(SPECIES.map((k) => [k, String(s.farm.speciesWeights[k] ?? DEFAULT_SPECIES_WEIGHTS[k])])),
  )
  const [rates, setRates] = useState<Record<string, string>>(
    Object.fromEntries(SELL_SPECIES.map((k) => [k, fromPaise(marketRateFor(s.farm, k)?.perKgLive)])),
  )
  const save = async () => {
    const speciesWeights: Record<string, number> = {}
    for (const k of SPECIES) {
      const v = parseFloat(weights[k])
      speciesWeights[k] = v > 0 ? v : DEFAULT_SPECIES_WEIGHTS[k]
    }
    // Market rates: a changed value is stamped with today's date; an unchanged one keeps its date.
    const marketRates = { ...(s.farm.marketRates ?? {}) }
    for (const k of SELL_SPECIES) {
      const v = toPaise(rates[k])
      if (v > 0 && v !== marketRates[k]?.perKgLive) marketRates[k] = { perKgLive: v, enteredOn: s.today }
      else if (v <= 0) delete marketRates[k]
    }
    await saveFarmSettings(db, role, s.farm.id, {
      name: name.trim() || s.farm.name,
      currency,
      language,
      speciesWeights,
      marketRates,
      keeps,
      // Off is stored as absent, so a farm that never made anything is written as before.
      makesProducts: makesProducts || undefined,
      note: note.trim() || undefined,
    })
    // Switching crops on for the first time puts the built-in crops on the farm, so the planting
    // form has something to offer. It happens once: a crop deleted stays deleted (db/cropTypes.ts).
    const seeded = role === 'owner' && keepsCrops({ keeps }) ? await seedCropTypes(db, s.farm.id) : 0
    setLanguage(language)
    toast(seeded > 0 ? t('settings.keepsSaved') : t('settings.saved'))
  }
  return (
    <div className="page stack">
      <PageHead title={t('settings.title')} back />
      <OwnerOnly
        fallback={
          <p className="hint" style={{ margin: 0 }}>
            {t('fixes.settingsWorker')}
          </p>
        }
      >
        <Field label={t('settings.farmName')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </OwnerOnly>
      <div className="field-row">
        <ChoiceField
          label={t('settings.language')}
          value={language}
          onChange={(l: Language) => setLang(l)}
          options={[
            { value: 'en', label: t('settings.english') },
            { value: 'ta', label: t('settings.tamil') },
          ]}
        />
        <OwnerOnly>
          <Field label={t('settings.currency')}>
            <Select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              options={['INR', 'LKR', 'USD', 'EUR', 'GBP', 'AED'].map((c) => ({ value: c, label: c }))}
            />
          </Field>
        </OwnerOnly>
      </div>
      <Field label={t('settings.appearance')} hint={t('settings.appearanceHint')}>
        <Select
          value={theme}
          onChange={(e) => {
            const v = e.target.value as Theme
            setThemeState(v)
            setTheme(v)
          }}
          options={THEMES.map((k) => ({
            value: k,
            label: t(
              k === 'system' ? 'settings.themeSystem' : k === 'light' ? 'settings.themeLight' : 'settings.themeDark',
            ),
          }))}
        />
      </Field>
      <OwnerOnly>
        <Field label={t('settings.note')} hint={t('settings.noteHint')}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </Field>
      </OwnerOnly>
      <OwnerOnly>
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
      </OwnerOnly>
      <OwnerOnly>
        <div>
          <label className="check">
            <input type="checkbox" checked={makesProducts} onChange={(e) => setMakesProducts(e.target.checked)} />
            <span>{t('products.makes')}</span>
          </label>
          <div className="muted small">{t('products.makesHint')}</div>
        </div>
      </OwnerOnly>
      <OwnerOnly>
        {keepsAnimals(s.farm) && (
          <div className="card">
            <h2>{t('settings.weights')}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              {t('settings.weightsHint')}
            </p>
            <div className="field-row">
              {SPECIES.map((k) => (
                <Field key={k} label={t(`species.${k}`)}>
                  <NumberInput value={weights[k]} onChange={(e) => setWeights({ ...weights, [k]: e.target.value })} />
                </Field>
              ))}
            </div>
          </div>
        )}
      </OwnerOnly>
      <OwnerOnly>
        {keepsAnimals(s.farm) && (
          <div className="card">
            <h2>{t('sell.settingsTitle')}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              {t('sell.settingsHint')}
            </p>
            <div className="field-row">
              {SELL_SPECIES.map((k) => {
                const r = marketRateFor(s.farm, k)
                const hint = r
                  ? `${t('sell.entered')} ${dateShort(r.enteredOn)} · ${rateAge(r, s.today)} ${t('sell.daysOld')}${isRateStale(r, s.today) ? ` · ${t('sell.stale')}` : ''}`
                  : t('sell.notSet')
                return (
                  <Field key={k} label={`${t(`species.${k}`)} (${currency}/kg)`} hint={hint}>
                    <NumberInput value={rates[k]} onChange={(e) => setRates({ ...rates, [k]: e.target.value })} />
                  </Field>
                )
              })}
            </div>
          </div>
        )}
      </OwnerOnly>
      <button className="btn primary block" onClick={save}>
        {t('common.save')}
      </button>
      <OwnerOnly>{keepsAnimals(s.farm) && <GrowthCurvesCard s={s} />}</OwnerOnly>
      <OwnerOnly>{keepsAnimals(s.farm) && <HealthSchedulesCard s={s} />}</OwnerOnly>
      <OwnerOnly>{keepsCrops(s.farm) && <CropTypesCard s={s} />}</OwnerOnly>
    </div>
  )
}
