import { useEffect, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { money } from '../lib/format'

export function PageHead({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const nav = useNavigate()
  return (
    <div className="page-head">
      <div className="row">
        {back && (
          <button className="back" aria-label="back" onClick={() => nav(-1)}>
            ‹
          </button>
        )}
        <h1>{title}</h1>
      </div>
      {right}
    </div>
  )
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string
  error?: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && !error && <div className="hint">{hint}</div>}
      {error && <div className="err">{error}</div>}
    </label>
  )
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />
}

export function NumberInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="number" inputMode="decimal" step="any" min="0" {...props} />
}

export function Select({
  options,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  return (
    <select {...rest}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Seg<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  className?: string
}) {
  return (
    <div className={'seg' + (className ? ' ' + className : '')} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
          type="button"
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Chips<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
}) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={'chip' + (o.value === value ? ' on' : '')}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Tile({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  tone?: 'pos' | 'neg'
}) {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className={'value ' + (tone ?? '')}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  )
}

export function Money({ v, sign }: { v: number; sign?: boolean }) {
  const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : ''
  return <span className={cls}>{money(v, { sign })}</span>
}

export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])
  if (!open) return null
  return (
    // The backdrop only relays taps on itself; Escape is handled above, so it needs no key handler.
    <div
      className="sheet-back"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="handle" />
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  )
}

/**
 * The body of a `.list` or `.timeline` row. With `onClick` it is a real button that fills the row
 * (put `clickable` on the `li`), so the row can be tabbed to and activated from the keyboard and
 * reads as a button; without one the children render in the row as they are.
 */
export function RowBody({ onClick, children }: { onClick?: () => void; children: ReactNode }) {
  if (!onClick) return <>{children}</>
  return (
    <button type="button" className="linkish" onClick={onClick}>
      {children}
    </button>
  )
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>
}

export function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'dim'; children: ReactNode }) {
  return <span className={'pill ' + tone}>{children}</span>
}

const icons = {
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
    </svg>
  ),
  animals: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 13c0-4 3.6-7 8-7s8 3 8 7v5H4z" />
      <circle cx="9" cy="12" r="1" />
      <circle cx="15" cy="12" r="1" />
      <path d="M7 6L5 3M17 6l2-3" />
    </svg>
  ),
  log: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  ),
  feed: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 7h16l-1 13H5z" />
      <path d="M8 7V4h8v3" />
    </svg>
  ),
  more: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </svg>
  ),
}

export function TabBar() {
  const { t } = useTranslation()
  const tabs: { to: string; key: keyof typeof icons }[] = [
    { to: '/', key: 'home' },
    { to: '/animals', key: 'animals' },
    { to: '/log', key: 'log' },
    { to: '/feed', key: 'feed' },
    { to: '/more', key: 'more' },
  ]
  return (
    <nav className="tabbar">
      {tabs.map((tab) => (
        <NavLink key={tab.key} to={tab.to} end={tab.to === '/'} className={({ isActive }) => (isActive ? 'on' : '')}>
          {icons[tab.key]}
          <span>{t(`tabs.${tab.key}`)}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export function CostBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0)
  return (
    <div>
      <div className="bar">
        {total > 0 &&
          parts.map(
            (p) =>
              p.value > 0 && (
                <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
              ),
          )}
      </div>
      <div className="legend">
        {parts.map((p) => (
          <span key={p.label}>
            <i style={{ background: p.color }} />
            {p.label} {money(p.value)}
          </span>
        ))}
      </div>
    </div>
  )
}
