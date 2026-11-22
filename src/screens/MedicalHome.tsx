import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Icon, greeting } from '../components/ui'
import { useApp } from '../lib/app'
import { canSupervise, professionalFeaturesUnlocked, supervisorBlockedReason } from '../lib/rbac'
import { useBoard } from '../lib/useBoard'
import { EXERCISES, dailyChallengeRemainingMs } from '../lib/training'
import { audit } from '../lib/store'

function fmtCountdown(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = t % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function MedicalHome() {
  const nav = useNavigate()
  const s = useApp()
  const [remaining, setRemaining] = useState(dailyChallengeRemainingMs())
  useEffect(() => { const i = setInterval(() => setRemaining(dailyChallengeRemainingMs()), 1000); return () => clearInterval(i) }, [])

  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)
  const last = s.training.sessions[0]
  const ex = EXERCISES.find((e) => e.exerciseId === last?.exerciseId) ?? EXERCISES[0]
  const progress = last ? Math.round((last.layersCleared / ex.layers) * 100) : 0
  // Real board when a backend is configured; the old local array otherwise.
  const { rows, rank: myRank } = useBoard(ti)
  const window3 = rows.slice(Math.max(0, myRank - 2), myRank + 1)
  const weekSessions = s.training.sessions.filter((x) => Date.now() - x.startedAt < 7 * 864e5)
  const weekDelta = weekSessions.reduce((n, x) => n + x.edgeDelta, 0)
  const weekMinutes = Math.round(
    weekSessions.reduce((n, x) => n + ((x.completedAt ?? x.startedAt) - x.startedAt), 0) / 60000,
  )

  // Consecutive days ending today or yesterday. A gap of more than one day
  // ends the run, so the number never overstates recent effort.
  const streak = (() => {
    const days = new Set(
      s.training.sessions.map((x) => new Date(x.startedAt).toDateString()),
    )
    let n = 0
    const cursor = new Date()
    if (!days.has(cursor.toDateString())) cursor.setDate(cursor.getDate() - 1)
    while (days.has(cursor.toDateString())) {
      n += 1
      cursor.setDate(cursor.getDate() - 1)
    }
    return n
  })()

  return (
    <div className="screen stack gap-12">
      <div style={{ paddingTop: 10 }}>
        <h1>{greeting()}, {s.identity?.displayName}</h1>
        <p className="dim small mt-4">Surgical Training</p>
      </div>

      {!unlocked && <VerificationBanner status={s.identity?.verificationStatus} />}

      {/* Doctor only. A verified clinician's job here is not to be a trainee
          with a better title: it is to read the cohort's recent runs and say
          something useful about one of them. Students never see this card. */}
      {s.identity?.role === 'DOCTOR' && (
        <Card
          className="stack gap-10"
          onClick={() => nav('/app/train/supervisor')}
          style={{ borderColor: 'var(--accent)' }}
        >
          <div className="row between gap-10">
            <div>
              <div className="eyebrow">Supervisor</div>
              <div className="small dim mt-4">Recent cohort runs, and a note on any one of them</div>
            </div>
            <Icon.eye width={22} height={22} style={{ color: 'var(--accent)', flex: 'none' }} />
          </div>
          <div className="tiny faint">
            {canSupervise(s.identity?.role, s.identity?.verificationStatus)
              ? 'Practice registration verified. Open the list.'
              : supervisorBlockedReason(s.identity?.role, s.identity?.verificationStatus)}
          </div>
        </Card>
      )}

      {/* Edge Score */}
      <Card className="card--accent center" onClick={() => nav('/app/train/scores')} style={{ padding: 22 }}>
        <div className="eyebrow">Your Edge Score</div>
        <div className="bignum mt-12">{ti?.edgeScore ?? 0}</div>
        <div className="small mt-8" style={{ color: 'var(--good)' }}>
          {weekDelta >= 0 ? '+' : ''}{weekDelta} this week
        </div>
      </Card>

      {/* Continue training — the dominant action */}
      <Card className="stack gap-14">
        <div className="eyebrow">Continue training</div>
        <div>
          <div className="strong" style={{ fontSize: 18 }}>{ex.name}</div>
          <div className="small dim mt-4">Level {last?.level ?? 1} · {progress}% complete</div>
        </div>
        <div className="bar"><div className="bar__fill" style={{ width: `${progress}%` }} /></div>
        <Button size="wide" onClick={() => nav('/app/train/edge')}>Resume session</Button>
      </Card>

      {/* Daily challenge */}
      <Card>
        <div className="row between">
          <div>
            <div className="strong small">Daily Challenge</div>
            <div className="mono mt-4" style={{ fontSize: 20, color: 'var(--accent)' }}>{fmtCountdown(remaining)}</div>
            <div className="tiny faint">remaining</div>
          </div>
          <Icon.flame width={30} height={30} style={{ color: 'var(--accent)', opacity: .6 }} />
        </div>
        <div className="mt-16">
          <Button variant="ghost" onClick={() => nav('/app/train/edge?challenge=1')}>Start challenge</Button>
        </div>
      </Card>

      {/* Available exercises — the catalogue, reachable without a detour
          through the Train tab. Each card carries enough to choose with:
          what it trains, how long it takes, and where you are in it. */}
      <div className="eyebrow mt-8">Training exercises</div>
      <Card style={{ padding: '2px 16px' }}>
        {EXERCISES.map((e, i) => {
          const done = s.training.sessions.filter((t) => t.exerciseId === e.exerciseId)
          const best = done.reduce((n, t) => Math.max(n, t.level), 0)
          const pct = Math.round((best / e.levels) * 100)
          return (
            <button
              key={e.exerciseId}
              className="listrow"
              style={i === EXERCISES.length - 1 ? { borderBottom: 0 } : undefined}
              onClick={() => nav(`/app/train/edge?ex=${e.exerciseId}`)}
            >
              <span className="listrow__icon"><Icon.train width={17} height={17} /></span>
              <span className="grow stack gap-4" style={{ minWidth: 0 }}>
                <span className="row between gap-8">
                  <span className="small strong">{e.name}</span>
                  <span className="tiny faint" style={{ flex: 'none' }}>{e.minutes} min</span>
                </span>
                <span className="tiny faint">{e.blurb}</span>
                <span className="row gap-8" style={{ alignItems: 'center', marginTop: 2 }}>
                  <span className="bar" style={{ flex: 1, height: 5 }}>
                    <span className="bar__fill" style={{ width: `${pct}%`, display: 'block' }} />
                  </span>
                  <span className="tiny faint mono" style={{ flex: 'none' }}>
                    {best > 0 ? `L${best}/${e.levels}` : 'New'}
                  </span>
                </span>
              </span>
              <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)', flex: 'none' }} />
            </button>
          )
        })}
      </Card>
      <Button variant="quiet" onClick={() => nav('/app/train')}>See all training</Button>

      {/* This week — a reason to come back, built from real session data. */}
      <div className="eyebrow mt-8">This week</div>
      <Card>
        <div className="row between" style={{ gap: 12 }}>
          <div className="stack gap-2 center" style={{ flex: 1 }}>
            <div className="strong" style={{ fontSize: 20 }}>{weekSessions.length}</div>
            <div className="tiny faint">sessions</div>
          </div>
          <div className="stack gap-2 center" style={{ flex: 1 }}>
            <div className="strong" style={{ fontSize: 20 }}>{weekMinutes}</div>
            <div className="tiny faint">minutes</div>
          </div>
          <div className="stack gap-2 center" style={{ flex: 1 }}>
            <div className="strong" style={{ fontSize: 20, color: weekDelta >= 0 ? 'var(--good)' : undefined }}>
              {weekDelta >= 0 ? '+' : ''}{weekDelta}
            </div>
            <div className="tiny faint">edge</div>
          </div>
        </div>
        {streak > 0 && (
          <div className="row gap-8 mt-16" style={{ alignItems: 'center' }}>
            <Icon.flame width={14} height={14} style={{ color: 'var(--accent)', flex: 'none' }} />
            <span className="tiny">
              {streak} day{streak === 1 ? '' : 's'} in a row
            </span>
          </div>
        )}
      </Card>

      {/* Leaderboard peek */}
      <Card onClick={() => { audit('LEADERBOARD_VIEW'); nav('/app/train/leaderboard') }}>
        <div className="row between" style={{ marginBottom: 14 }}>
          <div className="strong small">Leaderboard</div>
          <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
        </div>
        {!unlocked ? (
          <div className="stack gap-8">
            <div className="row gap-8"><Icon.lock width={14} height={14} style={{ color: 'var(--watch)' }} /><span className="small" style={{ color: 'var(--watch)' }}>Locked until verification completes</span></div>
            <p className="tiny faint">Cohort rankings require a verified institution.</p>
          </div>
        ) : (
          <div className="stack gap-2">
            {window3.map((r) => (
              <div className="metric" key={r.rank} style={{ borderBottom: 0, padding: '6px 0' }}>
                <span className="row gap-12">
                  <span className="mono faint" style={{ minWidth: 30, flex: 'none', whiteSpace: 'nowrap' }}>#{r.rank}</span>
                  <span className={`small ${r.isYou ? 'strong' : 'dim'}`} style={r.isYou ? { color: 'var(--accent)' } : undefined}>
                    {r.isYou ? 'You' : r.handle}
                  </span>
                </span>
                <span className="mono small">{r.edgeScore}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div style={{ height: 8 }} />
    </div>
  )
}

export function VerificationBanner({ status }: { status?: string }) {
  const nav = useNavigate()
  const expired = status === 'EXPIRED'
  const rejected = status === 'REJECTED'
  return (
    <Card className={expired || rejected ? 'card--urgent' : ''} onClick={() => nav('/app/profile/verification')}>
      <div className="row gap-10">
        <Icon.alert width={18} height={18} style={{ color: expired || rejected ? 'var(--urgent)' : 'var(--watch)', flex: 'none', marginTop: 2 }} />
        <div className="grow">
          <div className="strong small">
            {expired ? 'Verification expired' : rejected ? 'Verification unsuccessful' : 'Verification required'}
          </div>
          <p className="tiny faint mt-4">
            {expired
              ? 'Some professional features have been temporarily restricted.'
              : rejected
              ? 'Review the notes and resubmit your credentials.'
              : 'Your medical credentials are being reviewed. You can keep setting up your profile in the meantime.'}
          </p>
        </div>
        <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
      </div>
    </Card>
  )
}
