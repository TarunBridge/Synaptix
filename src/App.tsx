import { useEffect, useState } from 'react'
import {
  HashRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate,
} from 'react-router-dom'
import { MEDICAL_TABS, PATIENT_TABS, PhoneShell } from './components/shell'
import SurgicalTray from './components/tray/SurgicalTray'
import { experienceOf, useApp } from './lib/app'
import { store, touchSession } from './lib/store'
import { professionalFeaturesUnlocked } from './lib/rbac'

import Onboarding from './screens/Onboarding'
import Login, { Recovery } from './screens/Login'
import NotificationSettings from './screens/NotificationSettings'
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
import Splash from './screens/Splash'
import Reset from './screens/Reset'
import Accessibility from './screens/Accessibility'
import { applyPrefs, loadPrefs, watchSystemScheme } from './lib/theme'
import { initNotificationRouting, loadNotifPrefs, scheduleDaily } from './lib/notifications'

/** Routes that take over the whole screen (no tab bar). */
const IMMERSIVE = ['/app/train/edge', '/app/calm/check']

/*
 * DeviceLockGate lived here until v2.9.1.
 *
 * It wrapped the app shell and demanded a fingerprint on resume. Removed
 * along with the biometric plugin: see the commit message for why. The
 * account credential and MFA are the real authority; a local unlock was
 * always a convenience, and it was never worth a build that would not
 * compile.
 */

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
  return <div className="stage">{children}</div>
}

export default function App() {
  // Splash shows once per app launch, not on every navigation — and never
  // in front of a #/reset link, which should act instantly.
  const [booted, setBooted] = useState(() => window.location.hash.startsWith('#/reset'))

  useEffect(() => watchSystemScheme(() => applyPrefs(loadPrefs())), [])

  /*
   * Notifications.
   *
   * The tap listener is attached once, at launch, so a reminder opened
   * from the lock screen still routes after whatever sign-in the app
   * demands - the hash is set, and the guards decide when it resolves.
   *
   * Rescheduling on every launch is deliberate: a local notification
   * carries fixed text, so the only way the message can track the
   * account's current state is to rewrite it each time the app is
   * opened.
   */
  useEffect(() => {
    void initNotificationRouting()
    const prefs = loadNotifPrefs()
    if (prefs.enabled) void scheduleDaily(prefs, store.get())
  }, [])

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

        <Route element={<Shell />}>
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

          <Route path="/app/profile/reminders" element={<NotificationSettings />} />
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
