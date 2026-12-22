import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type SelectHTMLAttributes,
  type InputHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { dateDisplay, money } from '../lib/format'
import { FARM_PATHS, farmTabPath, rememberFarmTab, subscribeFarmTab, type FarmHalf } from '../lib/farmTab'
import type { Keeps } from '../db/types'
import { sheetGeometry, type SheetGeometry } from '../lib/viewport'
import { useEnterSaves } from '../lib/enterSaves'
import { useIsWide, useSheetIsDialog } from '../lib/wide'
import { Glyph } from './glyphs'

/**
 * Icons a page header action can use. Same inline-SVG style as the tab bar: a 24-box
 * stroked path that takes its colour from the button.
 */
export const headIcons = {
  add: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M4 20h4l10-10-4-4L4 16z" />
      <path d="M14 6l4 4" />
    </svg>
  ),
  list: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  ),
  share: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M12 16V4M8 8l4-4 4 4" />
      <path d="M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10l1.4 1.4m0-12.8l-1.4 1.4m-10 10l-1.4 1.4" />
    </svg>
  ),
} as const

export interface HeadAction {
  icon: keyof typeof headIcons
  /** Accessible name of the button: what the old text button said, e.g. "Add feed item". */
  label: string
  onClick: () => void
  primary?: boolean
  disabled?: boolean
}

/**
 * A page header: the title takes the full width and truncates on one line; up to two
 * compact 44px icon buttons sit beside it. Prefer `actions` over `right`: two text
 * buttons beside a title wrap the title at 360 px, which is what `actions` exists to
 * stop. Each action's `label` becomes the button's aria-label, so a page can swap a
 * text button for an icon without changing what getByRole('button', { name }) finds.
 */
