import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot, Target } from '../calc/snapshot'
import { db } from '../db/db'
import { findDuplicateOutput, saveOutputLog } from '../db/logs'
import type { Disposition, OutputLog } from '../db/types'
import { cropTypeOf, harvestUnitOf } from '../calc/crop'
import { isFodderType } from '../calc/fodder'
import { gradeName } from '../calc/standing'
import { unitLabel } from '../lib/units'
import { fromPaise, num, toPaise } from '../lib/format'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from './OwnerOnly'
import { DuplicatePrompt, SheetActions } from './sheets'
import { DateField, Field, NumberInput, Select, Sheet } from './ui'

const NO_GRADE = ''

/**
 * What came off a crop, in that crop's own unit (item 15) — a season's harvest, a grove's round
 * or one tagged palm's (item 16). It is an output log, the same row milk and eggs are, so the
 * timeline, the corrections and the worker rules all already work.
 *
 * When the crop is sold more than one way the sheet asks which, because that is what decides the
 * unit and the price: a coconut leaves as a nut, a tender nut or as copra, and copra is weighed
 * rather than counted. The quantity field relabels itself to follow.
 *
 * The disposition matters more for a crop than for milk: a farmer fills sacks in September and
 * sells them over weeks, so "In store" is the default and what the break-even price is asked
 * about. Only a sale carries a price.
 *
 * A fodder crop's cutting is fed, not sold (item 17): "Fed back" leads and is the default, "In
 * store" is hay or silage for later, and both are stock of the crop's feed item. The sheet says
 * which item's stock it lands in, so a worker cutting grass sees the loop close without seeing
 * a rupee.
 */
export function HarvestSheet({
  s,
  target,
  open,
  onClose,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  target: Target
  open: boolean
  onClose: () => void
  existing?: OutputLog
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const type = cropTypeOf(s, target.row)
  const grades = type?.grades ?? []
  const fodder = isFodderType(type)
  const feedsInto = fodder && type?.feedItemId ? s.feedItems.find((f) => f.id === type.feedItemId) : undefined
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [gradeId, setGradeId] = useState(existing?.grade ?? grades[0]?.id ?? NO_GRADE)
  const [qty, setQty] = useState(existing ? String(existing.qty) : '')
  const [disp, setDisp] = useState<Disposition>(existing?.disposition ?? (fodder ? 'fed_back' : 'stored'))
  const [price, setPrice] = useState(fromPaise(existing?.pricePerUnit))
  const [dup, setDup] = useState<OutputLog | null>(null)
  const [busy, run] = useBusy()
  const grade = grades.find((g) => g.id === gradeId)
  const unit = grade?.unit ?? existing?.unit ?? harvestUnitOf(s, target.row)
  const q = parseFloat(qty)
  const label = unitLabel(t, unit)

  const write = (replaceId?: string) =>
    run(async () => {
      if (!(q > 0)) return
      await saveOutputLog(
        db,
        {
          farmId: s.farm.id,
          date,
          targetType: target.type,
          targetId: target.row.id,
          type: 'harvest',
          qty: q,
          unit,
          grade: grade?.id,
          pricePerUnit: disp === 'sold' && price ? toPaise(price) : undefined,
          disposition: disp,
        },
        { replaceId },
      )
      toast(t(existing ? 'logs.updated' : 'log.saved'))
      setQty('')
      onClose()
    })
  const save = () => {
    if (!(q > 0)) return
    if (existing) return write(existing.id)
    const found = findDuplicateOutput(s.outputLogs, {
      targetType: target.type,
      targetId: target.row.id,
      date,
      type: 'harvest',
    })
    if (found) {
      setDup(found)
      return
    }
    return write()
  }
  const clearDup = () => setDup(null)

  return (
    <Sheet open={open} onClose={onClose} title={existing ? t('logs.editTitle') : t('crops.logHarvest')}>
      <div className="field-row">
        <Field label={t('common.date')}>
          <DateField
            value={date}
            max={s.today}
            onChange={(e) => {
              setDate(e.target.value)
              clearDup()
            }}
          />
        </Field>
        <Field label={`${t('crops.harvested')} (${label})`}>
          <NumberInput
            value={qty}
            onChange={(e) => {
              setQty(e.target.value)
              clearDup()
            }}
            autoFocus
          />
        </Field>
      </div>
      {grades.length > 0 && (
        <Field label={t('crops.grade')}>
          <Select
            value={gradeId}
            onChange={(e) => setGradeId(e.target.value)}
            options={grades.map((g) => ({
              value: g.id,
              label: `${gradeName(g, s.farm.language)} (${unitLabel(t, g.unit)})`,
            }))}
          />
        </Field>
      )}
      <div className="field-row">
        <Field
          label={t('log.disposition')}
          hint={
            fodder && (disp === 'fed_back' || disp === 'stored')
              ? feedsInto
                ? t('crops.fodderHint', { item: feedsInto.name })
                : t('crops.noFeedLink')
              : undefined
          }
        >
          <Select
            value={disp}
            onChange={(e) => setDisp(e.target.value as Disposition)}
            options={[
              ...(fodder ? [{ value: 'fed_back', label: t('log.fedBack') }] : []),
              { value: 'stored', label: t(fodder ? 'log.storedFodder' : 'log.stored') },
              { value: 'sold', label: t('log.sold') },
              { value: 'home', label: t('log.home') },
            ]}
          />
        </Field>
        <OwnerOnly fallback={<div />}>
          <Field label={`${t('log.pricePerUnit')} (${s.farm.currency}/${label})`}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} disabled={disp !== 'sold'} />
          </Field>
        </OwnerOnly>
      </div>
      {dup ? (
        <DuplicatePrompt
          text={t('logs.duplicateOutput', { what: `${num(dup.qty)} ${unitLabel(t, dup.unit)}` })}
          busy={busy}
          onReplace={() => write(dup.id)}
          onAdd={() => write()}
        />
      ) : (
        <SheetActions
          busy={busy}
          disabled={!(q > 0)}
          onCancel={onClose}
          onSave={save}
          onDelete={onDelete}
          note={note}
        />
      )}
    </Sheet>
  )
}
