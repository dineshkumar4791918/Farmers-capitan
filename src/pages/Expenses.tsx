import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { Empty, PageHead, RowBody } from '../components/ui'
import type { Expense } from '../db/types'
import { dateShort, money } from '../lib/format'

/**
 * The list of shared and charged expenses. The form itself is a page (`/more/expenses/new`
 * and `/more/expenses/:id`): six fields never fitted a sheet with the keyboard up. A row opens
 * itself for editing, where Delete also lives.
 */
export default function Expenses({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()

  const label = (e: Expense) => {
    if (e.targetType === 'farm') return t('expenses.wholeFarm')
    if (e.targetType === 'pen') return s.pens.find((p) => p.id === e.targetId)?.name ?? '?'
    if (e.targetType === 'batch') return s.batches.find((b) => b.id === e.targetId)?.name ?? '?'
    return s.animals.find((a) => a.id === e.targetId)?.tagNo ?? '?'
  }
  const rows = [...s.expenses].sort((a, b) => b.periodStart.localeCompare(a.periodStart))

  return (
    <div className="page stack">
      <PageHead
        title={t('expenses.title')}
        back
        actions={[{ icon: 'add', label: t('expenses.add'), onClick: () => nav('/more/expenses/new'), primary: true }]}
      />
      <p className="muted small" style={{ margin: 0 }}>
        {t('expenses.hint')}
      </p>
      {rows.length === 0 ? (
        <Empty text={t('expenses.empty')} />
      ) : (
        <div className="card pad0">
          <ul className="list">
            {rows.map((e) => (
              <li key={e.id} className="clickable">
                <RowBody onClick={() => nav(`/more/expenses/${e.id}`)}>
                  <div className="grow">
                    <div className="title">
                      {t(`expenses.${e.category}`)} · {label(e)}
                    </div>
                    <div className="meta wrap2">
                      {dateShort(e.periodStart)} – {dateShort(e.periodEnd)}
                      {e.notes ? ` · ${e.notes}` : ''}
                    </div>
                  </div>
                  <div className="amt">{money(e.amount)}</div>
                </RowBody>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
