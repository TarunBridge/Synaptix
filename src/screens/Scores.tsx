import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, Icon, Sheet, timeAgo, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import { setTrainingHandle, useApp } from '../lib/app'
import { professionalFeaturesUnlocked } from '../lib/rbac'
import {
  EXERCISES, HANDLE_MAX, advisoryForHandle, generateHandle, leaderboard, rankOf, validateHandle,
} from '../lib/training'
import { audit } from '../lib/store'
import { VerificationBanner } from './MedicalHome'

export default function Scores() {
  const nav = useNavigate()
  const s = useApp()
  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)
  const rows = ti ? leaderboard(ti) : []
  const myRank = rows.length ? rankOf(rows) : 0
  const week = s.training.sessions.filter((x) => Date.now() - x.startedAt < 7 * 864e5)
  const weekDelta = week.reduce((n, x) => n + x.edgeDelta, 0)

  const skills = [
    { k: 'Stability', v: avg(s, 'stability') },
    { k: 'Accuracy', v: avg(s, 'accuracy') },
    { k: 'Control', v: avg(s, 'control') },
    { k: 'Consistency', v: avg(s, 'consistency') },
  ]

  return (
    <div className="screen">
      <NavBar title="Scores" onBack={() => nav('/app/train')} />
      <div className="stack gap-14">
      <div>
        <p className="dim small">How your performance is moving.</p>
      </div>

      {!unlocked && <VerificationBanner status={s.identity?.verificationStatus} />}

      <Card className="card--accent center" style={{ padding: 22 }}>
        <div className="eyebrow">Edge Score</div>
        <div className="bignum mt-12">{ti?.edgeScore ?? 0}</div>
        <div className="small mt-8" style={{ color: 'var(--good)' }}>{weekDelta >= 0 ? '+' : ''}{weekDelta} this week</div>
      </Card>

      <div className="row gap-10">
        <Card className="grow center">
          <div className="eyebrow">Personal best</div>
          <div className="midnum mt-8" style={{ fontSize: 28 }}>{ti?.personalBest ?? 0}%</div>
        </Card>
        <Card className="grow center">
          <div className="eyebrow">Streak</div>
          <div className="midnum mt-8" style={{ fontSize: 28 }}>{ti?.streakDays ?? 0}</div>
          <div className="tiny faint">days</div>
        </Card>
      </div>

      <Card onClick={() => { audit('LEADERBOARD_VIEW'); nav('/app/train/leaderboard') }}>
        <div className="row between">
          <div className="row gap-12">
            <span className="listrow__icon"><Icon.trophy width={17} height={17} /></span>
            <div>
              <div className="strong small">Weekly ranking</div>
              <div className="tiny faint">{unlocked ? `#${myRank} in ${ti?.cohort ?? 'your cohort'}` : 'Locked until verified'}</div>
            </div>
          </div>
          <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)' }} />
        </div>
      </Card>

      <div className="eyebrow mt-8">Skill progression</div>
      <Card className="stack gap-14">
        {skills.map((x) => (
          <div className="stack gap-6" key={x.k}>
            <div className="row between">
              <span className="small dim">{x.k}</span>
              <span className="mono small strong">{x.v}</span>
            </div>
            <div className="bar"><div className="bar__fill" style={{ width: `${x.v}%` }} /></div>
          </div>
        ))}
      </Card>

      <div className="eyebrow mt-8">Challenge results</div>
      <Card style={{ padding: '2px 16px' }}>
        {s.training.sessions.slice(0, 6).map((t) => {
          const ex = EXERCISES.find((e) => e.exerciseId === t.exerciseId)
          return (
            <div className="listrow listrow--static" key={t.sessionId}>
              <span className="grow stack gap-2">
                <span className="small">{ex?.name ?? t.exerciseId}</span>
                <span className="tiny faint">{timeAgo(t.startedAt)}</span>
              </span>
              <span className="mono small">{t.metrics.precision}%</span>
              <span className="mono small" style={{ color: 'var(--good)', width: 34, textAlign: 'right' }}>+{t.edgeDelta}</span>
            </div>
          )
        })}
        {s.training.sessions.length === 0 && <div className="small faint" style={{ padding: 14 }}>No sessions yet.</div>}
      </Card>

      <FillIn>
        <strong>To fill in:</strong> cohort definitions, how often rankings reset, and
        whether instructors can see individual trainee scores.
      </FillIn>
      <div style={{ height: 8 }} />
      </div>
    </div>
  )
}

function avg(s: ReturnType<typeof useApp>, k: 'stability' | 'accuracy' | 'control' | 'consistency') {
  const xs = s.training.sessions.map((t) => t.metrics[k])
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0
}

