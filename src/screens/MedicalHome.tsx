import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Icon, greeting, FillIn } from '../components/ui'
import { useApp } from '../lib/app'
import { professionalFeaturesUnlocked } from '../lib/rbac'
import { EXERCISES, dailyChallengeRemainingMs, leaderboard, rankOf } from '../lib/training'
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
  const rows = ti ? leaderboard(ti) : []
  const myRank = rows.length ? rankOf(rows) : 0
  const window3 = rows.slice(Math.max(0, myRank - 2), myRank + 1)
  const weekDelta = s.training.sessions
    .filter((x) => Date.now() - x.startedAt < 7 * 864e5)
    .reduce((n, x) => n + x.edgeDelta, 0)

  return (
    <div className="screen stack gap-12">
      <div style={{ paddingTop: 10 }}>
        <h1>{greeting()}, {s.identity?.displayName}</h1>
        <p className="dim small mt-4">Surgical Training</p>
      </div>

      {!unlocked && <VerificationBanner status={s.identity?.verificationStatus} />}

      {/* Edge Score */}
      <Card className="card--accent center" onClick={() => nav('/app/scores')} style={{ padding: 22 }}>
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

      {/* Leaderboard peek */}
      <Card onClick={() => { audit('LEADERBOARD_VIEW'); nav('/app/scores/leaderboard') }}>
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
                  <span className="mono faint" style={{ width: 26 }}>#{r.rank}</span>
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

      {/* Secondary health modules — deliberately demoted */}
      <div className="eyebrow mt-8">Other tools</div>
      <Card style={{ padding: '2px 16px' }}>
        <button className="listrow" onClick={() => nav('/app/health/labs')}>
          <span className="listrow__icon" style={{ width: 30, height: 30, borderRadius: 9 }}><Icon.lab width={14} height={14} /></span>
          <span className="grow small">Labs</span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
        <button className="listrow" onClick={() => nav('/app/health/breathing')}>
          <span className="listrow__icon" style={{ width: 30, height: 30, borderRadius: 9 }}><Icon.lung width={14} height={14} /></span>
          <span className="grow small">Breathing</span>
          <Icon.chev width={15} height={15} style={{ color: 'var(--text-faint)' }} />
        </button>
      </Card>

      <FillIn>
        <strong>To fill in:</strong> the real exercise catalogue and curriculum mapping,
        plus how Edge Score relates (or explicitly does not relate) to any academic assessment.
      </FillIn>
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
