import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { db } from '../db/db'
import { DEFAULT_SPECIES_WEIGHTS, type Language } from '../db/types'
import { setLanguage } from '../i18n'
import { useToast } from '../hooks/useToast'
import { GrowthCurvesCard } from '../components/GrowthCurves'

const SPECIES = Object.keys(DEFAULT_SPECIES_WEIGHTS)

export default function Settings({ s }: PageProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [name, setName] = useState(s.farm.name)
  const [currency, setCurrency] = useState(s.farm.currency)
  const [language, setLang] = useState<Language>(s.farm.language)
  const [weights, setWeights] = useState<Record<string, string>>(Object.fromEntries(SPECIES.map((k) => [k, String(s.farm.speciesWeights[k] ?? DEFAULT_SPECIES_WEIGHTS[k])])))
  const save = async () => {
    const speciesWeights: Record<string, number> = {}
    for (const k of SPECIES) { const v = parseFloat(weights[k]); speciesWeights[k] = v > 0 ? v : DEFAULT_SPECIES_WEIGHTS[k] }
    await db.farms.update(s.farm.id, { name: name.trim() || s.farm.name, currency, language, speciesWeights })
    setLanguage(language)
    toast(t('settings.saved'))
  }
  return (
    <div className="page stack">
      <PageHead title={t('settings.title')} back />
      <Field label={t('settings.farmName')}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="field-row">
        <Field label={t('settings.language')}><Select value={language} onChange={(e) => setLang(e.target.value as Language)} options={[{ value: 'en', label: t('settings.english') }, { value: 'ta', label: t('settings.tamil') }]} /></Field>
        <Field label={t('settings.currency')}><Select value={currency} onChange={(e) => setCurrency(e.target.value)} options={['INR', 'LKR', 'USD', 'EUR', 'GBP', 'AED'].map((c) => ({ value: c, label: c }))} /></Field>
      </div>
      <div className="card">
        <h2>{t('settings.weights')}</h2>
        <p className="muted small" style={{ marginTop: 0 }}>{t('settings.weightsHint')}</p>
        <div className="field-row">
          {SPECIES.map((k) => (
            <Field key={k} label={t(`species.${k}`)}><NumberInput value={weights[k]} onChange={(e) => setWeights({ ...weights, [k]: e.target.value })} /></Field>
          ))}
        </div>
      </div>
      <button className="btn primary block" onClick={save}>{t('common.save')}</button>
      <GrowthCurvesCard s={s} />
    </div>
  )
}
