import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const Ctx = createContext<(msg: string) => void>(() => {})

/**
 * What the toast must never cover: the button the farmer is reaching for. The setup screen's Start
 * button sits exactly where the toast lands (the tab bar is not there to hold the strip open), so
 * "Ready to work offline." used to come down on top of it.
 */
const PRIMARY = '.btn.primary, .btn.big, .form-bar'
/** Clearance kept between the toast and a primary action before the toast is counted as covering it. */
const GAP = 8

function coversPrimary(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect()
  for (const node of document.querySelectorAll(PRIMARY)) {
    const b = node.getBoundingClientRect()
    if (b.width <= 0 || b.height <= 0) continue
    if (b.bottom > r.top - GAP && b.top < r.bottom + GAP && b.right > r.left && b.left < r.right) return true
  }
  return false
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [atTop, setAtTop] = useState(false)
  const box = useRef<HTMLDivElement | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const show = useCallback((m: string) => {
    setMsg(m)
    setAtTop(false)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 1800)
  }, [])
  // Measured, not guessed, and before the browser paints: the toast is drawn in its usual place,
  // and if a primary action is under it there it moves to the top of the screen for this message.
  useLayoutEffect(() => {
    if (msg && box.current && coversPrimary(box.current)) setAtTop(true)
  }, [msg])
  return (
    <Ctx.Provider value={show}>
      {children}
      {msg && (
        <div className={atTop ? 'toast toast-top' : 'toast'} ref={box} role="status">
          {msg}
        </div>
      )}
    </Ctx.Provider>
  )
}

export function useToast() {
  return useContext(Ctx)
}
