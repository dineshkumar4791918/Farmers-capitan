import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { recordBirth, saveMating } from '../db/breedings'
import type { Snapshot } from '../calc/snapshot'
import type { Animal, Breeding } from '../db/types'
import { expectedDateFor, suggestKidTags, type NewbornSpec } from '../calc/breeding'
import { Field, Input, NumberInput, Select, Sheet } from './ui'
import { useToast } from '../hooks/useToast'
import { useBusy } from '../hooks/useBusy'
import { dateShort } from '../lib/format'

export function MatingSheet({ s, mother, onClose }: { s: Snapshot; mother: Animal; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [date, setDate] = useState(s.today)
  const [sireId, setSireId] = useState('')
  const [sireNote, setSireNote] = useState('')
  const [expected, setExpected] = useState(expectedDateFor(mother.species, s.today))
  const males = s.animals.filter((a) => a.sex === 'male' && a.status === 'active' && a.species === mother.species)
  const [busy, run] = useBusy()
  const save = () =>
    run(async () => {
      await saveMating(db, {
        farmId: s.farm.id,
        motherId: mother.id,
        sireId: sireId || undefined,
        sireNote: sireNote.trim() || undefined,
        matingDate: date,
        expectedDate: expected,
      })
      toast(t('log.saved'))
      onClose()
    })
  return (
    <Sheet open onClose={onClose} title={t('breeding.mating')}>
      <div className="field-row">
        <Field label={t('breeding.matingDate')}>
          <Input
            type="date"
            value={date}
            max={s.today}
            onChange={(e) => {
              setDate(e.target.value)
              setExpected(expectedDateFor(mother.species, e.target.value))
            }}
          />
        </Field>
        <Field label={t('breeding.expected')}>
          <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
      </div>
      {males.length > 0 && (
        <Field label={t('breeding.sire')}>
          <Select
            value={sireId}
            onChange={(e) => setSireId(e.target.value)}
            options={[{ value: '', label: t('common.none') }, ...males.map((m) => ({ value: m.id, label: m.tagNo }))]}
          />
        </Field>
      )}
      {!sireId && (
        <Field label={t('breeding.sireNote')}>
          <Input value={sireNote} onChange={(e) => setSireNote(e.target.value)} />
        </Field>
      )}
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" disabled={busy} onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </Sheet>
  )
}

export function BirthSheet({
  s,
  mother,
  breeding,
  onClose,
}: {
  s: Snapshot
  mother: Animal
  breeding?: Breeding
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [date, setDate] = useState(s.today)
  const [stillborn, setStillborn] = useState('0')
  const existing = new Set(s.animals.map((a) => a.tagNo.toLowerCase()))
  const [kids, setKids] = useState<NewbornSpec[]>(() =>
    suggestKidTags(mother.tagNo, 1, existing).map((tagNo) => ({ tagNo, sex: 'female' as const })),
  )
  const setCount = (n: number) => {
    if (n < 0 || n > 8) return
    if (n > kids.length) {
      const taken = new Set([...existing, ...kids.map((k) => k.tagNo.toLowerCase())])
      const more = suggestKidTags(mother.tagNo, n - kids.length, taken).map((tagNo) => ({
        tagNo,
        sex: 'female' as const,
      }))
      setKids([...kids, ...more])
    } else setKids(kids.slice(0, n))
  }
  const dup = kids.some(
    (k, i) =>
      !k.tagNo.trim() ||
      existing.has(k.tagNo.trim().toLowerCase()) ||
      kids.findIndex((o) => o.tagNo.trim().toLowerCase() === k.tagNo.trim().toLowerCase()) !== i,
  )
  const [busy, run] = useBusy()
  const save = () =>
    run(async () => {
      if (dup) return
      const r = await recordBirth(db, {
        mother,
        birthDate: date,
        kids,
        stillborn: parseInt(stillborn, 10) || 0,
        breeding,
      })
      if (!r.ok) return
      toast(t('log.saved'))
      onClose()
    })
  return (
    <Sheet open onClose={onClose} title={t('breeding.birth')}>
      {breeding?.expectedDate && (
        <p className="muted small" style={{ marginTop: 0 }}>
          {t('breeding.expected')}: {dateShort(breeding.expectedDate)}
        </p>
      )}
      <div className="field-row">
        <Field label={t('breeding.birthDate')}>
          <Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t('breeding.bornAlive')}>
          <NumberInput
            step="1"
            value={String(kids.length)}
            onChange={(e) => setCount(parseInt(e.target.value || '0', 10))}
          />
        </Field>
      </div>
      <Field label={t('breeding.stillborn')}>
        <NumberInput step="1" value={stillborn} onChange={(e) => setStillborn(e.target.value)} />
      </Field>
      {kids.length > 0 && <h3 style={{ marginBottom: 8 }}>{t('breeding.kids')}</h3>}
      {kids.map((k, i) => (
        <div className="field-row" key={i}>
          <Field label={`${t('breeding.tag')} ${i + 1}`}>
            <Input
              value={k.tagNo}
              onChange={(e) => setKids(kids.map((x, j) => (j === i ? { ...x, tagNo: e.target.value } : x)))}
            />
          </Field>
          <Field label={t('animals.sex')}>
            <Select
              value={k.sex}
              onChange={(e) =>
                setKids(kids.map((x, j) => (j === i ? { ...x, sex: e.target.value as 'male' | 'female' } : x)))
              }
              options={[
                { value: 'female', label: t('sex.female') },
                { value: 'male', label: t('sex.male') },
              ]}
            />
          </Field>
        </div>
      ))}
      <p className="muted small">{t('breeding.createNote')}</p>
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" disabled={dup || busy} onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </Sheet>
  )
}
