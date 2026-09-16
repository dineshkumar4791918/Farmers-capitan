import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

const SEEN_KEY = 'fc:walkthroughSeen'
const PENDING_KEY = 'fc:walkthroughPending'
const OPEN_EVENT = 'fc:walkthrough-open'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, v: string | null): void {
  try {
    if (v === null) localStorage.removeItem(key)
    else localStorage.setItem(key, v)
  } catch {
    /* ignore */
  }
}

export function walkthroughSeen(): boolean {
  return read(SEEN_KEY) === '1'
}

/** Call right before creating a farm: the guide opens as soon as Home renders. */
export function markWalkthroughPending(): void {
  write(PENDING_KEY, '1')
}

/** Opens the guide now (More → "Show the guide again"). */
export function requestWalkthrough(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

// Simple line illustrations, one per screen, drawn with the app palette.
const stroke = {
  fill: 'none',
  stroke: 'var(--green)',
  strokeWidth: 3,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}
const soft = { fill: 'var(--green-soft)', stroke: 'var(--green)', strokeWidth: 3, strokeLinejoin: 'round' as const }

function Goat({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="0" cy="0" rx="22" ry="14" {...soft} />
      <circle cx="24" cy="-10" r="9" {...soft} />
      <path d="M28 -19 l4 -8 M20 -19 l-4 -8" {...stroke} />
      <path d="M-12 12 v12 M12 12 v12" {...stroke} />
    </g>
  )
}

const ART: Record<number, ReactNode> = {
  0: (
    <svg viewBox="0 0 280 170" className="walk-art" aria-hidden="true">
      <rect x="14" y="30" width="252" height="120" rx="14" {...stroke} strokeDasharray="10 8" />
      <path d="M14 70 h252 M14 110 h252" stroke="var(--line)" strokeWidth="3" />
      <Goat x={70} y={95} />
      <Goat x={140} y={110} />
      <Goat x={205} y={95} />
      <rect x="90" y="135" width="100" height="12" rx="4" {...soft} />
    </svg>
  ),
  1: (
    <svg viewBox="0 0 280 170" className="walk-art" aria-hidden="true">
      <Goat x={62} y={95} s={1.3} />
      <rect x="20" y="30" width="58" height="24" rx="6" fill="var(--card)" stroke="var(--green)" strokeWidth="3" />
      <text x="49" y="47" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--green)">
        G-01
      </text>
      <path d="M49 54 v14" {...stroke} />
      <rect x="150" y="40" width="112" height="100" rx="14" {...stroke} strokeDasharray="10 8" />
      {[
        [172, 70],
        [206, 64],
        [240, 72],
        [178, 104],
        [212, 110],
        [242, 100],
      ].map(([cx, cy], i) => (
        <g key={i}>
          <circle cx={cx} cy={cy} r="11" {...soft} />
          <circle cx={cx + 4} cy={cy - 3} r="1.8" fill="var(--green)" />
          <path d={`M${cx + 11} ${cy} l6 2 l-6 2`} {...stroke} strokeWidth="2" />
        </g>
      ))}
      <rect x="180" y="128" width="52" height="22" rx="11" fill="var(--green)" />
      <text x="206" y="144" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">
        200
      </text>
    </svg>
  ),
  2: (
    <svg viewBox="0 0 280 170" className="walk-art" aria-hidden="true">
      <circle cx="40" cy="36" r="12" fill="var(--amber-soft)" stroke="var(--amber)" strokeWidth="3" />
      <path
        d="M40 14 v6 M40 52 v6 M18 36 h6 M56 36 h6 M24 20 l4 4 M52 48 l4 4 M56 20 l-4 4 M28 48 l-4 4"
        stroke="var(--amber)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M244 22 a16 16 0 1 0 14 24 a12 12 0 0 1 -14 -24z"
        fill="var(--amber-soft)"
        stroke="var(--amber)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M62 110 h156" stroke="var(--line)" strokeWidth="4" strokeLinecap="round" />
      {[62, 140, 218].map((cx, i) => (
        <g key={i}>
          <circle
            cx={cx}
            cy="110"
            r="26"
            fill={i === 2 ? 'var(--green)' : 'var(--card)'}
            stroke="var(--green)"
            strokeWidth="3"
          />
          <text
            x={cx}
            y="118"
            textAnchor="middle"
            fontSize="22"
            fontWeight="700"
            fill={i === 2 ? '#fff' : 'var(--green)'}
          >
            {i + 1}
          </text>
        </g>
      ))}
      <text x="62" y="158" textAnchor="middle" fontSize="12" fill="var(--muted)">
        Log
      </text>
      <text x="140" y="158" textAnchor="middle" fontSize="12" fill="var(--muted)">
        Pen
      </text>
      <text x="218" y="158" textAnchor="middle" fontSize="12" fill="var(--muted)">
        Save
      </text>
    </svg>
  ),
  3: (
    <svg viewBox="0 0 280 170" className="walk-art" aria-hidden="true">
      <rect x="30" y="20" width="76" height="132" rx="12" fill="var(--card)" stroke="var(--green)" strokeWidth="3" />
      <rect x="40" y="34" width="56" height="94" rx="4" fill="var(--green-soft)" />
      <circle cx="68" cy="140" r="4" fill="var(--green)" />
      <path d="M118 86 h50" {...stroke} />
      <path d="M160 76 l10 10 l-10 10" {...stroke} />
      <path d="M190 46 h44 l14 14 v46 h-58z" {...soft} />
      <path d="M234 46 v14 h14" {...stroke} />
      <path d="M200 80 h38 M200 94 h38" stroke="var(--green)" strokeWidth="3" strokeLinecap="round" />
      <path
        d="M186 146 a14 14 0 0 1 4 -27 a20 20 0 0 1 38 -4 a14 14 0 0 1 8 31z"
        fill="var(--card)"
        stroke="var(--muted)"
        strokeWidth="3"
        strokeLinejoin="round"
        strokeDasharray="7 6"
      />
    </svg>
  ),
}

