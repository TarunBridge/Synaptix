import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PointerEvent as ReactPointerEvent, ReactNode, SVGProps } from 'react'

const s = (p: SVGProps<SVGSVGElement>) => ({
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, ...p,
})

export const Icon = {
  home: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.5V20h13V9.5" /><path d="M9.8 20v-5.4h4.4V20" /></svg>),
  health: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M3 12.5h4l2-4.5 3 9 2.5-6 1.8 3.5H21" /></svg>),
  calm: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><circle cx="12" cy="12" r="3.2" /><path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" opacity=".6" /></svg>),
  train: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M6.5 3.5 4 6l9.5 9.5" /><path d="m13.5 15.5 2.6 2.6a2 2 0 0 0 2.8-2.8L16.3 12.7" /><path d="m4 6 2.2 2.2" /><path d="M20 4.5 9.5 15" /><circle cx="6" cy="19" r="2" /></svg>),
  scores: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M5 20V11M12 20V5M19 20v-6" /><path d="M3 20h18" /></svg>),
  profile: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><circle cx="12" cy="8.2" r="3.6" /><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" /></svg>),
  back: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M15 5l-7 7 7 7" /></svg>),
  eye: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3.1" /></svg>),
  eyeOff: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M9.9 5.8A9.3 9.3 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.8 3.6" /><path d="M6.5 7.7A16.8 16.8 0 0 0 2.5 12S6 18.5 12 18.5a9.4 9.4 0 0 0 3.6-.7" /><path d="M9.9 9.9a3.1 3.1 0 0 0 4.3 4.3" /><path d="M3.5 3.5l17 17" /></svg>),
  close: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M6 6l12 12M18 6 6 18" /></svg>),
  chev: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M9 5l7 7-7 7" /></svg>),
  check: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M4.5 12.5l5 5 10-11" /></svg>),
  shield: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M12 3l7 3v5.5c0 4.3-2.9 8-7 9.5-4.1-1.5-7-5.2-7-9.5V6z" /><path d="m9 12 2 2 4-4" /></svg>),
  lock: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><rect x="4.5" y="10" width="15" height="10.5" rx="2.5" /><path d="M8 10V7.5a4 4 0 0 1 8 0V10" /></svg>),
  lab: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M9.5 3v6.2L4.8 17a2.4 2.4 0 0 0 2 3.6h10.4a2.4 2.4 0 0 0 2-3.6l-4.7-7.8V3" /><path d="M8 3h8M7.2 14.5h9.6" /></svg>),
  lung: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M12 3v9" /><path d="M12 12c0-2 1.2-3 2.4-3 2.2 0 3.6 3 3.6 6.4V19a2 2 0 0 1-2.6 1.9l-1.6-.5A2 2 0 0 1 12 18.5z" /><path d="M12 12c0-2-1.2-3-2.4-3C7.4 9 6 12 6 15.4V19a2 2 0 0 0 2.6 1.9l1.6-.5A2 2 0 0 0 12 18.5z" /></svg>),
  trend: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M3 17l5.5-5.5 3.5 3.5L21 6" /><path d="M15.5 6H21v5.5" /></svg>),
  bell: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5z" /><path d="M10 19a2.2 2.2 0 0 0 4 0" /></svg>),
  wind: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M3 8.5h9.5A2.75 2.75 0 1 0 9.8 5" /><path d="M3 13h13a2.75 2.75 0 1 1-2.7 3.3" /></svg>),
  spark: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /></svg>),
  flame: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M12 3s5 4.2 5 8.7A5 5 0 0 1 7 12c0-1.6.7-3 1.6-4 .2 1.3 1 2.2 1.9 2.2 1.4 0 1.5-1.9 1.5-7.2z" /></svg>),
  trophy: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 5.5H4.5V7a3 3 0 0 0 3 3M17 5.5h2.5V7a3 3 0 0 1-3 3" /><path d="M9.5 20h5M12 14v6" /></svg>),
  doc: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z" /><path d="M13.5 3v5.5H19" /></svg>),
  device: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>),
  logout: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M14 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14" /><path d="M17 8.5 20.5 12 17 15.5M20 12H10" /></svg>),
  alert: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M12 4 2.8 20h18.4z" /><path d="M12 10v4.5M12 17.4v.2" /></svg>),
  info: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8v.2" /></svg>),
  history: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" /><path d="M3.5 4.5V10H9" /><path d="M12 8v4.4l3 1.8" /></svg>),
  key: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8 2 2-1.6 1.6L21 9.2 18.6 11.6l-1.6-1.6-2 2-2-2" /></svg>),
  target: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r=".8" fill="currentColor" /></svg>),
  clock: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5.3l3.2 1.9" /></svg>),
  building: (p: SVGProps<SVGSVGElement>) => (<svg {...s(p)}><path d="M4 21V6l8-3 8 3v15" /><path d="M2.5 21h19M9 21v-4.5h6V21" /><path d="M8.5 9h1.5M14 9h1.5M8.5 12.5H10M14 12.5h1.5" /></svg>),
}

export function Card({ children, className = '', onClick, ...rest }: {
  children: ReactNode; className?: string; onClick?: () => void
} & Record<string, unknown>) {
  return (
    <div className={`card ${onClick ? 'card--tap' : ''} ${className}`} onClick={onClick} {...rest}>
      {children}
    </div>
  )
}

export function Button({ children, variant = 'primary', size, ...rest }: {
  children: ReactNode
  variant?: 'primary' | 'ghost' | 'quiet' | 'danger'
  size?: 'sm' | 'wide'
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const v = { primary: '', ghost: 'btn--ghost', quiet: 'btn--quiet', danger: 'btn--danger' }[variant]
  const z = size === 'sm' ? 'btn--sm' : size === 'wide' ? 'btn--wide' : ''
  return <button className={`btn ${v} ${z}`} {...rest}>{children}</button>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label className="label">{label}</label>
      {children}
      {hint && <div className="tiny faint">{hint}</div>}
    </div>
  )
}

