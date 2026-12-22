import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useSellSignals, VerdictPill } from '../components/SellSignal'
import { verdictRank } from '../calc/sellSignal'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import type { AnimalStatus, Species } from '../db/types'
import { Chips, FarmSwitch, Money, PageHead, RowBody, Seg } from '../components/ui'
import { targetKey } from '../calc/snapshot'
import { flocks } from '../calc/crop'
import { isTree } from '../db/types'
import { money, num } from '../lib/format'
import { useIsOwner } from '../sync/role'
import { IconTile, speciesIcon } from '../components/SpeciesIcon'
import { OwnerNote } from '../components/NoteCard'
import { Glyph } from '../components/glyphs'
import { SyncMark } from '../components/SyncMark'
import { useLogAuthor } from '../components/LogEditor'
import { useOpenFirst } from '../hooks/useOpenFirst'

type SortKey = 'name' | 'verdict' | 'value'
type Mode = 'animal' | 'batch'

const rowPath = (mode: Mode, id: string) => (mode === 'animal' ? `/animals/${id}` : `/batches/${id}`)

/** Which of the two lists the item at an address is in; undefined at the list's own address. */
function modeAt(pathname: string): Mode | undefined {
  if (pathname.startsWith('/batches/')) return 'batch'
  return pathname.startsWith('/animals/') ? 'animal' : undefined
}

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
  const { pathname } = useLocation()
  const [mode, setMode] = useState<Mode>(() => modeAt(pathname) ?? 'animal')
  // On a wide screen the list stays while the address changes beside it (SplitRoute). An address
  // of the other kind brings the list along; choosing Batches or Animals here moves no address.
  const [listedFor, setListedFor] = useState(pathname)
  if (pathname !== listedFor) {
    setListedFor(pathname)
    setMode(modeAt(pathname) ?? mode)
  }
  const [pen, setPen] = useState('all')
  const [showExited, setShowExited] = useState(false)
  const [q, setQ] = useState('')
  const [params, setParams] = useSearchParams()
  // The sort is in the list's own address, so Back from an animal's page finds it there on a phone.
  // Beside an open item (wide only) the address is the item's, so the list keeps the sort itself.
  const besideItem = modeAt(pathname) !== undefined
  const asked: SortKey =
    params.get('sort') === 'verdict' ? 'verdict' : params.get('sort') === 'value' ? 'value' : 'name'
  const [kept, setKept] = useState(asked)
  if (!besideItem && kept !== asked) setKept(asked)
  const sort = besideItem ? kept : asked
  const setSort = (k: SortKey) =>
    besideItem ? setKept(k) : setParams(k === 'name' ? {} : { sort: k }, { replace: true })
  const signals = useSellSignals(s, f)
  const isOwner = useIsOwner()
  // A worker's rows say who added the animal where the owner's say what it earned (docs/REDESIGN.md).
  const { label: who } = useLogAuthor()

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

  // Whether the farm has anything of this kind at all: the difference between "nothing yet"
  // and "nothing matches" (docs/REDESIGN.md, 6b and 6f).
  const anyOfKind = mode === 'animal' ? s.animals.some((a) => !isTree(a)) : flocks(s).length > 0
  const expecting = useMemo(
    () => new Set(s.breedings.filter((b) => b.status === 'expecting').map((b) => b.motherId)),
    [s.breedings],
  )

  useOpenFirst('/animals', rows.length > 0 ? rowPath(mode, rows[0].row.id) : undefined)

  const penName = (id?: string) => s.pens.find((p) => p.id === id)?.name
  // At 360 px the four meta values do not all fit on one line, so the row shortens rather than
  // widens: when the filters have left one species on screen, naming it on every row says
  // nothing the chips above do not already say, and dropping it buys the weight its width.
  const oneSpecies = rows.length > 0 && rows.every(({ row }) => row.species === rows[0].row.species)

  return (
    <div className="page stack">
      <PageHead title={t('animals.title')} />
      {s.farm.keeps === 'both' && <FarmSwitch on="animals" />}
      <OwnerNote farm={s.farm} />
      <Seg
        value={mode}
        onChange={setMode}
        options={[
          { value: 'animal', label: t('animals.title') },
          { value: 'batch', label: t('animals.batches') },
        ]}
      />
      {anyOfKind && (
        <>
          <div className="search">
            <Glyph name="search" />
            <input
              className="chip"
              style={{ width: '100%', minHeight: 44, borderRadius: 'var(--r-md)' }}
              placeholder={t('common.search')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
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
        </>
      )}
      {mode === 'animal' && isOwner && anyOfKind && (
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

      {!anyOfKind ? (
        // 6b: nothing of this kind yet. A trio of species, one sentence, the way to add one.
        <div className="card empty-card">
          <div className="trio" aria-hidden="true">
            {(mode === 'animal' ? ['goat', 'sheep', 'cow'] : ['chicken', 'duck', 'quail']).map((sp) => (
              <IconTile key={sp} src={speciesIcon(sp as Species)} />
            ))}
          </div>
          <h2>{mode === 'animal' ? t('animals.emptyTitle') : t('animals.emptyBatches')}</h2>
          <p>{t('animals.emptyBody')}</p>
          {isOwner && (
            <div className="btn-row">
              <button className="btn primary" onClick={() => nav(mode === 'animal' ? '/animals/new' : '/batches/new')}>
                {mode === 'animal' ? t('animals.addAnimal') : t('animals.addBatch')}
              </button>
              <button className="btn" onClick={() => nav(mode === 'animal' ? '/batches/new' : '/animals/new')}>
                {mode === 'animal' ? t('animals.addBatch') : t('animals.addAnimal')}
              </button>
            </div>
          )}
        </div>
      ) : rows.length === 0 ? (
        // 6f: nothing matches the search or the filters. Say so, and offer the two ways out.
        <div className="card empty-card">
          <p>{q ? t('animals.noMatch', { tag: q }) : t('common.empty')}</p>
          <div className="btn-row">
            {!showExited && (
              <button className="btn" onClick={() => setShowExited(true)}>
                {t('animals.showExited')}
              </button>
            )}
            {isOwner && q && mode === 'animal' && (
              <button className="btn primary" onClick={() => nav('/animals/new', { state: { tagNo: q } })}>
                {t('animals.addTag', { tag: q })}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="card pad0">
          <ul className="list">
            {rows.map(({ row, sum, sig }) => (
              <li key={row.id} className="clickable">
                <RowBody current={pathname === rowPath(mode, row.id)} onClick={() => nav(rowPath(mode, row.id))}>
                  <Avatar photo={'photo' in row ? row.photo : undefined} species={row.species} done={!sum.active} />
                  <div className="grow">
                    <div className="title">
                      {sum.name}
                      {!sum.active && (
                        <span className="pill dim">
                          {mode === 'animal'
                            ? t(`animals.${(row as { status: AnimalStatus }).status}`)
                            : t('animals.closed')}
                        </span>
                      )}
                      {sum.active && mode === 'animal' && expecting.has(row.id) && (
                        <span className="pill warn">{t('breeding.pregnant')}</span>
                      )}
                      {sig && isOwner && <VerdictPill verdict={sig.verdict} />}
                      <SyncMark row={row} />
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
                  {!isOwner && who(row) && <div className="meta">{who(row)}</div>}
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
      {isOwner && anyOfKind && (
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

/** The row's picture: the animal's photo when it has one, else its species (docs/REDESIGN.md). */
function Avatar({ photo, species, done }: { photo?: Blob; species: Species; done?: boolean }) {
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
  if (!photo) return <IconTile src={speciesIcon(species)} done={done} />
  return (
    <span className={'tile-icon photo' + (done ? ' done' : '')}>
      <img ref={img} alt="" />
    </span>
  )
}
