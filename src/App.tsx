import { useEffect, useState } from 'react'
import {
  HashRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate,
} from 'react-router-dom'
import { MEDICAL_TABS, PATIENT_TABS, PhoneShell } from './components/shell'
import SurgicalTray from './components/tray/SurgicalTray'
import { experienceOf, useApp } from './lib/app'
import { touchSession } from './lib/store'
import { professionalFeaturesUnlocked } from './lib/rbac'

import Onboarding from './screens/Onboarding'
import Login, { Recovery } from './screens/Login'
import PatientHome from './screens/PatientHome'
import Health, {
  Breathing, LabDetail, LabList, Learn, Monitoring, PreviousAnalyses, Trends,
} from './screens/Health'
import Calm, {
  BreathingExercise, CalmSessions, Grounding, Neutralizer, WarningSigns, WorryPatterns,
} from './screens/Calm'
import MedicalHome from './screens/MedicalHome'
import Train, { EdgeSession } from './screens/Train'
import Scores, { Leaderboard } from './screens/Scores'
import Profile, { ExperienceSettings, ProfessionalVerification } from './screens/Profile'
import {
  AuditLog, Consents, DataAndPrivacy, DataDomains, Devices, Notifications, Security,
} from './screens/SecurityScreens'
import SidePanel from './components/SidePanel'
import Splash from './screens/Splash'
import Accessibility from './screens/Accessibility'
import { applyPrefs, loadPrefs, watchSystemScheme } from './lib/theme'

/** Routes that take over the whole screen (no tab bar). */
const IMMERSIVE = ['/app/train/edge', '/app/calm/check']

function Shell() {
  const s = useApp()
  const { pathname } = useLocation()
  const exp = experienceOf(s)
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

function Bare({ children }: { children: React.ReactNode }) {
  return <div className="stage">{children}<SidePanel /></div>
}

export default function App() {
  // Splash shows once per app launch, not on every navigation.
  const [booted, setBooted] = useState(false)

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

        <Route element={<Shell />}>
          <Route path="/app" element={<Navigate to="/app/home" replace />} />
          <Route path="/app/home" element={<Home />} />

          {/* Patient information architecture */}
          <Route path="/app/health" element={<Health />} />
          <Route path="/app/health/labs" element={<LabList />} />
          <Route path="/app/health/labs/:panelId" element={<LabDetail />} />
          <Route path="/app/health/breathing" element={<Breathing />} />
          <Route path="/app/health/trends" element={<Trends />} />
          <Route path="/app/health/analyses" element={<PreviousAnalyses />} />
          <Route path="/app/health/monitoring" element={<Monitoring />} />
          <Route path="/app/health/learn" element={<Learn />} />

          <Route path="/app/calm" element={<PatientOnly><Calm /></PatientOnly>} />
          <Route path="/app/calm/check" element={<Neutralizer />} />
          <Route path="/app/calm/breathe" element={<BreathingExercise />} />
          <Route path="/app/calm/ground" element={<Grounding />} />
          <Route path="/app/calm/sessions" element={<CalmSessions />} />
          <Route path="/app/calm/patterns" element={<WorryPatterns />} />
          <Route path="/app/calm/warning-signs" element={<WarningSigns />} />

          {/* Medical information architecture */}
          <Route path="/app/train" element={<MedicalOnly><Train /></MedicalOnly>} />
          <Route path="/app/train/edge" element={<MedicalOnly><EdgeSession /></MedicalOnly>} />
          <Route path="/app/scores" element={<MedicalOnly><Scores /></MedicalOnly>} />
          <Route path="/app/scores/leaderboard" element={<MedicalOnly><Leaderboard /></MedicalOnly>} />

          {/* Shared across both experiences */}
          <Route path="/app/profile" element={<Profile />} />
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
