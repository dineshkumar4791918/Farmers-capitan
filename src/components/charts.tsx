import { useState } from 'react'
import { money, num } from '../lib/format'

/** Chart series colors, validated for colour-vision safety on the light surface. */
export const SERIES = { revenue: '#2e7d3e', cost: '#7b5ea7', single: '#2e7d3e' }

export interface BarPair {
  label: string
  a: number
  b: number
  title?: string
}

/** Paired bars per period, one axis, 2px gaps, tap for a tooltip. Values in paise. */
export function PairedBars({ rows, aLabel, bLabel }: { rows: BarPair[]; aLabel: string; bLabel: string }) {
  const [sel, setSel] = useState<number | null>(null)
  const W = 320,
    H = 150,
    padL = 4,
    padB = 20,
    padT = 8
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]))
  const slot = (W - padL) / Math.max(1, rows.length)
  const bw = Math.max(4, Math.min(16, (slot - 6) / 2 - 1))
  const y = (v: number) => padT + (H - padB - padT) * (1 - v / max)
  const baseline = H - padB
  const cur = sel !== null ? rows[sel] : null
  return (
    <div>
      <div className="legend" style={{ marginTop: 0, marginBottom: 6 }}>
        <span>
          <i style={{ background: SERIES.revenue }} />
          {aLabel}
        </span>
        <span>
          <i style={{ background: SERIES.cost }} />
          {bLabel}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`${aLabel} / ${bLabel}`}
        style={{ display: 'block', touchAction: 'manipulation' }}
      >
        <line x1={padL} x2={W} y1={baseline} y2={baseline} stroke="var(--line)" />
        {rows.map((r, i) => {
          const x0 = padL + i * slot + (slot - (bw * 2 + 2)) / 2
          const on = sel === i
          return (
            <g key={r.label} onClick={() => setSel(on ? null : i)} style={{ cursor: 'pointer' }}>
              <rect
                x={padL + i * slot}
                y={padT}
                width={slot}
                height={H - padT}
                fill={on ? 'var(--line)' : 'transparent'}
                opacity={on ? 0.5 : 1}
              />
              <rect x={x0} y={y(r.a)} width={bw} height={Math.max(0, baseline - y(r.a))} rx={2} fill={SERIES.revenue} />
              <rect
                x={x0 + bw + 2}
                y={y(r.b)}
                width={bw}
                height={Math.max(0, baseline - y(r.b))}
                rx={2}
                fill={SERIES.cost}
              />
              <text x={padL + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
                {r.label}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="muted small" style={{ minHeight: 20, marginTop: 4 }}>
        {cur ? (
          <>
            <b>{cur.title ?? cur.label}</b> · {aLabel} {money(cur.a)} · {bLabel} {money(cur.b)}
          </>
        ) : (
          ' '
        )}
      </div>
    </div>
  )
}

export interface LinePoint {
  date: string
  value: number
}

export interface ReferenceLine {
  points: { x: number; value: number }[]
  label: string
}

/**
 * Single-series line with markers; tap a point for its value. `xOf` maps a point to its x value
 * (default: the date) and `xLabelOf` labels the axis ends when the x range is not the samples' own.
 * `reference` draws a thin dashed muted line on the same axes, with a legend.
 */
export function LineChart({
  points,
  unit,
  labelOf,
  xOf,
  xLabelOf,
  reference,
  seriesLabel,
}: {
  points: LinePoint[]
  unit: string
  labelOf: (p: LinePoint) => string
  xOf?: (p: LinePoint) => number
  xLabelOf?: (x: number) => string
  reference?: ReferenceLine
  seriesLabel?: string
}) {
  const [sel, setSel] = useState<number | null>(null)
  if (points.length === 0) return null
  const W = 320,
    H = 130,
    padL = 4,
    padR = 12,
    padT = 10,
    padB = 18
  const xs = points.map((p) => (xOf ? xOf(p) : new Date(p.date).getTime()))
  const ref = reference && reference.points.length > 1 ? reference : undefined
  const refXs = ref ? ref.points.map((p) => p.x) : []
  const refVals = ref ? ref.points.map((p) => p.value) : []
  const minX = Math.min(...xs, ...refXs),
    maxX = Math.max(...xs, ...refXs)
  const vals = points.map((p) => p.value)
  const minV = Math.min(...vals, ...refVals),
    maxV = Math.max(...vals, ...refVals)
  const span = maxV - minV || 1
  const x = (t: number) => (maxX === minX ? W / 2 : padL + ((t - minX) / (maxX - minX)) * (W - padL - padR))
  const y = (v: number) => padT + (H - padT - padB) * (1 - (v - minV) / span)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(xs[i]).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const rd = ref
    ? ref.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
    : ''
  const cur = sel !== null ? points[sel] : points[points.length - 1]
  return (
    <div>
      {ref && (
        <div className="legend" style={{ marginTop: 0, marginBottom: 6 }}>
          <span>
            <i style={{ background: SERIES.single }} />
            {seriesLabel ?? unit}
          </span>
          <span>
            <i
              style={{ background: 'transparent', borderTop: '2px dashed var(--muted)', height: 0, borderRadius: 0 }}
            />
            {ref.label}
          </span>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: 'block' }}>
        <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} stroke="var(--line)" />
        {ref && (
          <path
            d={rd}
            fill="none"
            stroke="var(--muted)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
            strokeLinejoin="round"
          />
        )}
        <path d={d} fill="none" stroke={SERIES.single} strokeWidth={2} strokeLinejoin="round" />
        {points.map((p, i) => (
          <g key={p.date + i} onClick={() => setSel(i)} style={{ cursor: 'pointer' }}>
            <circle cx={x(xs[i])} cy={y(p.value)} r={12} fill="transparent" />
            <circle
              cx={x(xs[i])}
              cy={y(p.value)}
              r={sel === i ? 6 : 4}
              fill={SERIES.single}
              stroke="var(--card)"
              strokeWidth={2}
            />
          </g>
        ))}
        <text x={padL} y={H - 4} fontSize="10" fill="var(--muted)">
          {xLabelOf ? xLabelOf(minX) : labelOf(points[0])}
        </text>
        <text x={W - padR} y={H - 4} fontSize="10" fill="var(--muted)" textAnchor="end">
          {xLabelOf ? xLabelOf(maxX) : labelOf(points[points.length - 1])}
        </text>
      </svg>
      <div className="muted small" style={{ marginTop: 2 }}>
        <b>
          {num(cur.value, 2)} {unit}
        </b>{' '}
        · {labelOf(cur)}
      </div>
    </div>
  )
}
