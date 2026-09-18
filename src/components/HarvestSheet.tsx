import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import { db } from '../db/db'
import { findDuplicateOutput, saveOutputLog } from '../db/logs'
import type { Batch, Disposition, OutputLog } from '../db/types'
import { harvestUnitOf } from '../calc/crop'
import { unitLabel } from '../lib/units'
import { fromPaise, num, toPaise } from '../lib/format'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from './OwnerOnly'
import { DuplicatePrompt, SheetActions } from './sheets'
import { DateField, Field, NumberInput, Select, Sheet } from './ui'

/**
 * What came off a crop, in that crop's own unit (item 15). It is an output log, the same row
 * milk and eggs are, so the timeline, the corrections and the worker rules all already work.
 *
 * The disposition is where it went, and for a crop that matters more than it does for milk: a
 * farmer fills sacks in September and sells them over weeks, so "In store" is the default and
 * what the break-even price on the lot's page is asked about. Only a sale carries a price.
 */
export function HarvestSheet({
  s,
  lot,
  open,
  onClose,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  lot: Batch
  open: boolean
  onClose: () => void
  existing?: OutputLog
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const unit = existing?.unit ?? harvestUnitOf(s, lot)
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [qty, setQty] = useState(existing ? String(existing.qty) : '')
  const [disp, setDisp] = useState<Disposition>(existing?.disposition ?? 'stored')
  const [price, setPrice] = useState(fromPaise(existing?.pricePerUnit))
  const [dup, setDup] = useState<OutputLog | null>(null)
  const [busy, run] = useBusy()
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
          targetType: 'batch',
          targetId: lot.id,
          type: 'harvest',
          qty: q,
          unit,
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
      targetType: 'batch',
      targetId: lot.id,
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
      <div className="field-row">
        <Field label={t('log.disposition')}>
          <Select
            value={disp}
            onChange={(e) => setDisp(e.target.value as Disposition)}
            options={[
              { value: 'stored', label: t('log.stored') },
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