export function PageHead({
  title,
  back,
  right,
  actions,
}: {
  title: string
  back?: boolean
  right?: ReactNode
  actions?: HeadAction[]
}) {
  const nav = useNavigate()
  return (
    <div className="page-head">
      <div className="head-title">
        {back && (
          <button className="back go-back" aria-label="back" onClick={() => nav(-1)}>
            ‹
          </button>
        )}
        <h1>{title}</h1>
      </div>
      {(actions?.length || right) && (
        <div className="head-actions">
          {actions?.map((a) => (
            <button
              key={a.label}
              type="button"
              className={'icon-btn' + (a.primary ? ' primary' : '')}
              aria-label={a.label}
              title={a.label}
              disabled={a.disabled}
              onClick={a.onClick}
            >
              {headIcons[a.icon]}
            </button>
          ))}
          {right}
        </div>
      )}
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

/**
 * A number field for money, weights and counts. It opens the decimal keypad and shows a
 * "done" return key. Pass an empty string for "not filled in yet" — never the string
 * "0", which reads as a real answer the farmer then has to clear.
 */
export function NumberInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="number" inputMode="decimal" enterKeyHint="done" step="any" min="0" {...props} />
}

/**
 * A date field. The native input keeps the picker and the value stays ISO (yyyy-mm-dd),
 * but the value is read back as dd/mm/yyyy: Chromium shows mm/dd/yyyy whatever the page
 * or element language says, so the reading is painted over the native text and hides
 * while the field has focus. Drop-in for a bare <input type="date"> inside <Field>.
 *
 * The reading is drawn by CSS from `data-view` (`.datefield::after` in styles.css), not by a
 * span in the markup: a span sat inside the wrapping `<label class="field">` and joined its
 * `textContent`, so the label read "Datedd/mm/yyyy" and every test matching the label's text
 * had to loosen to a prefix. Generated content is outside the text content and outside the
 * accessible tree, so the label reads "Date" again while the pixels are unchanged.
 */
export function DateField(props: InputHTMLAttributes<HTMLInputElement>) {
  const { value, className, ...rest } = props
  const iso = typeof value === 'string' ? value : ''
  const shown = dateDisplay(iso)
  return (
    <div className="datefield" data-view={shown || 'dd/mm/yyyy'} data-empty={shown ? undefined : ''}>
      <input type="date" className={className} value={value} {...rest} />
    </div>
  )
}

/**
 * A photo field: an "Add photo" button instead of the browser's grey Choose File, and a
 * thumbnail with Remove once a picture is chosen. The file input keeps its type, accept
 * and capture semantics and stays labelled, only visually hidden.
 *
 * AnimalForm adopts it by replacing its <input type="file"> block with:
 *   <PhotoField label={...} value={v.photo} onPick={async (f) => set('photo', await shrinkPhoto(f))}
 *               onClear={() => set('photo', undefined)} />
 */
export function PhotoField({
  label,
  value,
  onPick,
  onClear,
  hint,
}: {
  label: string
  value?: Blob | string
  onPick: (file: File) => void | Promise<void>
  onClear: () => void
  hint?: string
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const src = useMemo(() => (value instanceof Blob ? URL.createObjectURL(value) : (value ?? '')), [value])
  useEffect(() => {
    if (value instanceof Blob && src) return () => URL.revokeObjectURL(src)
  }, [value, src])
  return (
    // Not a <label>: a label would re-open the file picker when Remove is tapped.
    <div className="field">
      <span>{label}</span>
      <div className="photofield">
        <input
          ref={ref}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            setBusy(true)
            try {
              await onPick(f)
            } finally {
              setBusy(false)
              e.target.value = ''
            }
          }}
        />
        {src && <img className="thumb" src={src} alt="" />}
        <button type="button" className="btn" disabled={busy} onClick={() => ref.current?.click()}>
          <Glyph name="camera" /> {t('common.addPhoto')}
        </button>
        {src && (
          <button type="button" className="btn ghost" onClick={onClear}>
            {t('common.remove')}
          </button>
        )}
      </div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

/**
 * A choice drawn as tiles or as a segmented control (docs/REDESIGN.md): the species of an animal
 * as pictures, a two- or three-way question as segments. Radio inputs under the hood, inside a
 * `.field` with the same `<span>` label as every other control, so a screen reader hears a
 * labelled group and the browser tests find it where they find a select. With `icons` on the
 * options the tiles are drawn; without, the segments.
 */
export function ChoiceField<T extends string>({
  label,
  value,
  onChange,
  options,
  hint,
  error,
  name,
}: {
  label: string
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; icon?: string }[]
  hint?: string
  error?: string
  name?: string
}) {
  const autoName = useId()
  const group = name ?? autoName
  const tiles = options.some((o) => o.icon)
  return (
    <div className="field choice" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div className={tiles ? 'choice-tiles' : 'seg-choice'}>
        {options.map((o) => (
          <label key={o.value} className={o.value === value ? 'on' : ''}>
            <input
              type="radio"
              name={group}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
            />
            {o.icon && <img src={o.icon} alt="" width={32} height={32} />}
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && !error && <div className="hint">{hint}</div>}
      {error && <div className="err">{error}</div>}
    </div>
  )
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

/**
 * The two halves of the Farm tab (item 21): Animals and Crops, at the top of both screens on a
 * farm that keeps both. Showing it remembers the half, however the farmer got there.
 */
export function FarmSwitch({ on }: { on: FarmHalf }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  useEffect(() => rememberFarmTab(on), [on])
  return (
    <Seg
      className="farm-switch"
      value={on}
      onChange={(half) => {
        rememberFarmTab(half)
        nav(`/${half}`)
      }}
      options={[
        { value: 'animals', label: t('tabs.animals') },
        { value: 'crops', label: t('tabs.crops') },
      ]}
    />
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

/**
 * A bottom sheet for a quick log of four fields or fewer (item 12: anything bigger is a page).
 * On a wide screen with a mouse it is a centred dialog (styles.wide.css): no on-screen keyboard, so
 * none of the geometry below runs. A wide touch screen keeps the bottom sheet and its geometry. On
 * either, Enter in a field saves.
 *
 * Keyboard safety, rewritten in item 14 after the owner opened "Update rate" on an iPhone and got
 * the sheet's handle and title at the top of the screen with the undimmed Home page below them,
 * the rate field out of sight until the sheet was scrolled. Four things were wrong, and each is
 * fixed here rather than papered over:
 *
 *  1. The overlay was rendered where the page put it, inside `.shell-main`, the app's one
 *     scroller. A `position: fixed` descendant of a scrolling box is the classic iOS
 *     misbehaviour — the overlay scrolls with the page instead of covering it — and the backdrop
 *     also picked up a 12px top margin from `.stack > * + *`, which left a bright strip of page
 *     above every sheet even in Chromium. It now goes through a portal onto `document.body`,
 *     outside every scroller and every layout rule meant for a page's children.
 *  2. The backdrop was sized to the visible box, so anything the box did not cover stayed bright.
 *     It now starts at the top of the layout viewport and is never shorter than it, whatever the
 *     VisualViewport reports (lib/viewport.ts). Too tall costs nothing — the extra is off screen.
 *  3. `max-height: 92%` was a share of the backdrop, and the backdrop was a share of the window.
 *     The cap is now 92% of the VISIBLE box in pixels, and the sheet is pushed up off the
 *     backdrop's bottom edge until it rests on the bottom of that box.
 *  4. The action row could scroll out of reach. `.sheet > .btn-row:last-child` is sticky in
 *     styles.css, so Cancel and Save are on screen the moment the sheet opens however tall it is.
 *  5. That sticky row then made the sheet too tall — the last fault the owner found, a band of
 *     empty sheet under Cancel and Save running down to the keypad. It was the sheet's own box,
 *     not the page showing through: the sheet's bottom edge measures exactly onto the bottom of
 *     the visible box in every reading, so there is nowhere for the page to show. The row's
 *     sticky offset and the sheet's bottom padding were each one home-indicator inset, 100px of
 *     empty sheet on an iPhone. The offset is now 0 (styles.css says why), and the inset itself
 *     is dropped while a keyboard is up, through `--sheet-safe` set below.
 *
 * The three orders the owner can do this in all end in the same place, because the geometry is
 * recomputed from `visualViewport` on every resize and scroll it reports: sheet first then
 * keyboard, keyboard first then sheet, and the keyboard closing with the sheet still open (the
 * geometry goes back to null and the stylesheet's `inset: 0` takes over again).
 */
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
  const [geo, setGeo] = useState<SheetGeometry | null>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const wide = useIsWide()
  const isDialog = useSheetIsDialog()
  useEnterSaves('.sheet', open && wide)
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

  // The visible box, kept in step with the keyboard. iOS reports the keyboard as a `resize` of
  // the visual viewport and its own shifting of that viewport as a `scroll`, and both change
  // where the bottom of the visible box is, so both are listened for.
  useEffect(() => {
    if (!open || isDialog) return
    const vv = window.visualViewport
    const sync = () => setGeo(sheetGeometry(vv, window.innerHeight))
    sync()
    vv?.addEventListener('resize', sync)
    vv?.addEventListener('scroll', sync)
    window.addEventListener('resize', sync)
    window.addEventListener('scroll', sync)
    return () => {
      vv?.removeEventListener('resize', sync)
      vv?.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      window.removeEventListener('scroll', sync)
      setGeo(null)
    }
  }, [open, isDialog])

  // The keyboard opens a frame or two after the focus, so the scroll waits for the box to settle,
  // and re-reads the geometry at the same time in case the browser reported no event of its own.
  useEffect(() => {
    if (!open || isDialog) return
    const el = sheetRef.current
    if (!el) return
    let timer = 0
    const onFocus = (e: FocusEvent) => {
      const target = e.target
      if (!(target instanceof HTMLElement)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setGeo(sheetGeometry(window.visualViewport, window.innerHeight))
        target.scrollIntoView({ block: 'nearest' })
      }, 150)
    }
    el.addEventListener('focusin', onFocus)
    return () => {
      el.removeEventListener('focusin', onFocus)
      window.clearTimeout(timer)
    }
  }, [open, isDialog])

  if (!open) return null
  return createPortal(
    // The backdrop only relays taps on itself; Escape is handled above, so it needs no key handler.
    <div
      className="sheet-back"
      role="presentation"
      style={geo ? { top: 0, height: geo.backdropHeight, bottom: 'auto' } : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        ref={sheetRef}
        style={
          geo
            ? ({
                marginBottom: geo.sheetBottom,
                maxHeight: geo.sheetMaxHeight,
                // A keyboard under the sheet means its bottom edge is the keyboard's top edge, so
                // the home-indicator inset its last row reserves is empty sheet. See styles.css.
                ...(geo.keyboardInset > 0 ? { '--sheet-safe': '0px' } : {}),
              } as CSSProperties)
            : undefined
        }
      >
        <div className="handle" />
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>,
    document.body,
  )
}

/**
 * The body of a `.list` or `.timeline` row. With `onClick` it is a real button that fills the row
 * (put `clickable` on the `li`), so the row can be tabbed to and activated from the keyboard and
 * reads as a button; without one the children render in the row as they are. `current` marks the
 * row whose page is open beside the list on a wide screen (SplitRoute).
 */
export function RowBody({
  onClick,
  current,
  children,
}: {
  onClick?: () => void
  current?: boolean
  children: ReactNode
}) {
  if (!onClick) return <>{children}</>
  return (
    <button type="button" className="linkish" aria-current={current || undefined} onClick={onClick}>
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

/* Lucide-style tab glyphs (docs/REDESIGN.md): house, barn, paw-print, wheat, a plus, an ellipsis. */
const icons = {
  home: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
    </svg>
  ),
  farm: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 21V10l3-5 6-2 6 2 3 5v11z" />
      <path d="M8 21v-8h8v8" />
      <path d="m8 13 8 8M16 13l-8 8" />
    </svg>
  ),
  animals: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="11" cy="4" r="2" />
      <circle cx="18" cy="8" r="2" />
      <circle cx="20" cy="16" r="2" />
      <path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z" />
    </svg>
  ),
  log: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  feed: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 22 16 8" />
      <path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
      <path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
      <path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
      <path d="M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4Z" />
    </svg>
  ),
  crops: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 22V10" />
      <path d="M12 14c0-4-3-7-7-7 0 4 3 7 7 7Z" />
      <path d="M12 10c0-4 3-7 7-7 0 4-3 7-7 7Z" />
    </svg>
  ),
  inputs: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 8h12l-1 12H7z" />
      <path d="M9 8V5a3 3 0 0 1 6 0v3" />
    </svg>
  ),
  products: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="m3 8 9 5 9-5" />
      <path d="M12 13v8" />
    </svg>
  ),
  more: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </svg>
  ),
}

