// ─────────────────────────────────────────────────────────────
// Supervisor - what a verified doctor gets that a student does not.
//
// WHY THIS SCREEN EXISTS
//   A doctor account used to open the same home, the same three drills and
//   the same leaderboard as a first-year student, with a different word on
//   the profile. The role was decoration. It now carries a real capability:
//   reading the cohort's recent runs and leaving a coaching note on one.
//
// WHAT IT SHOWS, AND WHAT IT REFUSES TO SHOW
//   Handles, drills, scores, five metrics, timestamps. Never a legal name,
//   never an account id, and never a health record - there is no path from
//   this screen to the health domain in the database, so there is none here
//   either. The card at the top says so, because a reviewer will ask.
//
// THE NOTE
//   "Suggest wording" runs the same rules-only coach (lib/coach.ts) that
//   writes the note after a trainee's own run. One tap fills the box with a
//   specific sentence about the weakest metric; the doctor edits it or
//   replaces it. No model, no network, no key, no bill - which is also why
//   it works on a phone at a demo with no signal.
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Button, Card, Icon, Metric, Sheet, timeAgo,
} from '../components/ui'
import { NavBar } from '../components/shell'
import { useApp } from '../lib/app'
import { canSupervise, supervisorBlockedReason } from '../lib/rbac'
import { useRealBackend } from '../lib/auth/provider'
import {
  leaveNote, recentRuns, type SupervisorRun,
} from '../lib/auth/supervisor'
import { useAction } from '../lib/useAction'
import { EXERCISES } from '../lib/training'
import { localNote } from '../lib/coach'

function exerciseName(id: string): string {
  return EXERCISES.find((e) => e.exerciseId === id)?.name ?? id
}

