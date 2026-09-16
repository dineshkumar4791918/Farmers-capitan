import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { CostBar, Field, Input, Money, NumberInput, PageHead, Pill, Sheet, Tile } from '../components/ui'
import { HealthSheet, MovePenSheet, OutputSheet, WeightSheet } from '../components/sheets'
import { Timeline } from '../components/Timeline'
import { OnTrackTiles } from '../components/OnTrack'
import { CostPerKiloCard, loadSaleRate } from '../components/SaleCalculator'
import { salePriceFor, saleWeightFor } from '../calc/costPerKilo'
import { db, newId } from '../db/db'
import type { BatchCountEvent } from '../db/types'
import { fromPaise, num, toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from '../components/OwnerOnly'

export default function BatchDetail({ s, f }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id = '' } = useParams()
  const b = s.batches.find((x) => x.id === id)
  const sum = f.targets.get(`batch:${id}`)
  const [sheet, setSheet] = useState<'weight' | 'output' | 'pen' | 'died' | 'sold' | 'added' | 'health' | null>(null)
  if (!b || !sum) return <div className="page"><PageHead title="?" back /></div>
  const pen = s.pens.find((p) => p.id === b.penId)
  const close = () => setSheet(null)
  const toggleClose = async () => {
    if (b.status === 'active') { if (!confirm(t('common.confirm'))) return; await db.batches.update(id, { status: 'closed', closedDate: s.today }) }
    else await db.batches.update(id, { status: 'active', closedDate: undefined })
    toast(t('log.saved'))
  }

  return (
    <div className="page stack">
      <PageHead title={b.name} back right={<OwnerOnly><button className="btn ghost" onClick={() => nav(`/batches/${id}/edit`)}>{t('common.edit')}</button></OwnerOnly>} />
      <div className="card">
        <div className="row between">
          <div>
            <div>{t(`species.${b.species}`)} · {sum.currentCount} / {b.initialCount + (sum.addedCount ?? 0)} {t('common.count')}</div>
            <div className="muted">{pen?.name ?? t('common.none')} · {t('animals.daysOnFarm')}: {sum.daysOnFarm}</div>
          </div>
          <Pill tone={b.status === 'active' ? 'ok' : 'dim'}>{b.status === 'active' ? t('animals.active') : t('animals.closed')}</Pill>
        </div>
      </div>

      <OnTrackTiles s={s} batch={b} sum={sum} />

      <div className="tiles">
        <Tile label={t('detail.mortality')} value={`${num(sum.mortalityPct ?? 0)} %`} sub={`${sum.deaths} ${t('batchEvent.died').toLowerCase()} · ${sum.soldCount} ${t('batchEvent.sold').toLowerCase()}`} />
        <Tile label={t('detail.avgWeight')} value={sum.lastWeight ? `${num(sum.lastWeight.kg, 2)} kg` : '–'} sub={sum.liveWeightEstimateKg !== undefined ? `${t('detail.liveWeight')} ${num(sum.liveWeightEstimateKg)} kg` : t('animals.noWeight')} />
        <Tile label={t('detail.fcr')} value={sum.fcr !== undefined ? num(sum.fcr, 2) : '–'} sub={sum.adgKg !== undefined ? `${t('detail.adg')} ${num(sum.adgKg * 1000, 0)} g` : t('detail.fcrHint')} />
        <OwnerOnly><Tile label={t('animals.profit')} value={<Money v={sum.profitAfter} sign />} sub={sum.costPerHead !== undefined ? <>{t('detail.costPerHead')}: <Money v={sum.costPerHead} /></> : undefined} /></OwnerOnly>
      </div>

      <OwnerOnly>
      <CostPerKiloCard s={s} batch={b} sum={sum} />

      <div className="card">
        <h2>{t('detail.costs')}</h2>
        <CostBar parts={[
          { label: t('detail.purchase'), value: sum.purchasePrice, color: '#2f6b3a' },
          { label: t('detail.feed'), value: sum.feedCost, color: '#b7791f' },
          { label: t('detail.health'), value: sum.healthCost, color: '#b3392f' },
          { label: t('detail.direct'), value: sum.directExpense, color: '#5b6b8a' },
          { label: t('detail.shared'), value: sum.sharedExpense, color: '#9aa39a' },
        ]} />
        <div className="row between" style={{ marginTop: 10 }}><span className="muted">{t('detail.feedKg')}</span><span>{num(sum.feedQtyKg)} kg</span></div>
        <div className="row between"><span className="muted">{t('detail.revenue')}</span><span>{t('detail.outputs')} <Money v={sum.outputRevenue} /> · {t('detail.sale')} <Money v={sum.saleRevenue} /></span></div>
      </div>
      </OwnerOnly>

      {b.status === 'active' && (
        <div className="stack">
          <div className="btn-row">
            <button className="btn" onClick={() => setSheet('died')}>{t('detail.recordDeaths')}</button>
            <button className="btn" onClick={() => setSheet('sold')}>{t('detail.sellSome')}</button>
            <button className="btn" onClick={() => setSheet('added')}>{t('detail.addBirds')}</button>
          </div>
          <div className="btn-row">
            <button className="btn" onClick={() => setSheet('weight')}>{t('detail.logWeight')}</button>
            <button className="btn" onClick={() => setSheet('output')}>{t('log.output')}</button>
            <button className="btn" onClick={() => setSheet('pen')}>{t('detail.movePen')}</button>
          </div>
          <button className="btn block" onClick={() => setSheet('health')}>{t('health.log')}</button>
        </div>
      )}
      <OwnerOnly><button className={'btn block ' + (b.status === 'active' ? 'danger' : '')} onClick={toggleClose}>{b.status === 'active' ? t('detail.closeBatch') : t('detail.reopen')}</button></OwnerOnly>

      <div className="card"><h2>{t('detail.timeline')}</h2><Timeline s={s} type="batch" id={id} /></div>

      {sheet === 'weight' && <WeightSheet s={s} target={{ type: 'batch', id }} open onClose={close} />}
      {sheet === 'output' && <OutputSheet s={s} target={{ type: 'batch', id }} open onClose={close} />}
      {sheet === 'pen' && <MovePenSheet s={s} target={{ type: 'batch', id }} current={b.penId} open onClose={close} />}
      {sheet === 'health' && <HealthSheet s={s} target={{ type: 'batch', id }} open onClose={close} />}
      {(sheet === 'died' || sheet === 'sold' || sheet === 'added') && (
        <EventSheet s={s} batchId={id} type={sheet} max={sum.currentCount ?? 0} lastWeightKg={sum.lastWeight?.kg} onClose={close} />
      )}
    </div>
  )
}

