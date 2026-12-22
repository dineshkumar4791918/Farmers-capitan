import type { ReactNode } from 'react'

interface Column {
  key: string
  label: string
  numeric?: boolean
}

type Row = Record<string, ReactNode>

/**
 * The figures behind a chart or a ranking, as a plain table (item 21, wide screens only). The first
 * column names the row; a long name ends in an ellipsis and its title has all of it. A table too
 * wide for its place scrolls sideways inside its own box, which the keyboard can reach.
 */
export function ReportTable({
  caption,
  columns,
  rows,
  foot,
}: {
  caption: string
  columns: Column[]
  rows: Row[]
  foot?: Row
}) {
  const cells = (row: Row) =>
    columns.map((c, i) => {
      const cls = c.numeric ? 'num' : undefined
      const value = row[c.key]
      return i === 0 ? (
        <th key={c.key} scope="row" className={cls} title={typeof value === 'string' ? value : undefined}>
          {value}
        </th>
      ) : (
        <td key={c.key} className={cls}>
          {value}
        </td>
      )
    })
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a box that scrolls has to take the keyboard's focus
    <div className="report-table" role="region" aria-label={caption} tabIndex={0}>
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.numeric ? 'num' : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{cells(row)}</tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr>{cells(foot)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
