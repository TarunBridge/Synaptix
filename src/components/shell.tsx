import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Icon } from './ui'
import type { ExperienceProfile } from '../lib/types'

export function StatusBar() {
  const [t, setT] = useState(() => new Date())
  useEffect(() => {
    const i = setInterval(() => setT(new Date()), 20000)
    return () => clearInterval(i)
  }, [])
  return (
    <div className="statusbar">
      <span>{t.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
      <span className="statusbar__icons">
        <svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1" /><rect x="4.5" y="5.5" width="3" height="6.5" rx="1" /><rect x="9" y="3" width="3" height="9" rx="1" /><rect x="13.5" y="0" width="3" height="12" rx="1" opacity=".4" /></svg>
        <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M1 4.2a10 10 0 0 1 14 0" /><path d="M3.6 6.9a6.4 6.4 0 0 1 8.8 0" /><path d="M6.2 9.5a2.8 2.8 0 0 1 3.6 0" /><circle cx="8" cy="11.4" r=".7" fill="currentColor" /></svg>
        <svg width="25" height="12" viewBox="0 0 25 12" fill="none"><rect x="0.5" y="0.5" width="21" height="11" rx="3.2" stroke="currentColor" opacity=".45" /><rect x="2" y="2" width="16" height="8" rx="2" fill="currentColor" /><path d="M23 4.2v3.6a2 2 0 0 0 0-3.6z" fill="currentColor" opacity=".45" /></svg>
      </span>
    </div>
  )
}

export function PhoneShell({ experience, children }: { experience: ExperienceProfile; children: ReactNode }) {
  return (
    <div className="phone" data-experience={experience}>
      <div className="phone__screen">
        <div className="notch" />
        <StatusBar />
        {children}
      </div>
    </div>
  )
}

import type { TrayIconName } from './tray/icons'

/**
 * A navigation slot.
 *
 *   icon     — line icon, used by the v1 TabBar
 *   trayIcon — engraved instrument, used by the Surgical Tray
 *
 * EDIT TABS HERE. Both navigation implementations read these two arrays,
 * so reordering, renaming or re-pointing a slot is a one-line change.
 */
export interface TabDef {
  key: string
  label: string
  path: string
  icon: keyof typeof Icon
  trayIcon: TrayIconName
  badge?: boolean
}

export const PATIENT_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home',    trayIcon: 'clipboard' },
  { key: 'tests',   label: 'Tests',   path: '/app/tests',   icon: 'lab',     trayIcon: 'testtube' },
  { key: 'calm',    label: 'Calm',    path: '/app/calm',    icon: 'calm',    trayIcon: 'stethoscope' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile', trayIcon: 'person' },
]

/** Appended for review-desk members only. See ADMIN_TAB usage in App.tsx. */
export const ADMIN_TAB: TabDef = {
  key: 'admin', label: 'Review', path: '/app/admin', icon: 'shield', trayIcon: 'clipboard',
}

export const MEDICAL_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home',    trayIcon: 'clipboard' },
  { key: 'tests',   label: 'Tests',   path: '/app/tests',   icon: 'lab',     trayIcon: 'testtube' },
  { key: 'train',   label: 'Train',   path: '/app/train',   icon: 'train',   trayIcon: 'scissors' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile', trayIcon: 'person' },
]

export function TabBar({ tabs, alertOnProfile }: { tabs: TabDef[]; alertOnProfile?: boolean }) {
  const nav = useNavigate()
  const { pathname } = useLocation()
  return (
    <nav className="tabbar">
      {tabs.map((t) => {
        const I = Icon[t.icon]
        const active = pathname.startsWith(t.path)
        return (
          <button key={t.key} className="tab" data-active={active} onClick={() => nav(t.path)}>
            {alertOnProfile && t.key === 'profile' && <span className="tab__dot" />}
            <I strokeWidth={active ? 2.1 : 1.7} />
            {t.label}
          </button>
        )
      })}
    </nav>
  )
}

export function NavBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  const nav = useNavigate()
  return (
    <div className="navbar">
      <button className="iconbtn" onClick={onBack ?? (() => nav(-1))} aria-label="Back">
        <Icon.back width={19} height={19} />
      </button>
      <div className="grow strong" style={{ fontSize: 16 }}>{title}</div>
      {right}
    </div>
  )
}

export function Toast({ children, onDone }: { children: ReactNode; onDone?: () => void }) {
  useEffect(() => {
    const t = setTimeout(() => onDone?.(), 3200)
    return () => clearTimeout(t)
  }, [onDone])
  return <div className="toast">{children}</div>
}
