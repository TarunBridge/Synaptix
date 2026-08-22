import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { GreenCross, Scalpel, TRAY_ICONS, type TrayIconName } from './icons'
import { bowl as bowlSrc, tray as traySrc } from '../../assets/instruments'
import './tray.css'

export interface TrayTab {
  key: string
  label: string
  path: string
  /** Which engraved instrument fills this slot. */
  trayIcon: TrayIconName
}

interface Props {
  /** Accepts the shared TabDef arrays; only these fields are read. */
  tabs: readonly TrayTab[]
  /** Shows an alert pip on Profile and on the closed button. */
  alertOnProfile?: boolean
}

/* ────────────────────────────────────────────────────────────
   Spring, ported from androidx SpringAnimation.

   Java:  spring.getSpring().setStiffness(SpringForce.STIFFNESS_LOW)  // 200
          spring.getSpring().setDampingRatio(0.68f)

   Android integrates a damped harmonic oscillator with mass = 1, so the
   same constants reproduce the same motion here.
   ──────────────────────────────────────────────────────────── */
const STIFFNESS_LOW = 200
const DAMPING_RATIO = 0.68
// Thresholds for a normalised 0..1 value rather than pixels.
const REST_DELTA = 0.0015
const REST_SPEED = 0.008

function useSpring(target: number, enabled: boolean) {
  const [value, setValue] = useState(target)
  const state = useRef({ x: target, v: 0, raf: 0 })

  useEffect(() => {
    if (!enabled) { state.current.x = target; state.current.v = 0; setValue(target); return }

    const c = 2 * DAMPING_RATIO * Math.sqrt(STIFFNESS_LOW)
    let last = performance.now()

    const step = (now: number) => {
      const s = state.current
      // Clamp and substep so a dropped frame cannot destabilise the integrator.
      let dt = Math.min((now - last) / 1000, 0.064)
      last = now
      const steps = Math.max(1, Math.ceil(dt / 0.004))
      const h = dt / steps
      for (let i = 0; i < steps; i++) {
        const a = -STIFFNESS_LOW * (s.x - target) - c * s.v
        s.v += a * h
        s.x += s.v * h
      }
      if (Math.abs(s.x - target) < REST_DELTA && Math.abs(s.v) < REST_SPEED) {
        s.x = target; s.v = 0
        setValue(target)
        return
      }
      setValue(s.x)
      s.raf = requestAnimationFrame(step)
    }

    state.current.raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(state.current.raf)
  }, [target, enabled])

  return value
}

/* ──────────────────────────────────────────────────────────── */

const BOWL = 64            // tray button diameter; matches --tray-button
/**
 * Corner radius the reveal ends on.
 *
 * Not the CSS 42px. The tray is drawn by a 9-slice border-image whose corners
 * render at the border width — about 22px — so clipping at 42px cut a chord
 * across each corner of the photograph and left them looking chopped flat.
 */
const TRAY_R = 22
const CLOSE_BEAT = 220     // brief beat so the pressed state reads before stowing

/**
 * The tray is revealed out of the bowl rather than slid up from off-screen.
 *
 * Both sit on the same bottom edge and share a horizontal centre, so a clip
 * that starts as the bowl's exact footprint and opens outwards reads as the
 * tray unfolding from inside the dish. Clipping rather than scaling matters:
 * scaling would squash the photograph and the instruments on the way out,
 * whereas a clip reveals them already at their final size.
 */
function revealClip(raw: number): string {
  // The spring overshoots past 1; clamp so the inset never goes negative.
  const t = Math.max(0, Math.min(1, raw))
  const k = 1 - t
  const top = `calc((100% - ${BOWL}px) * ${k})`
  const side = `calc((50% - ${BOWL / 2}px) * ${k})`
  const radius = `${BOWL / 2 + (TRAY_R - BOWL / 2) * t}px`
  return `inset(${top} ${side} 0px ${side} round ${radius})`
}