/**
 * Password input with a reveal toggle.
 *
 * Exists so the seven password fields across onboarding, login, recovery,
 * account and the admin console behave identically. Three of them had a
 * text "Show"/"Hide" button, four had no way to check what had been typed
 * at all - which on a phone keyboard is where most sign-in failures come
 * from.
 *
 * The button is aria-labelled and type="button": inside a form, a bare
 * <button> submits, so revealing the password would have sent the form.
 */
export function PasswordInput({
  value, onChange, placeholder, autoComplete = 'current-password', id, onEnter,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  autoComplete?: string
  id?: string
  onEnter?: () => void
}) {
  const [show, setShow] = useState(false)
  const Eye = show ? Icon.eyeOff : Icon.eye
  return (
    <div className="pw">
      <input
        id={id}
        className="input pw__input"
        type={show ? 'text' : 'password'}
        autoComplete={autoComplete}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) onEnter() }}
      />
      <button
        type="button"
        className="pw__toggle"
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        onClick={() => setShow((v) => !v)}
      >
        <Eye width={18} height={18} />
      </button>
    </div>
  )
}

export function Steps({ total, current }: { total: number; current: number }) {
  return (
    <div className="steps">
      {Array.from({ length: total }, (_, i) => <span key={i} data-done={i <= current} />)}
    </div>
  )
}

export function Bar({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'calm' | 'watch' | 'urgent' }) {
  return (
    <div className={`bar ${tone !== 'accent' ? `bar--${tone}` : ''}`}>
      <div className="bar__fill" style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} />
    </div>
  )
}

export function Blocks({ value, count = 10 }: { value: number; count?: number }) {
  const on = Math.round(value * count)
  return <div className="blocks">{Array.from({ length: count }, (_, i) => <span key={i} data-on={i < on} />)}</div>
}

export function Metric({ label, value }: { label: string; value: ReactNode }) {
  return <div className="metric"><span className="small dim">{label}</span><span className="metric__v">{value}</span></div>
}

/** Marks a value the team still has to supply. Visible on purpose. */
export function FillIn({ children }: { children: ReactNode }) {
  return <div className="fillnote">{children}</div>
}

export function Sheet({ children, onClose, title }: { children: ReactNode; onClose: () => void; title?: string }) {
  /*
   * Where this renders matters more than how it looks.
   *
   * The sheet used to render inline, inside .viewport - and .viewport carries
   * `zoom: var(--font-scale)` for the text-size setting. In Chromium a zoom
   * other than 1 rescales the containing block of `position: fixed`
   * descendants, so .scrim's `inset: 0; height: 100dvh` resolved to
   * 100dvh / font-scale. At the largest text size the overlay covered only
   * the top two thirds of the screen: the sheet appeared pinned near the
   * top with a band of undimmed page visible beneath it, exactly as
   * reported. At scale 1 it looked correct, which is why it survived.
   *
   * A portal into .phone__screen takes the sheet out of the zoomed subtree
   * entirely, so the overlay is always one full screen. The scale is then
   * re-applied to the sheet's contents only, through .sheet__scale, which
   * leaves the box geometry alone.
   */
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [drag, setDrag] = useState(0)
  const dragFrom = useRef<number | null>(null)
  const startedAt = useRef(0)

  useEffect(() => {
    setHost(document.querySelector<HTMLElement>('.phone__screen') ?? document.body)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  /*
   * Drag the handle down to dismiss.
   *
   * The grab bar has always looked draggable and never was, which invites a
   * swipe that does nothing. Release past 110px, or flick faster than
   * 0.6px/ms, and the sheet goes; anything less snaps back.
   */
  const onPointerDown = (e: ReactPointerEvent) => {
    dragFrom.current = e.clientY
    startedAt.current = performance.now()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    if (dragFrom.current === null) return
    setDrag(Math.max(0, e.clientY - dragFrom.current))
  }
  const onPointerUp = () => {
    if (dragFrom.current === null) return
    const velocity = drag / Math.max(1, performance.now() - startedAt.current)
    dragFrom.current = null
    if (drag > 110 || velocity > 0.6) onClose()
    else setDrag(0)
  }

  if (!host) return null

  return createPortal(
    <div className="scrim" onClick={onClose} role="presentation">
      <div
        className="sheet"
        data-dragging={drag > 0}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
        onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label={title}
      >
        <div className="sheet__scale">
          {/* Sticky, so a long sheet can always be dismissed. The grab handle
              alone was not a control: on the authenticator screen the content
              was taller than the sheet, so scrolling back to the scrim was
              the only way out and on some screens not possible at all. */}
          <div
            className="sheet__bar"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <div className="sheet__grab" />
            <button className="sheet__close" onClick={onClose} aria-label="Close">
              <Icon.close width={16} height={16} />
            </button>
          </div>
          {title && <h2 style={{ marginBottom: 14 }}>{title}</h2>}
          {children}
        </div>
      </div>
    </div>,
    host,
  )
}

export function timeAgo(ts: number): string {
  const d = Date.now() - ts
  if (d < 6e4) return 'Just now'
  if (d < 36e5) return `${Math.floor(d / 6e4)} min ago`
  if (d < 864e5) return `${Math.floor(d / 36e5)} hour${Math.floor(d / 36e5) > 1 ? 's' : ''} ago`
  const days = Math.floor(d / 864e5)
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  return new Date(ts).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })
}

export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function fmtDateTime(ts: number): string {
  return new Date(ts).toLocaleString('en-ZA', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export function greeting(): string {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}