const STEPS = 4

/** The four-screen guide. Presentational: the host below decides when it opens. */
export function Walkthrough({ open, onClose }: { open: boolean; onClose: () => void }) {
  // The panel mounts fresh each time the guide opens, so it always starts on the first screen.
  return open ? <WalkthroughPanel onClose={onClose} /> : null
}

function WalkthroughPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [i, setI] = useState(0)
  const touchX = useRef<number | null>(null)
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])
  const finish = useCallback(() => {
    write(SEEN_KEY, '1')
    write(PENDING_KEY, null)
    onClose()
  }, [onClose])
  const last = i === STEPS - 1
  const step = (i + 1) as 1 | 2 | 3 | 4
  const next = () => (last ? finish() : setI(i + 1))
  const prev = () => setI(Math.max(0, i - 1))
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current === null) return
    const dx = e.changedTouches[0].clientX - touchX.current
    touchX.current = null
    if (dx < -40) next()
    else if (dx > 40) prev()
  }
  return (
    <div className="walk" role="dialog" aria-modal="true" aria-label={t(`onboard.s${step}Title`)}>
      <div className="walk-top">
        <span className="muted small">{t('onboard.stepOf', { n: i + 1, total: STEPS })}</span>
        <button type="button" className="btn ghost" onClick={finish}>
          {t('onboard.skip')}
        </button>
      </div>
      <div
        className="walk-body"
        onTouchStart={(e) => {
          touchX.current = e.touches[0].clientX
        }}
        onTouchEnd={onTouchEnd}
      >
        {ART[i]}
        <h2>{t(`onboard.s${step}Title`)}</h2>
        <p>{t(`onboard.s${step}Body`)}</p>
      </div>
      <div className="walk-dots" aria-hidden="true">
        {Array.from({ length: STEPS }, (_, k) => (
          <i key={k} className={k === i ? 'on' : ''} />
        ))}
      </div>
      <div className="btn-row">
        {i > 0 && (
          <button type="button" className="btn big" onClick={prev}>
            {t('common.back')}
          </button>
        )}
        <button type="button" className="btn primary big" onClick={next}>
          {last ? t('onboard.start') : t('onboard.next')}
        </button>
      </div>
    </div>
  )
}

/** Mounted once in App. Opens the guide after a farm was just created, or when More asks for it. */
export function WalkthroughHost() {
  const [open, setOpen] = useState(() => read(PENDING_KEY) === '1')
  useEffect(() => {
    const on = () => setOpen(true)
    window.addEventListener(OPEN_EVENT, on)
    return () => window.removeEventListener(OPEN_EVENT, on)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  return <Walkthrough open={open} onClose={close} />
}