export default function Supervisor() {
  const nav = useNavigate()
  const s = useApp()
  const real = useRealBackend()
  const allowed = canSupervise(s.identity?.role, s.identity?.verificationStatus)
  const blocked = supervisorBlockedReason(s.identity?.role, s.identity?.verificationStatus)

  const [runs, setRuns] = useState<SupervisorRun[] | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<SupervisorRun | null>(null)

  const load = useCallback(() => {
    if (!real || !allowed) { setRuns([]); return }
    setErr('')
    recentRuns(30)
      .then(setRuns)
      .catch((e: unknown) => {
        setRuns([])
        setErr(e instanceof Error ? e.message : String(e))
      })
  }, [real, allowed])

  useEffect(load, [load])

  if (!allowed) {
    return (
      <div className="screen">
        <NavBar title="Supervisor" onBack={() => nav('/app/home')} />
        <div className="stack gap-16" style={{ paddingTop: 40 }}>
          <div className="center stack gap-12">
            <Icon.lock width={32} height={32} style={{ color: 'var(--watch)', margin: '0 auto' }} />
            <h2>Not available yet</h2>
            <p className="dim small">{blocked}</p>
          </div>
          <Card className="card--quiet">
            <p className="tiny faint">
              The check happens in the database, not on this screen. Even a modified
              build gets an empty list and a refusal, because
              <span className="mono"> training.is_supervisor() </span>
              reads the verified role from the server.
            </p>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      <NavBar title="Supervisor" onBack={() => nav('/app/train')} />
      <div className="stack gap-14">
        <Card className="card--quiet">
          <div className="row gap-10">
            <Icon.shield width={17} height={17} style={{ color: 'var(--accent)', flex: 'none', marginTop: 1 }} />
            <p className="tiny faint">
              Recent runs from the training cohort. Handles only: there is no name,
              no account id and no health record on this path, by architecture rather
              than by policy.
            </p>
          </div>
        </Card>

        {err && (
          <Card className="card--quiet">
            <div className="tiny" style={{ color: 'var(--urgent)' }}>Could not load runs: {err}</div>
          </Card>
        )}

        {runs === null && <p className="small faint">Loading recent runs...</p>}

        {runs !== null && runs.length === 0 && !err && (
          <Card>
            <p className="small dim">
              No runs recorded yet. When anybody on the board finishes a drill it
              appears here.
            </p>
          </Card>
        )}

        {runs !== null && runs.length > 0 && (
          <Card className="stack gap-2">
            {runs.map((r) => (
              <button
                key={r.sessionId}
                className="listrow"
                onClick={() => setOpen(r)}
              >
                <span className="listrow__icon"><Icon.train width={17} height={17} /></span>
                <span className="grow stack gap-4" style={{ minWidth: 0 }}>
                  <span className="row between gap-8">
                    <span className="small strong">
                      {r.isYou ? 'YOU' : r.handle}
                    </span>
                    <span className="mono small">{r.score}</span>
                  </span>
                  <span className="tiny faint">
                    {exerciseName(r.exercise)} - {r.difficulty} - {timeAgo(r.startedAt)}
                    {r.noteCount > 0 ? ` - ${r.noteCount} note${r.noteCount > 1 ? 's' : ''}` : ''}
                  </span>
                </span>
                <Icon.chev width={16} height={16} style={{ color: 'var(--text-faint)', flex: 'none' }} />
              </button>
            ))}
          </Card>
        )}

        <p className="tiny faint center">
          Notes are written to the audit log against your account.
        </p>
      </div>

      {open && (
        <NoteSheet
          run={open}
          onClose={() => setOpen(null)}
          onSaved={() => { setOpen(null); load() }}
        />
      )}
    </div>
  )
}

function NoteSheet({ run, onClose, onSaved }: {
  run: SupervisorRun
  onClose: () => void
  onSaved: () => void
}) {
  const [note, setNote] = useState('')
  const { busy, run: act, error, setError } = useAction()

  const m = run.metrics
  const suggestion = () => localNote({
    exercise: exerciseName(run.exercise),
    difficulty: run.difficulty,
    metrics: {
      stability: m.stability,
      accuracy: m.accuracy,
      control: m.control,
      consistency: m.consistency,
      precision: m.precision,
      tremorHz: m.tremorHz,
      corrections: m.corrections,
      pathDeviation: m.pathDeviation,
    },
    layersCleared: run.layersCleared,
    unattended: false,
  })

  const save = () => act(async () => {
    setError('')
    const trimmed = note.trim()
    if (trimmed.length < 4) { setError('Write a sentence before sending.'); return }
    await leaveNote(run.sessionId, trimmed)
    onSaved()
  })

  return (
    <Sheet title={run.isYou ? 'Your own run' : run.handle} onClose={onClose}>
      <div className="stack gap-14">
        <div className="row between gap-10">
          <div>
            <div className="strong">{exerciseName(run.exercise)}</div>
            <div className="tiny faint">{run.difficulty} - {timeAgo(run.startedAt)}</div>
          </div>
          <div className="midnum" style={{ fontSize: 24 }}>{run.score}</div>
        </div>

        <Card className="card--quiet">
          <Metric label="Stability" value={m.stability} />
          <Metric label="Accuracy" value={m.accuracy} />
          <Metric label="Control" value={m.control} />
          <Metric label="Consistency" value={m.consistency} />
          <Metric label="Tremor" value={`${m.tremorHz} Hz`} />
          <Metric label="Corrections" value={m.corrections} />
          <Metric label="Path deviation" value={`${m.pathDeviation} mm`} />
        </Card>

        {run.isYou ? (
          <Card>
            <p className="small dim">
              This is your own run, so there is nothing to supervise. Open it on a
              trainee's row instead.
            </p>
          </Card>
        ) : (
          <>
            <div className="field">
              <label className="small strong" htmlFor="coach-note">Coaching note</label>
              <textarea
                id="coach-note"
                className="textarea"
                maxLength={400}
                placeholder="What should they change on the next run?"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <span className="tiny faint">{note.length}/400</span>
            </div>

            <div className="row gap-8">
              <Button variant="ghost" size="sm" onClick={() => setNote(suggestion())} disabled={busy}>
                Suggest wording
              </Button>
            </div>

            {error && <p className="small" style={{ color: 'var(--urgent)' }}>{error}</p>}

            <Button size="wide" onClick={save} disabled={busy}>
              {busy ? 'Sending...' : 'Send note'}
            </Button>
            <p className="tiny faint">
              The trainee reads this in Scores. Your handle is attached; your name is not.
            </p>
          </>
        )}
      </div>
    </Sheet>
  )
}