/**
 * The five tabs, which are what the farm keeps (item 15), with Log always in the middle: it is
 * the raised button of the redesign (docs/REDESIGN.md), and a thumb finds the middle without
 * looking.
 *
 * A farm of goats is the app as it was. A farm of only crops has no herd and no feed session,
 * so Animals becomes Crops and Feed becomes Inputs — the same two screens, named for what is on
 * them. A farm that keeps both has one Farm tab for the two, with FarmSwitch at the top of each
 * screen, which leaves Feed its slot (item 21).
 *
 * A farm that makes products has Products in that fourth slot, whatever it keeps, and Feed or
 * Inputs moves under More (item 22).
 */
export function tabsFor(
  keeps: Keeps | undefined,
  makesProducts = false,
): { to: string; key: keyof typeof icons; icon: ReactNode }[] {
  const tab = (to: string, key: keyof typeof icons) => ({ to, key, icon: icons[key] })
  const home = tab('/', 'home')
  const log = tab('/log', 'log')
  const more = tab('/more', 'more')
  const fourth = makesProducts ? tab('/products', 'products') : tab('/feed', keeps === 'crops' ? 'inputs' : 'feed')
  if (keeps === 'crops') return [home, tab('/crops', 'crops'), log, fourth, more]
  if (keeps === 'both') return [home, tab(farmTabPath(), 'farm'), log, fourth, more]
  return [home, tab('/animals', 'animals'), log, fourth, more]
}

export function TabBar({ keeps, makesProducts }: { keeps?: Keeps; makesProducts?: boolean }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  // Redraws the bar when the remembered half changes, so the Farm tab's link is never stale.
  useSyncExternalStore(subscribeFarmTab, farmTabPath)
  const onFarm = FARM_PATHS.farm.test(pathname)
  return (
    <nav className="tabbar">
      {tabsFor(keeps, makesProducts).map((tab) =>
        // Not a NavLink: the Farm tab is current on screens its own address does not cover.
        tab.key === 'farm' ? (
          <Link key={tab.key} to={tab.to} className={onFarm ? 'on' : ''} aria-current={onFarm ? 'page' : undefined}>
            {icons[tab.key]}
            <span>{t(`tabs.${tab.key}`)}</span>
          </Link>
        ) : (
          <NavLink
            key={tab.key}
            to={tab.to}
            end={tab.to === '/'}
            className={({ isActive }) => (tab.key === 'log' ? 'centre' : '') + (isActive ? ' on' : '')}
          >
            {tab.key === 'log' ? <i aria-hidden="true">{icons.log}</i> : icons[tab.key]}
            <span>{t(`tabs.${tab.key}`)}</span>
          </NavLink>
        ),
      )}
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
