import { useEffect, useState } from 'react'
import {
  HashRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate,
} from 'react-router-dom'
import { MEDICAL_TABS, PATIENT_TABS, PhoneShell } from './components/shell'
import SurgicalTray from './components/tray/SurgicalTray'
import { clearLocalAccount, experienceOf, useApp } from './lib/app'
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
import Supervisor from './screens/Supervisor'
import Profile, { ProfessionalVerification } from './screens/Profile'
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
import { leaveApp, onAppResume, pushBackHandler } from './lib/platform'
import { useRealBackend } from './lib/auth/provider'
import { hydrateFromSupabase } from './lib/auth/backend'
import { hasLiveSession } from './lib/auth/supabaseAuth'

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

  /*
   * A reviewer is not a trainee with extra buttons.
   *
   * The review desk lives at /admin, outside this shell, and a SYNAPTIX_ADMIN
   * account has no health vault and no drills worth showing - the RBAC matrix
   * gives that role admin permissions and nothing else. Sending them straight
   * to the desk is the honest default; the alternative was a trainee home
   * screen with an empty Edge Score and a permanent "verification pending"
   * banner, which reads as a broken build.
   *
   * THIS CHECK COMES BEFORE THE ONBOARDING GATE ON PURPOSE.
   *   It used to come after, and that was a loop with no exit. The reviewer is
   *   made in the Supabase dashboard, so their profile has never been through
   *   patient onboarding and onboarding_completed is false. Signing in sent them
   *   to /app/home, the gate bounced them to /onboarding, and the welcome screen
   *   appeared again - including straight after "I already have an account",
   *   because the login screen's session restore goes through here too. An
   *   administrator does not need a health vault set up before they can review
   *   anybody, so the role wins over the gate.
   *
   * Reaching /admin still proves nothing: identity.admins decides, server-side.
   */
  if (s.identity?.role === 'SYNAPTIX_ADMIN') return <Navigate to="/admin" replace />

  /*
   * A session is not a finished account.
   *
   * Supabase creates the user when the email code is requested, and returns a real
   * session when it is verified - so "authenticated" can be true for somebody who
   * left signup halfway, with no consent, no documents and no verification. The
   * database refuses them data (migration 0013); this keeps them out of the shell as
   * well, so they land back in onboarding to finish rather than in a broken app.
   */
  if (!s.onboardingComplete) return <Navigate to="/onboarding" replace />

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
    if (s.authenticated && s.identity?.role === 'SYNAPTIX_ADMIN') nav('/admin', { replace: true })
    else if (s.authenticated) nav('/app/home', { replace: true })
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

/**
 * Where the hardware back key goes when no screen has claimed it.
 *
 * The wizard and the other multi-step screens push their own handler on top of
 * this one; whatever they decline arrives here. Three answers, in order:
 *
 *   a root screen   minimise the app. Android's home button, so a half-filled
 *                   signup survives and reopening returns to it. This is the
 *                   case that used to walk out of the app entirely.
 *   a page behind   one step back through the router.
 *   nothing behind  minimise rather than exit, for the same reason.
 */
const ROOTS = ['/', '/onboarding', '/login', '/recover', '/app', '/app/home', '/admin']

function BackGuard() {
  const nav = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => pushBackHandler(() => {
    if (ROOTS.includes(pathname)) { leaveApp(); return true }
    nav(-1)
    return true
  }), [nav, pathname])
  return null
}

export default function App() {
  // Splash shows once per app launch, not on every navigation — and never
  // in front of a #/reset link, which should act instantly.
  const [booted, setBooted] = useState(() => window.location.hash.startsWith('#/reset'))

  useEffect(() => watchSystemScheme(() => applyPrefs(loadPrefs())), [])

  /*
   * Re-read the account when the app comes back to the foreground.
   *
   * Verification is decided by a reviewer on another device, so the status shown on
   * this phone is stale the moment a decision is recorded. It used to stay stale
   * until the next sign-in: a trainee who had just been approved saw "pending"
   * until they signed out and back in. Coming back to the app costs one small read
   * and puts the reviewer's decision where the person is actually looking.
   */
  const real = useRealBackend()

  /*
   * A cached session is not a session.
   *
   * The store persists `authenticated` to local storage, and nothing checked it
   * against Supabase at launch - only the login screen did, and it only mounts on
   * /login. So a device whose storage claimed somebody was signed in opened
   * straight into their home screen even when Supabase held no session for them.
   * From there every read and every RPC went out as an anonymous request, which
   * is why deleting an account reported "permission denied for function
   * erase_my_account" and why the vault looked populated with nothing behind it.
   *
   * It is reachable without a bug too: Android's auto-backup restored the whole
   * WebView store after an uninstall, which is exactly how this was found. The
   * manifest now disables backup, and this check makes the client agree with the
   * server regardless.
   *
   * getSession reads the stored token without a network round trip, so an
   * offline device keeps its session rather than being signed out for having no
   * signal.
   */
  const [sessionChecked, setSessionChecked] = useState(!real)
  useEffect(() => {
    if (!real) { setSessionChecked(true); return }
    if (!store.get().authenticated) { setSessionChecked(true); return }
    let cancelled = false
    hasLiveSession()
      .then((live) => {
        if (cancelled) return
        if (!live) clearLocalAccount()
        setSessionChecked(true)
      })
      .catch(() => { if (!cancelled) setSessionChecked(true) })
    return () => { cancelled = true }
  }, [real])

  useEffect(() => {
    if (!real) return
    let last = 0
    const refresh = () => {
      const now = Date.now()
      if (now - last < 12_000) return   // a resume is not a poll
      last = now
      void hydrateFromSupabase().catch(() => { /* offline: keep what we have */ })
    }
    return onAppResume(refresh)
  }, [real])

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

  if (!booted || !sessionChecked) {
    return (
      <div className="stage">
        <PhoneShell experience="PATIENT">
          <Splash onDone={() => setBooted(true)} autoContinue={sessionChecked} />
        </PhoneShell>
      </div>
    )
  }

  return (
    <HashRouter>
      <BackGuard />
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
          {/* Doctor only: the cohort's recent runs, and the note written against one. */}
          <Route path="/app/train/supervisor" element={<MedicalOnly><Supervisor /></MedicalOnly>} />
          <Route path="/app/train/breathing" element={<Breathing />} />

          {/* Legacy /app/scores/* deep links */}
          <Route path="/app/scores" element={<Navigate to="/app/train/scores" replace />} />
          <Route path="/app/scores/leaderboard" element={<Navigate to="/app/train/leaderboard" replace />} />

          {/* Shared across both experiences */}
          <Route path="/app/profile" element={<Profile />} />
          <Route path="/app/profile/account" element={<Account />} />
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
