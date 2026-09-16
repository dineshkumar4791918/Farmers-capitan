import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Where a collapsed banner is remembered. Per-phone, so it never goes near the sync tables. */
const bannerKey = (id: string) => `fc:banner:${id}`

function bannerCollapsed(id: string): boolean {
  // Storage throws in a private window and can be blocked outright; a banner is not worth a crash.
  try {
    return localStorage.getItem(bannerKey(id)) === '1'
  } catch {
    return false
  }
}

function setBannerCollapsed(id: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(bannerKey(id), '1')
    else localStorage.removeItem(bannerKey(id))
  } catch {
    /* nothing to remember on a phone that refuses storage */
  }
}

/**
 * A Home banner that collapses instead of disappearing. The banners keep their own hide
 * buttons; this watches the slot and, once the banner has taken itself off the screen,
 * leaves one line naming it with a way back. `when` says the banner is relevant at all
 * (no demo farm, no line about a demo farm), and `onShow` undoes whatever the banner
 * itself remembered so that tapping the line really does bring it back.
 */
export function CollapsingBanner({
  id,
  label,
  when,
  onShow,
  children,
}: {
  id: string
  label: string
  when: boolean
  onShow?: () => void
  /** A banner with its own hide button gets `hide` to call instead of unmounting itself. */
  children: ReactNode | ((hide: () => void) => ReactNode)
}) {
  const { t } = useTranslation()
  const slot = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(() => bannerCollapsed(id))
  // Remount key: showing the banner again has to reset the hidden flag it holds in its own state.
  const [gen, setGen] = useState(0)
  const hide = () => {
    setBannerCollapsed(id, true)
    setCollapsed(true)
  }
  useEffect(() => {
    const el = slot.current
    if (!el) return
    const check = () => {
      if (el.childElementCount === 0) {
        setBannerCollapsed(id, true)
        setCollapsed(true)
      }
    }
    check()
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true })
    return () => mo.disconnect()
  }, [id, collapsed, gen])

  if (!when) return null
  if (collapsed)
    return (
      <button
        type="button"
        className="banner mini row between"
        onClick={() => {
          setBannerCollapsed(id, false)
          onShow?.()
          setGen((g) => g + 1)
          setCollapsed(false)
        }}
      >
        <span className="grow">{label}</span>
        <span className="more">{t('home.show')}</span>
      </button>
    )
  return (
    <div ref={slot} key={gen}>
      {typeof children === 'function' ? children(hide) : children}
    </div>
  )
}