export default function SurgicalTray({ tabs, alertOnProfile }: Props) {
  const nav = useNavigate()
  const { pathname } = useLocation()

  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)   // tray in the DOM (visibility)
  const [springOn, setSpringOn] = useState(false)
  const closeTimer = useRef<number | undefined>(undefined)
  const openFrame = useRef(0)

  // 0 = fully inside the bowl, 1 = fully open. Damping 0.68 overshoots
  // slightly past 1, which is the pop.
  const t = useSpring(open ? 1 : 0, springOn)
  const settled = open && t >= 0.999

  const activeIndex = tabs.findIndex((t) => pathname.startsWith(t.path))

  /*
   * Opening and closing are both deferred — the open by one frame so the
   * reveal has a 0 state to animate from, the close by 420ms so the tray is
   * only unmounted once it has finished retracting. Tapping faster than
   * either delay used to interleave them:
   *
   *   close, then open within 420ms → the stale unmount timer fired and set
   *   mounted = false while open was true. The tray and its button vanished
   *   (the button is hidden whenever open), and only the scalpel — a sibling
   *   that never reads mounted — was left on screen.
   *
   *   open, then close within one frame → the queued frame set open = true
   *   after the close had already been processed, leaving the same state.
   *
   * Each entry point now cancels the other's pending work, and the effect
   * below enforces the invariant outright: open implies mounted.
   */
  const openTray = useCallback(() => {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = undefined
    cancelAnimationFrame(openFrame.current)
    setMounted(true)
    setSpringOn(true)
    openFrame.current = requestAnimationFrame(() => setOpen(true))
  }, [])

  const closeTray = useCallback(() => {
    cancelAnimationFrame(openFrame.current)
    openFrame.current = 0
    setOpen(false)
    window.clearTimeout(closeTimer.current)
    // Java: trayContainer set INVISIBLE on animation end (240ms)
    closeTimer.current = window.setTimeout(() => { setMounted(false); setSpringOn(false) }, 420)
  }, [])

  // An open tray is always mounted. Cheap insurance against any future
  // ordering bug reproducing the invisible-tray state.
  useEffect(() => { if (open) { setMounted(true); setSpringOn(true) } }, [open])

  const toggle = () => (open ? closeTray() : openTray())

  // Java: handleBackPressed() — the tray consumes the dismiss gesture.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTray() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, closeTray])

  useEffect(() => () => {
    window.clearTimeout(closeTimer.current)
    cancelAnimationFrame(openFrame.current)
  }, [])

  const onItemClick = (tab: TrayTab) => {
    nav(tab.path)
    // Java: brief beat so the engraved "pressed" state reads, then stow.
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(closeTray, CLOSE_BEAT)
  }

  return (
    <div
      className="tray-root"
      data-open={open}
      style={{
        // Hashed filenames cannot be written into a stylesheet, so the two
        // photographic backgrounds are handed to CSS as custom properties.
        ['--tray-img' as string]: `url(${traySrc})`,
        ['--bowl-img' as string]: `url(${bowlSrc})`,
        // Drives the unclipped shadow layer, so it fades in with the reveal
        // instead of appearing the moment the clip is released.
        ['--tray-reveal' as string]: String(Math.max(0, Math.min(1, t))),
      } as React.CSSProperties}
    >
      {/* Scrim — Java: alpha 0.32, 280ms in / 220ms out */}
      <div
        className="tray-scrim"
        style={{ opacity: open ? 0.32 : 0, visibility: mounted ? 'visible' : 'hidden' }}
        onClick={() => open && closeTray()}
      />

      {/* Closed state — machined aluminium button with the green cross */}
      <button
        className="tray-button"
        data-hidden={open}
        onClick={toggle}
        aria-expanded={open}
        aria-label={open ? 'Close instrument tray' : 'Open instrument tray'}
      >
        <span className="tray-button__face">
          <GreenCross size={26} className="tray-button__cross" />
        </span>
        {alertOnProfile && !open && <span className="tray-pip tray-pip--button" />}
      </button>

      {/* The tray itself */}
      <div
        className="tray-container"
        style={{
          // Once settled open, the clip is removed altogether. Any rounding
          // left in place trims the photograph's own corners, and the tray
          // needs its real silhouette when at rest.
          clipPath: settled ? undefined : revealClip(t),
          WebkitClipPath: settled ? undefined : revealClip(t),
          opacity: mounted ? 1 : 0,
          visibility: mounted ? 'visible' : 'hidden',
        }}
        role="tablist"
      >
        {tabs.map((tab, i) => {
          const Icon = TRAY_ICONS[tab.trayIcon]
          const selected = i === activeIndex
          return (
            <div className="tray-slot" key={tab.key}>
              {i > 0 && <span className="tray-divider" aria-hidden />}
              <button
                className="tray-item"
                data-selected={selected}
                role="tab"
                aria-selected={selected}
                // Java: startDelay 130 + i * 55, duration 300
                style={{ transitionDelay: open ? `${130 + i * 55}ms` : '0ms' }}
                onClick={() => onItemClick(tab)}
              >
                <span className="tray-item__icon"><Icon size={30} /></span>
                <span className="tray-item__label">{tab.label}</span>
                {alertOnProfile && tab.key === 'profile' && <span className="tray-pip" />}
              </button>
            </div>
          )
        })}

      </div>

      {/* Sibling of the tray, not a child: the reveal clip would otherwise
          cut off the part that overhangs the rim. */}
      <span className="tray-scalpel" aria-hidden>
        <Scalpel width={126} />
      </span>
    </div>
  )
}
