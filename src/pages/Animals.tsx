import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { Chips, Empty, Money, PageHead, Seg } from '../components/ui'
import { targetKey } from '../calc/snapshot'
import { num } from '../lib/format'

export default function Animals({ s, f }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const [mode, setMode] = useState<'animal' | 'batch'>('animal')
  const [pen, setPen] = useState('all')
  const [showExited, setShowExited] = useState(false)
  const [q, setQ] = useState('')

  const rows = useMemo(() => {
    const list = mode === 'animal'
      ? s.animals.filter((a) => (showExited || a.status === 'active') && (pen === 'all' || a.penId === pen) && (!q || a.tagNo.toLowerCase().includes(q.toLowerCase())))
      : s.batches.filter((b) => (showExited || b.status === 'active') && (pen === 'all' || b.penId === pen) && (!q || b.name.toLowerCase().includes(q.toLowerCase())))
    return list.map((row) => ({ row, sum: f.targets.get(targetKey(mode, row.id))! })).sort((a, b) => a.sum.name.localeCompare(b.sum.name, undefined, { numeric: true }))
  }, [s, f, mode, pen, showExited, q])

  const penName = (id?: string) => s.pens.find((p) => p.id === id)?.name

  return (
    <div className="page stack">
      <PageHead title={t('animals.title')} />
      <Seg value={mode} onChange={setMode} options={[{ value: 'animal', label: t('animals.title') }, { value: 'batch', label: t('animals.batches') }]} />
      <input className="chip" style={{ width: '100%', minHeight: 44, borderRadius: 12 }} placeholder={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      {s.pens.length > 0 && (
        <Chips value={pen} onChange={setPen} options={[{ value: 'all', label: t('common.all') }, ...s.pens.map((p) => ({ value: p.id, label: p.name }))]} />
      )}
      <label className="row small muted"><input type="checkbox" checked={showExited} onChange={(e) => setShowExited(e.target.checked)} /> {t('animals.showExited')}</label>

      {rows.length === 0 ? <Empty text={t('common.empty')} /> : (
        <div className="card pad0">
          <ul className="list">
            {rows.map(({ row, sum }) => (
              <li key={row.id} className="clickable" onClick={() => nav(mode === 'animal' ? `/animals/${row.id}` : `/batches/${row.id}`)}>
                <Avatar photo={'photo' in row ? row.photo : undefined} fallback={t(`species.${row.species}`).slice(0, 2)} />
                <div className="grow">
                  <div className="title">{sum.name} {!sum.active && <span className="pill dim">{mode === 'animal' ? t(`animals.${(row as { status: string }).status}`) : t('animals.closed')}</span>}</div>
                  <div className="meta">
                    {t(`species.${row.species}`)}{penName(row.penId) ? ` · ${penName(row.penId)}` : ''} · {sum.daysOnFarm} {t('common.days')}
                    {sum.type === 'batch' ? ` · ${sum.currentCount} ${t('common.count')}` : sum.lastWeight ? ` · ${num(sum.lastWeight.kg)} kg` : ''}
                  </div>
                </div>
                <div className="amt"><Money v={sum.profitAfter} sign /></div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button className="fab" aria-label={mode === 'animal' ? t('animals.addAnimal') : t('animals.addBatch')} onClick={() => nav(mode === 'animal' ? '/animals/new' : '/batches/new')}>+</button>
    </div>
  )
}

function Avatar({ photo, fallback }: { photo?: Blob; fallback: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!photo) { setUrl(undefined); return }
    const u = URL.createObjectURL(photo)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [photo])
  return <div className="avatar">{url ? <img src={url} alt="" /> : fallback}</div>
}
