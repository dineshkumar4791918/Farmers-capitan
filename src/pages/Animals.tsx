import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useSellSignals, VerdictPill } from '../components/SellSignal'
import { verdictRank } from '../calc/sellSignal'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import type { AnimalStatus } from '../db/types'
import { Chips, Empty, Money, PageHead, RowBody, Seg } from '../components/ui'
import { targetKey } from '../calc/snapshot'
import { flocks } from '../calc/crop'
import { isTree } from '../db/types'
import { money, num } from '../lib/format'
import { useIsOwner } from '../sync/role'

type SortKey = 'name' | 'verdict' | 'value'

/**
 * Lifetime figures (every row carries that animal's cost, gain and verdict), so this screen reads the whole history rather than the
 * window every other screen runs on. See src/components/FullPage.tsx.
 */
export default function Animals(_: PageProps) {
  return <FullPage>{(s, f) => <AnimalsBody s={s} f={f} />}</FullPage>
}

function AnimalsBody({ s, f }: { s: FullSnapshot; f: FarmSummary }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const [mode, setMode] = useState<'animal' | 'batch'>('animal')
  const [pen, setPen] = useState('all')
  const [showExited, setShowExited] = useState(false)
  const [q, setQ] = useState('')
  const [params, setParams] = useSearchParams()
  const sort: SortKey = params.get('sort') === 'verdict' ? 'verdict' : params.get('sort') === 'value' ? 'value' : 'name'
  const setSort = (k: SortKey) => setParams(k === 'name' ? {} : { sort: k }, { replace: true })
  const signals = useSellSignals(s, f)
  const isOwner = useIsOwner()

  const rows = useMemo(() => {
    const list =
      mode === 'animal'
        ? s.animals.filter(
            (a) =>
              // A tagged palm is an animal row (item 16) but belongs on the Crops screen.
              !isTree(a) &&
              (showExited || a.status === 'active') &&
              (pen === 'all' || a.penId === pen) &&
              (!q || a.tagNo.toLowerCase().includes(q.toLowerCase())),
          )
        : flocks(s).filter(
            (b) =>
              (showExited || b.status === 'active') &&
              (pen === 'all' || b.penId === pen) &&
              (!q || b.name.toLowerCase().includes(q.toLowerCase())),
          )
    const byName = (a: { sum: { name: string } }, b: { sum: { name: string } }) =>
      a.sum.name.localeCompare(b.sum.name, undefined, { numeric: true })
    const out = list.map((row) => ({
      row,
      sum: f.targets.get(targetKey(mode, row.id))!,
      sig: mode === 'animal' ? signals.get(row.id) : undefined,
    }))
    if (mode === 'animal' && sort === 'verdict')
      return out.sort((a, b) => verdictRank(a.sig) - verdictRank(b.sig) || byName(a, b))
    if (mode === 'animal' && sort === 'value')
      return out.sort((a, b) => (b.sig?.valueOnHand ?? -1) - (a.sig?.valueOnHand ?? -1) || byName(a, b))
    return out.sort(byName)
  }, [s, f, mode, pen, showExited, q, sort, signals])

  const penName = (id?: string) => s.pens.find((p) => p.id === id)?.name
  // At 360 px the four meta values do not all fit on one line, so the row shortens rather than
  // widens: when the filters have left one species on screen, naming it on every row says
  // nothing the chips above do not already say, and dropping it buys the weight its width.
  const oneSpecies = rows.length > 0 && rows.every(({ row }) => row.species === rows[0].row.species)

  return (
    <div className="page stack">
      <PageHead title={t('animals.title')} />
      <Seg
        value={mode}
        onChange={setMode}
        options={[
          { value: 'animal', label: t('animals.title') },
          { value: 'batch', label: t('animals.batches') },
        ]}
      />
      <input
        className="chip"
        style={{ width: '100%', minHeight: 44, borderRadius: 12 }}
        placeholder={t('common.search')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {/* The pens and the exited toggle share one scrolling row: every row saved above the
          list is another animal visible on a 360x640 screen. */}
      <div className="chips">
        {s.pens.length > 0 && (
          <>
            <button
              type="button"
              className={'chip' + (pen === 'all' ? ' on' : '')}
              aria-pressed={pen === 'all'}
              onClick={() => setPen('all')}
            >
              {t('common.all')}
            </button>
            {s.pens.map((p) => (
              <button
                key={p.id}
                type="button"
                className={'chip' + (pen === p.id ? ' on' : '')}
                aria-pressed={pen === p.id}
                onClick={() => setPen(p.id)}
              >
                {p.name}
              </button>
            ))}
          </>
        )}
        <button
          type="button"
          className={'chip' + (showExited ? ' on' : '')}
          aria-pressed={showExited}
          onClick={() => setShowExited((x) => !x)}
        >
          {t('animals.showExited')}
        </button>
      </div>
      {mode === 'animal' && isOwner && (
        <div className="row" style={{ gap: 8 }}>
          <span className="small muted" style={{ flex: 'none' }}>
            {t('sell.sortBy')}
          </span>
          <Chips
            value={sort}
            onChange={setSort}
            options={[
              { value: 'name', label: t('sell.sortName') },
              { value: 'verdict', label: t('sell.sortVerdict') },
              { value: 'value', label: t('sell.sortValue') },
            ]}
          />
        </div>
      )}

      {rows.length === 0 ? (
        <Empty text={t('common.empty')} />
      ) : (
        <div className="card pad0">
          <ul className="list">
            {rows.map(({ row, sum, sig }) => (
              <li key={row.id} className="clickable">
                <RowBody onClick={() => nav(mode === 'animal' ? `/animals/${row.id}` : `/batches/${row.id}`)}>
                  <Avatar
                    photo={'photo' in row ? row.photo : undefined}
                    fallback={t(`species.${row.species}`).slice(0, 2)}
                  />
                  <div className="grow">
                    <div className="title">
                      {sum.name}{' '}
                      {!sum.active && (
                        <span className="pill dim">
                          {mode === 'animal'
                            ? t(`animals.${(row as { status: AnimalStatus }).status}`)
                            : t('animals.closed')}
                        </span>
                      )}
                      {sig && isOwner && (
                        <>
                          {' '}
                          <VerdictPill verdict={sig.verdict} />
                        </>
                      )}
                    </div>
                    <div className="meta split">
                      <span className="meta-soft">
                        {!oneSpecies && t(`species.${row.species}`)}
                        {!oneSpecies && penName(row.penId) && <i className="sep" />}
                        {penName(row.penId)}
                      </span>
                      {(!oneSpecies || penName(row.penId)) && <i className="sep" />}
                      <span className="meta-hard">
                        {sum.daysOnFarm} {t('common.daysShort')}
                        {sum.type === 'batch' ? (
                          <>
                            <i className="sep" />
                            {sum.currentCount} {t('common.count')}
                          </>
                        ) : (
                          sum.lastWeight && (
                            <>
                              <i className="sep" />
                              {num(sum.lastWeight.kg)} kg
                            </>
                          )
                        )}
                      </span>
                    </div>
                  </div>
                  {isOwner && (
                    <div className="amt">
                      {sort === 'value' && mode === 'animal' ? (
                        sig?.valueOnHand !== undefined ? (
                          money(sig.valueOnHand)
                        ) : (
                          '–'
                        )
                      ) : (
                        <Money v={sum.profitAfter} sign />
                      )}
                    </div>
                  )}
                </RowBody>
              </li>
            ))}
          </ul>
        </div>
      )}
      {isOwner && (
        <button
          className="fab"
          aria-label={mode === 'animal' ? t('animals.addAnimal') : t('animals.addBatch')}
          onClick={() => nav(mode === 'animal' ? '/animals/new' : '/batches/new')}
        >
          +
        </button>
      )}
    </div>
  )
}

function Avatar({ photo, fallback }: { photo?: Blob; fallback: string }) {
  // The object URL is an external resource, so the effect owns it end to end: it points the
  // <img> at it and revokes it when the photo changes or the row unmounts (React never sets src).
  const img = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const el = img.current
    if (!el || !photo) return
    const u = URL.createObjectURL(photo)
    el.src = u
    return () => {
      URL.revokeObjectURL(u)
      el.removeAttribute('src')
    }
  }, [photo])
  return <div className="avatar">{photo ? <img ref={img} alt="" /> : fallback}</div>
}
