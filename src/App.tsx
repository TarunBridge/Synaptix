import { useEffect, useState } from 'react'
import {
  HashRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate,
} from 'react-router-dom'
import { MEDICAL_TABS, PATIENT_TABS, PhoneShell } from './components/shell'
import SurgicalTray from './components/tray/SurgicalTray'
import { Button, Icon } from './components/ui'
import { experienceOf, useApp } from './lib/app'
import * as deviceLock from './lib/auth/deviceLock'
import { touchSession } from './lib/store'
import { professionalFeaturesUnlocked } from './lib/rbac'

import Onboarding from './screens/Onboarding'
import Login, { Recovery } from './screens/Login'
import PatientHome from './screens/PatientHome'
import Tests, {
  Breathing, LabDetail, LabList, Learn, Monitoring, PreviousAnalyses, Trends,
} from './screens/Health'
import Calm, {
  BreathingExercise, CalmSessions, Grounding, Neutralizer, WarningSigns, WorryPatterns,
} from './screens/Calm'
import MedicalHome from './screens/MedicalHome'
import Train, { EdgeSession } from './screens/Train'
import Scores, { Leaderboard } from './screens/Scores'
import Profile, { ExperienceSettings, ProfessionalVerification } from './screens/Profile'
import AdminConsole from './screens/AdminConsole'
import Account from './screens/Account'
import {
  AuditLog, Consents, DataAndPrivacy, DataDomains, Devices, Notifications, Security,
} from './screens/SecurityScreens'
import SidePanel from './components/SidePanel'
import Splash from './screens/Splash'
import Reset from './screens/Reset'
import Accessibility from './screens/Accessibility'
import { applyPrefs, loadPrefs, watchSystemScheme } from './lib/theme'

/** Routes that take over the whole screen (no tab bar). */
const IMMERSIVE = ['/app/train/edge', '/app/calm/check']

/**
 * Enforces the device lock when the app returns to the foreground.
 *
 * Without this the Security toggle would be decorative. The gate is drawn
 * over the whole shell, so nothing behind it is readable until the OS
 * confirms the holder - which is the entire point on a shared or stolen
 * handset.
 */
function DeviceLockGate({ children }: { children: React.ReactNode }) {
  const [locked, setLocked] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!deviceLock.isEnabled()) return
    let cancelled = false

    const challenge = async () => {
      if (cancelled) return
      setLocked(true)
      setChecking(true)
      const ok = await deviceLock.verify('Unlock Synaptix')
      if (cancelled) return
      setChecking(false)
      if (ok) setLocked(false)
    }

    // Lock on the way OUT, so the task-switcher thumbnail and the next
    // foreground both land on the gate rather than on health data.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && deviceLock.isEnabled()) setLocked(true)
      else if (document.visibilityState === 'visible' && locked) void challenge()
    }

    document.addEventListener('visibilitychange', onVisibility)
    void challenge()
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisibility) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!locked) return <>{children}</>

  return (
    <div className="stage">
      <PhoneShell experience="PATIENT">
        <div className="viewport">
          <div className="screen stack gap-20 center" style={{ paddingTop: 170 }}>
            <Icon.lock width={34} height={34} style={{ color: 'var(--accent)', margin: '0 auto' }} />
            <h2>Synaptix is locked</h2>
            <p className="small dim">Unlock with your fingerprint, face or device PIN.</p>
            <Button disabled={checking} onClick={async () => {
              setChecking(true)
              const ok = await deviceLock.verify('Unlock Synaptix')
              setChecking(false)
              if (ok) setLocked(false)
            }}>
              {checking ? 'Waiting...' : 'Unlock'}
            </Button>
          </div>
        </div>
      </PhoneShell>
    </div>
  )
}

function Shell() {
  const s = useApp()
  const { pathname } = useLocation()
  const exp = experienceOf(s)
  // The review desk is a separate surface at /admin, not a tab. A reviewer
  // is not a trainee with extra buttons, and staff tooling has no business
  // in front of people who will never need it.
  const tabs = exp === 'PATIENT' ? PATIENT_TABS : MEDICAL_TABS
  const immersive = IMMERSIVE.some((p) => pathname.startsWith(p))
  const alert = exp === 'MEDICAL_TRAINEE' && !professionalFeaturesUnlocked(s.identity?.verificationStatus)

  useEffect(() => { touchSession() }, [pathname])

  if (!s.authenticated) return <Navigate to="/login" replace />

  return (
    <div className="stage">
      <PhoneShell experience={exp}>
        <div className={`viewport${immersive ? '' : ' viewport--tray'}`} key={pathname}>
          <Outlet />
        </div>
        {!immersive && <SurgicalTray tabs={tabs} alertOnProfile={alert} />}
      </PhoneShell>
      <SidePanel />
    </div>
  )
}

function Home() {
  const s = useApp()
  return experienceOf(s) === 'PATIENT' ? <PatientHome /> : <MedicalHome />
}

function MedicalOnly({ children }: { children: React.ReactNode }) {
  const s = useApp()
  return experienceOf(s) === 'MEDICAL_TRAINEE' ? <>{children}</> : <Navigate to="/app/home" replace />
}

function PatientOnly({ children }: { children: React.ReactNode }) {
  const s = useApp()
  return experienceOf(s) === 'PATIENT' ? <>{children}</> : <Navigate to="/app/home" replace />
}