// ── Full leaderboard ─────────────────────────────────────────
export function Leaderboard() {
  const nav = useNavigate()
  const s = useApp()
  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)
  const rows = ti ? leaderboard(ti) : []

  if (!unlocked) {
    return (
      <div className="screen">
        <NavBar title="Leaderboard" onBack={() => nav('/app/train')} />
        <div className="stack gap-20" style={{ paddingTop: 40 }}>
          <div className="center stack gap-12">
            <Icon.lock width={32} height={32} style={{ color: 'var(--watch)', margin: '0 auto' }} />
            <h2>Verification required</h2>
            <p className="dim small">Cohort leaderboards are only available to verified trainees.</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      <NavBar title="Leaderboard" onBack={() => nav('/app/train')} />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <div className="row gap-10">
            <Icon.shield width={17} height={17} style={{ color: 'var(--accent)', flex: 'none', marginTop: 1 }} />
            <p className="tiny faint">
              This board is served from the training identity domain. It has no join path
              to any health record — by architecture, not by policy.
            </p>
          </div>
        </Card>

        <div className="eyebrow">{ti?.cohort}</div>
        <Card className="stack gap-2">
          {rows.map((r) => (
            <div className="metric" key={r.rank} style={{ padding: '12px 0' }}>
              <span className="row gap-12">
                <span className="mono faint" style={{ minWidth: 30, flex: 'none', whiteSpace: 'nowrap' }}>#{r.rank}</span>
                <span className={`small ${r.isYou ? 'strong' : 'dim'}`} style={r.isYou ? { color: 'var(--accent)' } : undefined}>
                  {r.isYou ? 'YOU' : r.handle}
                </span>
              </span>
              <span className="mono small">{r.edgeScore}</span>
            </div>
          ))}
        </Card>

        <DisplayNameCard handle={ti?.handle ?? ''} />

        <FillIn>
          <strong>To fill in:</strong> display-name moderation rules and whether opting
          into a real name requires institution consent.
        </FillIn>
      </div>
    </div>
  )
}


// ── Display name ─────────────────────────────────────────────
// The one place a user can put something identifying on a public board,
// so the sheet states the consequence plainly before they commit.
function DisplayNameCard({ handle }: { handle: string }) {
  const s = useApp()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(handle)
  const [touched, setTouched] = useState(false)

  const ctx = { role: s.identity?.role, verification: s.identity?.verificationStatus }
  const error = touched ? validateHandle(value, ctx) : null
  const advisory = touched && !error ? advisoryForHandle(value, ctx) : null
  const unchanged = value.trim() === handle
  const pseudonymous = /^Trainee_\d{4}$/.test(value.trim())

  const start = () => { setValue(handle); setTouched(false); setOpen(true) }

  const save = () => {
    setTouched(true)
    if (validateHandle(value, ctx)) return
    setTrainingHandle(value)
    setOpen(false)
  }

  return (
    <>
      <Card>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Your display name</div>
        <div className="row between gap-12">
          <span className="mono small grow" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {handle}
          </span>
          <Button size="sm" variant="ghost" onClick={start}>Change</Button>
        </div>
        <p className="tiny faint mt-12">
          Pseudonymous by default. You may opt into showing your name; you can never be
          required to.
        </p>
      </Card>

      {open && (
        <Sheet onClose={() => setOpen(false)} title="Display name">
          <p className="small dim">
            This is what your cohort sees on the leaderboard. Nothing from your health
            record is ever shown alongside it.
          </p>

          <div className="mt-24">
            <Field label="Display name" hint={`${value.trim().length}/${HANDLE_MAX} characters`}>
              <input
                className="input"
                value={value}
                maxLength={HANDLE_MAX + 6}
                autoFocus
                onChange={(e) => { setValue(e.target.value); setTouched(true) }}
                onKeyDown={(e) => e.key === 'Enter' && save()}
              />
            </Field>
          </div>

          {error && (
            <div className="tiny mt-8" style={{ color: 'var(--urgent)' }}>{error}</div>
          )}
          {advisory && (
            <div className="tiny mt-8" style={{ color: 'var(--watch)' }}>{advisory}</div>
          )}

          {!error && !pseudonymous && value.trim().length >= 3 && (
            <Card className="card--quiet mt-16">
              <div className="row gap-10">
                <Icon.info width={16} height={16} style={{ color: 'var(--watch)', flex: 'none', marginTop: 1 }} />
                <p className="tiny" style={{ color: 'var(--text-dim)' }}>
                  <strong>This name is visible to your whole cohort.</strong> Using your real
                  name is entirely optional and can be undone at any time.
                </p>
              </div>
            </Card>
          )}

          <div className="mt-16">
            <button
              className="btn btn--quiet btn--sm"
              onClick={() => { setValue(generateHandle()); setTouched(true) }}
            >
              Generate a new pseudonym
            </button>
          </div>

          <div className="stack gap-10 mt-24">
            <Button disabled={!!error || unchanged || value.trim().length < 3} onClick={save}>
              Save display name
            </Button>
            <Button variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
          </div>

          <FillIn>
            <strong>To fill in:</strong> profanity and impersonation moderation, and whether
            opting into a real name needs institution consent.
          </FillIn>
        </Sheet>
      )}
    </>
  )
}
