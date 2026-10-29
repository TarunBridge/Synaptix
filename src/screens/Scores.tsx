import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Field, Icon, Metric, Sheet, timeAgo } from '../components/ui'
import { NavBar } from '../components/shell'
import { setTrainingHandle, useApp } from '../lib/app'
import { professionalFeaturesUnlocked } from '../lib/rbac'
import { useBoard } from '../lib/useBoard'
import { useRealBackend } from '../lib/auth/provider'
import {
  fetchBoard, fetchStanding, setHandleRemote,
  type BoardRow, type BoardScope, type Standing,
} from '../lib/auth/trainingBoard'
import { myCoachNotes, type CoachNote } from '../lib/auth/supervisor'
import {
  EXERCISES, HANDLE_MAX, advisoryForHandle, generateHandle, validateHandle,
} from '../lib/training'
import { audit } from '../lib/store'
import { VerificationBanner } from './MedicalHome'

export default function Scores() {
  const nav = useNavigate()
  const s = useApp()
  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)
  // Real board when a backend is configured; the old local array otherwise.
  const { rank: myRank } = useBoard(ti)
  const week = s.training.sessions.filter((x) => Date.now() - x.startedAt < 7 * 864e5)
  const weekDelta = week.reduce((n, x) => n + x.edgeDelta, 0)

  /*
   * Notes a supervisor wrote about my runs (migration 0015).
   *
   * Read-only, and empty for every account nobody has supervised - which is
   * most of them, so the card is hidden rather than shown empty. The trainee
   * cannot write, edit or delete a note: there is no policy for it.
   */
  const real = useRealBackend()
  const [notes, setNotes] = useState<CoachNote[]>([])
  useEffect(() => {
    if (!real) return
    let cancelled = false
    myCoachNotes(10)
      .then((n) => { if (!cancelled) setNotes(n) })
      .catch(() => { /* no notes, or not eligible: the card stays hidden */ })
    return () => { cancelled = true }
  }, [real])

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

      {notes.length > 0 && (
        <Card className="stack gap-12">
          <div className="eyebrow">Supervisor notes</div>
          {notes.map((n) => (
            <div key={n.noteId} className="stack gap-4">
              <div className="row between gap-8">
                <span className="tiny strong" style={{ color: 'var(--accent)' }}>{n.authorHandle}</span>
                <span className="tiny faint">{timeAgo(n.createdAt)}</span>
              </div>
              <p className="small dim">{n.note}</p>
              <span className="tiny faint">{n.exercise}</span>
            </div>
          ))}
        </Card>
      )}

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
  const real = useRealBackend()
  const ti = s.training.identity
  const unlocked = professionalFeaturesUnlocked(s.identity?.verificationStatus)

  const [scope, setScope] = useState<BoardScope>('GLOBAL')
  const [rows, setRows] = useState<BoardRow[] | null>(null)
  const [standing, setStanding] = useState<Standing | null>(null)
  const [err, setErr] = useState('')

  /*
   * Real rows, ranked by the database.
   *
   * This board used to be COHORT, a hard-coded array in lib/training.ts,
   * with the local score spliced in - so everybody saw the same six
   * invented trainees and their own position among them. Ranking happens
   * server-side now because it has to: RLS stops a client from reading
   * anyone else's row, which is correct, so the ordering cannot be done
   * here.
   */
  useEffect(() => {
    if (!real || !unlocked) return
    let cancelled = false
    setRows(null); setErr('')
    Promise.all([fetchBoard(scope, 50), fetchStanding()])
      .then(([b, st]) => { if (!cancelled) { setRows(b); setStanding(st) } })
      .catch((e: unknown) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : String(e))
      })
    return () => { cancelled = true }
  }, [scope, real, unlocked])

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

  const empty = rows !== null && rows.length === 0

  return (
    <div className="screen">
      <NavBar title="Leaderboard" onBack={() => nav('/app/train')} />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <div className="row gap-10">
            <Icon.shield width={17} height={17} style={{ color: 'var(--accent)', flex: 'none', marginTop: 1 }} />
            <p className="tiny faint">
              This board is served from the training identity domain. It has no join path
              to any health record - by architecture, not by policy.
            </p>
          </div>
        </Card>

        <div className="row gap-8">
          {(['GLOBAL', 'COHORT'] as BoardScope[]).map((sc) => (
            <button key={sc} className="chip" aria-pressed={scope === sc} onClick={() => setScope(sc)}>
              {sc === 'GLOBAL' ? 'Everyone' : (standing?.cohort ?? 'My cohort')}
            </button>
          ))}
        </div>

        {!real && (
          <Card className="card--quiet">
            <div className="tiny" style={{ color: 'var(--watch)' }}>
              Demo mode. Set VITE_AUTH_MODE=supabase to see the live board.
            </div>
          </Card>
        )}

        {err && (
          <Card className="card--quiet">
            <div className="tiny" style={{ color: 'var(--urgent)' }}>Could not load the board: {err}</div>
          </Card>
        )}

        {rows === null && real && !err && <p className="small faint">Loading...</p>}

        {empty && (
          <Card>
            <p className="small dim">
              {scope === 'GLOBAL'
                ? 'Nobody has completed a drill yet. Finish one and you are the board.'
                : 'Nobody in your cohort has completed a drill yet.'}
            </p>
          </Card>
        )}

        {rows !== null && rows.length > 0 && (
          <Card className="stack gap-2">
            {rows.map((r) => (
              <div className="metric" key={`${r.rank}-${r.handle}`} style={{ padding: '12px 0' }}>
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
        )}

        {/* Your own standing, which matters most when you are below the cut. */}
        {standing && !rows?.some((r) => r.isYou) && (
          <Card className="card--accent">
            <div className="eyebrow" style={{ marginBottom: 8 }}>Your standing</div>
            <Metric label="Edge Score" value={standing.edgeScore} />
            <Metric label={scope === 'GLOBAL' ? 'Overall' : 'In your cohort'}
              value={`#${scope === 'GLOBAL' ? standing.globalRank : standing.cohortRank}`} />
            <Metric label="Sessions recorded" value={standing.sessions} />
          </Card>
        )}

        <DisplayNameCard handle={standing?.handle ?? ti?.handle ?? ''} />
      </div>
    </div>
  )
}


// ── Display name ─────────────────────────────────────────────
// The one place a user can put something identifying on a public board,
// so the sheet states the consequence plainly before they commit.
function DisplayNameCard({ handle }: { handle: string }) {
  const s = useApp()
  const real = useRealBackend()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(handle)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [remoteErr, setRemoteErr] = useState('')

  const ctx = { role: s.identity?.role, verification: s.identity?.verificationStatus }
  const error = touched ? validateHandle(value, ctx) : null
  const advisory = touched && !error ? advisoryForHandle(value, ctx) : null
  const unchanged = value.trim() === handle
  const pseudonymous = /^Trainee_\d{4}$/.test(value.trim())

  const start = () => { setValue(handle); setTouched(false); setOpen(true) }

  /*
   * The database is the authority on the name.
   *
   * validateHandle() still runs first so the user gets an instant answer,
   * but uniqueness cannot be decided here - the client can only see its
   * own row - and the shape rules are repeated as a CHECK constraint in
   * 0010 because a client-side rule is a suggestion. The RPC raises
   * sentences rather than SQLSTATEs, so whatever it says is shown.
   */
  const save = () => {
    setTouched(true)
    if (validateHandle(value, ctx)) return
    if (!real) { setTrainingHandle(value); setOpen(false); return }
    setSaving(true); setRemoteErr('')
    setHandleRemote(value.trim())
      .then((saved) => { setTrainingHandle(saved); setOpen(false) })
      .catch((e: unknown) => setRemoteErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setSaving(false))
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
            {remoteErr && (
              <p className="tiny mt-8" style={{ color: 'var(--urgent)' }}>{remoteErr}</p>
            )}
            <Button disabled={!!error || unchanged || saving || value.trim().length < 3} onClick={save}>
              {saving ? 'Saving...' : 'Save display name'}
            </Button>
            <Button variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
          </div>

        </Sheet>
      )}
    </>
  )
}
