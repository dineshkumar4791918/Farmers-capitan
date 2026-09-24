import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { costPerUnitOf } from '../calc/feed'
import { isGrownItem } from '../calc/fodder'
import { dryEquivalentKg, isRation, rationCost, rationLogCost } from '../calc/ration'
import { db } from '../db/db'
import { findDuplicateFeed, saveFeedLog } from '../db/logs'
import { categoryOf, isCropBatch, isTree, type FeedLog, type Session, type TargetType } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { money, num } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'
import { DuplicatePrompt, SheetActions } from './sheets'
import { Field, Input, NumberInput, Select } from './ui'
import { IconTile } from './SpeciesIcon'

export interface FeedTarget {
  type: TargetType
  id: string
  name: string
  sub?: string
  /** A season, a grove, a tagged tree or a plot: takes inputs, not feed, and has no feeding session. */
  crop?: boolean
  /** The picture on its row and its form: a species or crop icon (docs/REDESIGN.md). */
  icon?: string
}

/** How far one tap of the stepper moves the quantity: half a kilo or litre, one of anything counted. */
export function stepOf(unit: string): number {
  return unit === 'kg' || unit === 'litre' ? 0.5 : 1
}

/** The quantity after a step, never below zero, without the float noise of 0.1 + 0.2. */
export function stepped(raw: string, by: number): string {
  const n = parseFloat(raw)
  const next = Math.max(0, (Number.isFinite(n) ? n : 0) + by)
  return String(Math.round(next * 1000) / 1000)
}

export function defaultSession(): Session {
  const h = new Date().getHours()
  return h < 11 ? 'morning' : h < 15 ? 'noon' : 'evening'
}

/**
 * The feed log form: a card on the Log screen (with "Save and next" when `next` is given) and,
 * with `existing`, the edit form inside the correction sheet. Saving a new entry for a target,
 * session and date that already has one asks to replace it or add anyway.
 */