function Root() {
  const s = useApp()
  const nav = useNavigate()
  useEffect(() => {
    if (s.authenticated) nav('/app/home', { replace: true })
    else if (s.onboardingComplete) nav('/login', { replace: true })
    else nav('/onboarding', { replace: true })
  }, [s.authenticated, s.onboardingComplete, nav])
  return null
}

/** Breathing moved, and its home differs by persona. */
function BreathingRedirect() {
  const s = useApp()
  return <Navigate to={experienceOf(s) === 'PATIENT' ? '/app/tests/breathing' : '/app/train/breathing'} replace />
}

function Bare({ children }: { children: React.ReactNode }) {
  return <div className="stage">{children}<SidePanel /></div>
}

export default function App() {
  // Splash shows once per app launch, not on every navigation — and never
  // in front of a #/reset link, which should act instantly.
  const [booted, setBooted] = useState(() => window.location.hash.startsWith('#/reset'))

  useEffect(() => watchSystemScheme(() => applyPrefs(loadPrefs())), [])

  if (!booted) {
    return (
      <div className="stage">
        <PhoneShell experience="PATIENT">
          <Splash onDone={() => setBooted(true)} />
        </PhoneShell>
      </div>
    )
  }

  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Root />} />
        <Route path="/onboarding" element={<Bare><Onboarding /></Bare>} />
        <Route path="/login" element={<Bare><Login /></Bare>} />
        <Route path="/recover" element={<Bare><Recovery /></Bare>} />
        {/* Prototype tool — see screens/Reset.tsx. Remove before production. */}
        <Route path="/reset" element={<Reset />} />
        {/* Staff console. Outside the app shell on purpose: its own sign-in,
            its own chrome, and no tab bar. Reaching the URL proves nothing -
            every read is RLS-scoped to identity.admins membership. */}
        <Route path="/admin" element={<AdminConsole />} />

        <Route element={<DeviceLockGate><Shell /></DeviceLockGate>}>
          <Route path="/app" element={<Navigate to="/app/home" replace />} />
          <Route path="/app/home" element={<Home />} />

          {/* Tests — shared by both experiences */}
          <Route path="/app/tests" element={<Tests />} />
          <Route path="/app/tests/labs" element={<LabList />} />
          <Route path="/app/tests/labs/:panelId" element={<LabDetail />} />
          <Route path="/app/tests/breathing" element={<Breathing />} />
          <Route path="/app/tests/trends" element={<Trends />} />
          <Route path="/app/tests/analyses" element={<PreviousAnalyses />} />
          <Route path="/app/tests/monitoring" element={<Monitoring />} />
          <Route path="/app/tests/learn" element={<Learn />} />

          {/* Legacy /app/health/* deep links keep working */}
          <Route path="/app/health" element={<Navigate to="/app/tests" replace />} />
          <Route path="/app/health/labs" element={<Navigate to="/app/tests/labs" replace />} />
          <Route path="/app/health/breathing" element={<BreathingRedirect />} />
          <Route path="/app/health/trends" element={<Navigate to="/app/tests/trends" replace />} />
          <Route path="/app/health/analyses" element={<Navigate to="/app/tests/analyses" replace />} />
          <Route path="/app/health/monitoring" element={<Navigate to="/app/tests/monitoring" replace />} />
          <Route path="/app/health/learn" element={<Navigate to="/app/tests/learn" replace />} />

          <Route path="/app/calm" element={<PatientOnly><Calm /></PatientOnly>} />
          <Route path="/app/calm/check" element={<Neutralizer />} />
          <Route path="/app/calm/breathe" element={<BreathingExercise />} />
          <Route path="/app/calm/ground" element={<Grounding />} />
          <Route path="/app/calm/sessions" element={<CalmSessions />} />
          <Route path="/app/calm/patterns" element={<WorryPatterns />} />
          <Route path="/app/calm/warning-signs" element={<WarningSigns />} />

          {/* Train — Surgeon's Edge, Scores, Leaderboard and Breathing all live here */}
          <Route path="/app/train" element={<MedicalOnly><Train /></MedicalOnly>} />
          <Route path="/app/train/edge" element={<MedicalOnly><EdgeSession /></MedicalOnly>} />
          <Route path="/app/train/scores" element={<MedicalOnly><Scores /></MedicalOnly>} />
          <Route path="/app/train/leaderboard" element={<MedicalOnly><Leaderboard /></MedicalOnly>} />
          <Route path="/app/train/breathing" element={<Breathing />} />

          {/* Legacy /app/scores/* deep links */}
          <Route path="/app/scores" element={<Navigate to="/app/train/scores" replace />} />
          <Route path="/app/scores/leaderboard" element={<Navigate to="/app/train/leaderboard" replace />} />

          {/* Shared across both experiences */}
          <Route path="/app/profile" element={<Profile />} />
          <Route path="/app/profile/account" element={<Account />} />
          <Route path="/app/profile/experience" element={<ExperienceSettings />} />
          <Route path="/app/profile/verification" element={<ProfessionalVerification />} />

          <Route path="/app/profile/security" element={<Security />} />
          <Route path="/app/profile/devices" element={<Devices />} />
          <Route path="/app/profile/notifications" element={<Notifications />} />
          <Route path="/app/profile/audit" element={<AuditLog />} />
          <Route path="/app/profile/data" element={<DataAndPrivacy />} />
          <Route path="/app/profile/domains" element={<DataDomains />} />
          <Route path="/app/profile/consents" element={<Consents />} />
          <Route path="/app/profile/accessibility" element={<Accessibility />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