function EventSheet({ s, batchId, type, max, lastWeightKg, onClose }: { s: PageProps['s']; batchId: string; type: 'died' | 'sold' | 'added'; max: number; lastWeightKg?: number; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [date, setDate] = useState(s.today)
  const [count, setCount] = useState('')
  const [kg, setKg] = useState('')
  const [price, setPrice] = useState('')
  const [notes, setNotes] = useState('')
  const n = parseInt(count, 10)
  const valid = n > 0 && (type === 'added' || n <= max)
  // Sale pre-fill: weight = birds × last average weight, price = weight × the calculator's rate (see calc/costPerKilo.ts).
  const rate = type === 'sold' ? loadSaleRate(s.farm.id) : undefined
  const priceFor = (totalKg: string) => { const p = salePriceFor(parseFloat(totalKg), rate); return p === undefined ? '' : fromPaise(p) }
  const changeCount = (v: string) => {
    setCount(v)
    if (type !== 'sold') return
    const w = saleWeightFor(parseInt(v, 10), lastWeightKg)
    const kgText = w === undefined ? '' : String(w)
    setKg(kgText); setPrice(priceFor(kgText))
  }
  const changeKg = (v: string) => { setKg(v); setPrice(priceFor(v)) }
  const save = async () => {
    const row: BatchCountEvent = {
      id: newId(), farmId: s.farm.id, batchId, date, type, count: n,
      totalWeightKg: type === 'sold' && parseFloat(kg) > 0 ? parseFloat(kg) : undefined,
      price: type === 'sold' && price ? toPaise(price) : undefined,
      notes: notes.trim() || undefined,
    }
    await db.batchEvents.add(row)
    toast(t('log.saved')); onClose()
  }
  return (
    <Sheet open onClose={onClose} title={t(`batchEvent.${type}`)}>
      <div className="field-row">
        <Field label={t('common.date')}><Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={`${t('batchEvent.count')}${type !== 'added' ? ` (max ${max})` : ''}`}><NumberInput step="1" value={count} onChange={(e) => changeCount(e.target.value)} autoFocus /></Field>
      </div>
      {type === 'sold' && (
        <>
          <div className="field-row">
            <Field label={`${t('batchEvent.weight')} (kg)`}><NumberInput value={kg} onChange={(e) => changeKg(e.target.value)} /></Field>
            <OwnerOnly fallback={<div />}><Field label={`${t('batchEvent.price')} (${s.farm.currency})`}><NumberInput value={price} onChange={(e) => setPrice(e.target.value)} /></Field></OwnerOnly>
          </div>
          <OwnerOnly>{lastWeightKg !== undefined && <p className="hint" style={{ marginTop: -6, marginBottom: 10 }}>{t(rate ? 'breakeven.prefillHint' : 'breakeven.prefillNoRate', { kg: num(lastWeightKg, 2) })}</p>}</OwnerOnly>
        </>
      )}
      <Field label={t('common.notes')}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div className="btn-row"><button className="btn" onClick={onClose}>{t('common.cancel')}</button><button className="btn primary" disabled={!valid} onClick={save}>{t('common.save')}</button></div>
    </Sheet>
  )
}