export function FeedForm({
  s,
  target,
  next,
  existing,
  onDone,
  onCancel,
  onDelete,
  note,
}: {
  s: Snapshot
  target: FeedTarget
  next?: FeedTarget
  existing?: FeedLog
  onDone: (goNext: boolean) => void
  onCancel: () => void
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const last = useMemo(
    () =>
      [...s.feedLogs]
        .filter((l) => l.targetType === target.type && l.targetId === target.id)
        .sort((a, b) => b.date.localeCompare(a.date))[0],
    [s, target],
  )
  // A crop takes inputs and an animal takes feed (item 15): urea is not offered to a goat, nor
  // maize to a groundnut lot. What is offered follows the target — a season, a grove, a tagged
  // tree or a plot gets the inputs, everything else the feeds — and an entry being corrected
  // keeps its item whichever list it is on.
  const forCrop = useMemo(() => {
    if (target.type === 'batch') return isCropBatch(s.batches.find((b) => b.id === target.id) ?? {})
    if (target.type === 'animal') return isTree(s.animals.find((a) => a.id === target.id) ?? {})
    return s.pens.find((p) => p.id === target.id)?.kind === 'plot'
  }, [s, target])
  const items = useMemo(
    () =>
      s.feedItems.filter(
        (f) => (forCrop ? categoryOf(f) !== 'feed' : categoryOf(f) === 'feed') || f.id === existing?.feedItemId,
      ),
    [s.feedItems, forCrop, existing],
  )
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [session, setSession] = useState<Session>(existing?.session ?? defaultSession())
  const [itemId, setItemId] = useState(
    existing?.feedItemId ??
      (last && items.some((f) => f.id === last.feedItemId) ? last.feedItemId : undefined) ??
      items[0]?.id ??
      '',
  )
  const [qty, setQty] = useState(existing ? String(existing.qty) : '')
  const [wasted, setWasted] = useState(!!existing?.wasted)
  const [dup, setDup] = useState<{ row: FeedLog; goNext: boolean } | null>(null)
  const [busy, run] = useBusy()
  const item = s.feedItems.find((f) => f.id === itemId)
  const ration = !!item && isRation(item)
  const q = parseFloat(qty)
  // A ration is priced on its dry-equivalent kg from the ingredients' cost per kg (calc/ration.ts).
  const unitCost = !item ? 0 : ration ? rationCost(s, item).perUnit : costPerUnitOf(s, item.id)
  const cost = !(q > 0) || !item ? 0 : ration ? rationLogCost(s, item, q) : Math.round(q * unitCost)
  // Grass the farm grew is priced by the owner's summary from what the lot cost, not here
  // (calc/fodder.ts): a log of it carries no costAtLog, so a water bill that arrives next
  // month still reprices it. The same for a ration with a grown ingredient.
  const grown =
    !!item && (isGrownItem(s, item.id) || (ration && (item.recipe ?? []).some((r) => isGrownItem(s, r.feedItemId))))
  // A log the owner is correcting that was never priced (a worker's) stays unpriced, so the
  // summary keeps pricing it as of its own date rather than at today's average.
  const unpriced = grown || (!!existing && existing.costAtLog === undefined)
  const dryKg = ration && item && q > 0 ? dryEquivalentKg(item, q) : 0
  const unit = item ? t(`units.${item.unit}`) : ''

  const write = (goNext: boolean, replaceId?: string) =>
    run(async () => {
      if (!(q > 0) || !item) return
      await saveFeedLog(
        db,
        {
          farmId: s.farm.id,
          date,
          session,
          feedItemId: item.id,
          qty: q,
          costAtLog: unpriced ? undefined : cost,
          targetType: target.type,
          targetId: target.id,
          wasted: wasted && !forCrop ? true : undefined,
        },
        { replaceId },
      )
      setDup(null)
      onDone(goNext)
    })
  const save = (goNext: boolean) => {
    if (!(q > 0) || !item) return
    if (existing) return write(false, existing.id)
    const found = findDuplicateFeed(s.feedLogs, { targetType: target.type, targetId: target.id, date, session })
    if (found) {
      setDup({ row: found, goNext })
      return
    }
    return write(goNext)
  }

  if (items.length === 0) {
    return (
      <div className="card">
        <p className="muted" style={{ marginTop: 0 }}>
          {t(forCrop ? 'log.noInputs' : 'log.noFeedItems')}
        </p>
        <Link to="/feed" className="btn primary block">
          {t(forCrop ? 'log.addInput' : 'log.addFeedItem')}
        </Link>
      </div>
    )
  }

  const body = (
    <>
      {/* The target name owns the row: it is what tells the worker who they are feeding, so it
          never shares the line with a button. "Same as last time" drops below it. */}
      <div className="feed-target row">
        {target.icon && <IconTile src={target.icon} />}
        <div className="grow">
          <div className="name">{target.name}</div>
          {target.sub && <div className="muted small">{target.sub}</div>}
        </div>
      </div>
      {!existing && last && (
        <button
          className="btn block"
          onClick={() => {
            setItemId(last.feedItemId)
            setQty(String(last.qty))
          }}
        >
          {t('log.sameAsYesterday')}
        </button>
      )}
      <Field label={t(forCrop ? 'log.inputItem' : 'log.feedItem')}>
        <Select
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          options={items.map((f) => ({ value: f.id, label: f.name }))}
        />
      </Field>
      <div className="stepper">
        {/* A stepper around the quantity (docs/REDESIGN.md): the number stays a real input for
            the keypad, and the buttons move it by the item's usual step. */}
        <button
          type="button"
          aria-label="−"
          onClick={() => {
            setQty((v) => stepped(v, -stepOf(item?.unit ?? 'kg')))
            setDup(null)
          }}
        >
          −
        </button>
        <Field label={`${t('log.qty')} (${unit})`}>
          <NumberInput
            value={qty}
            onChange={(e) => {
              setQty(e.target.value)
              setDup(null)
            }}
            autoFocus
          />
        </Field>
        <button
          type="button"
          aria-label="+"
          onClick={() => {
            setQty((v) => stepped(v, stepOf(item?.unit ?? 'kg')))
            setDup(null)
          }}
        >
          +
        </button>
      </div>
      <div className="field-row">
        {/* An application is not a feeding session: a crop's form keeps the date alone, and the
            row is stored with the session the form would have chosen. */}
        {forCrop ? (
          <div />
        ) : (
          <Field label={t('log.session')}>
            <Select
              value={session}
              onChange={(e) => {
                setSession(e.target.value as Session)
                setDup(null)
              }}
              options={(['morning', 'noon', 'evening'] as Session[]).map((x) => ({
                value: x,
                label: t(`session.${x}`),
              }))}
            />
          </Field>
        )}
        <Field label={t('common.date')}>
          <Input
            type="date"
            value={date}
            max={s.today}
            onChange={(e) => {
              setDate(e.target.value)
              setDup(null)
            }}
          />
        </Field>
      </div>
      {!forCrop && (
        <label className="check">
          <input type="checkbox" checked={wasted} onChange={(e) => setWasted(e.target.checked)} />
          <span>{t('log.wasted')}</span>
        </label>
      )}
      <OwnerOnly>
        <div className="muted small" style={{ marginBottom: 12 }}>
          {grown ? (
            <>
              {t('log.cost')}: {t('log.grownPriced')}
              {last && !existing ? ` · ${t('log.recent')}: ${num(last.qty)}` : ''}
            </>
          ) : (
            <>
              {t('log.cost')}: {money(cost)} ({money(unitCost)} / {unit}
              {ration ? ` · ${t('ration.dryEq', { kg: num(dryKg, 2) })}` : ''}
              {last && !existing ? ` · ${t('log.recent')}: ${num(last.qty)}` : ''})
            </>
          )}
        </div>
      </OwnerOnly>
      {dup && (
        <DuplicatePrompt
          text={t('logs.duplicateFeed', {
            what: `${s.feedItems.find((f) => f.id === dup.row.feedItemId)?.name ?? '?'} ${num(dup.row.qty)} ${unit}`,
          })}
          busy={busy}
          onReplace={() => write(dup.goNext, dup.row.id)}
          onAdd={() => write(dup.goNext)}
        />
      )}
      {!dup && (
        <SheetActions
          busy={busy}
          disabled={!(q > 0)}
          onCancel={onCancel}
          onSave={() => save(false)}
          onDelete={onDelete}
          note={note}
          extra={
            next && !existing ? (
              <button className="btn primary" disabled={busy || !(q > 0)} onClick={() => save(true)}>
                {t('log.saveNext')}
              </button>
            ) : undefined
          }
        />
      )}
    </>
  )
  return existing ? body : <div className="card">{body}</div>
}
