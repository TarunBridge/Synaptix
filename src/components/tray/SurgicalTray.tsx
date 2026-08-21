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
const REST_DELTA = 0.35
const REST_SPEED = 0.6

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

const TRAY_H = 92          // view_surgical_tray.xml — tray height 92dp
const OFFSCREEN = TRAY_H + 90   // Java: trayContainer.getHeight() + 90 * dp
const CLOSE_BEAT = 220     // Java: postDelayed(..., 220) before stowing

export default function SurgicalTray({ tabs, alertOnProfile }: Props) {
  const nav = useNavigate()
  const { pathname } = useLocation()

  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)   // tray in the DOM (visibility)
  const [springOn, setSpringOn] = useState(false)
  const closeTimer = useRef<number | undefined>(undefined)

  const y = useSpring(open ? 0 : OFFSCREEN, springOn)

  const activeIndex = tabs.findIndex((t) => pathname.startsWith(t.path))

  const openTray = useCallback(() => {
    setMounted(true)
    setSpringOn(true)
    requestAnimationFrame(() => setOpen(true))
  }, [])

  const closeTray = useCallback(() => {
    setOpen(false)
    window.clearTimeout(closeTimer.current)
    // Java: trayContainer set INVISIBLE on animation end (240ms)
    closeTimer.current = window.setTimeout(() => { setMounted(false); setSpringOn(false) }, 420)
  }, [])

  const toggle = () => (open ? closeTray() : openTray())

  // Java: handleBackPressed() — the tray consumes the dismiss gesture.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTray() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, closeTray])

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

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
          transform: `translateY(${y}px) scaleX(${open ? 1 : 0.7}) scaleY(${open ? 1 : 0.85})`,
          opacity: open ? 1 : 0,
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

        {/* Scalpel resting on the tray's right lip */}
        <span className="tray-scalpel" aria-hidden>
          <Scalpel width={126} />
        </span>
      </div>
    </div>
  )
}
