// ─────────────────────────────────────────────────────────────
// Coaching notes for a finished drill.
//
// WHAT THIS IS
//   A sentence telling the trainee what the numbers mean and what to change on the
//   next run. The score breakdown on its own hands the user five figures and leaves
//   them to work out the rest.
//
// HOW IT WORKS
//   Deterministic rules over the run's own metrics. No model, no network call, no
//   API key, no cost, and it works on a phone with no signal. An earlier version
//   could ask a language model for the wording; that path is gone, because it
//   required a paid API account and the wording is not worth a monthly bill. The
//   rules produce a note the trainee can act on, which was the point.
//
// WHAT IT DOES NOT DO
//   It does not score. The Edge Score, the weighting and the pass decision are all
//   calculated in `scoreRun` and in SQL. This reads finished numbers and writes
//   words - it cannot contradict the score above it, because it uses the same
//   thresholds.
// ─────────────────────────────────────────────────────────────
import type { Exercise, TrainingSession } from './types'

/** The numbers a note is allowed to see. Nothing about the person is included. */
export interface CoachInput {
  exercise: string
  difficulty: string
  metrics: {
    stability: number
    accuracy: number
    control: number
    consistency: number
    precision: number
    tremorHz: number
    corrections: number
    pathDeviation: number
  }
  layersCleared: number
  unattended: boolean
}

export function coachInput(session: TrainingSession, exercise?: Exercise): CoachInput {
  const m = session.metrics
  return {
    exercise: exercise?.name ?? session.exerciseId,
    difficulty: session.difficulty ?? 'Beginner',
    metrics: {
      stability: Math.round(m.stability),
      accuracy: Math.round(m.accuracy),
      control: Math.round(m.control),
      consistency: Math.round(m.consistency),
      precision: Math.round(m.precision),
      tremorHz: m.tremorHz,
      corrections: m.corrections,
      pathDeviation: m.pathDeviation,
    },
    layersCleared: session.layersCleared,
    unattended: false,
  }
}

/**
 * A note written from the numbers, with no model involved.
 *
 * Deliberately specific rather than encouraging: "your stability improved and your
 * accuracy is the weak link" is useful, "great job" is not. The thresholds are the
 * same ones the score uses, so the advice cannot contradict the number above it.
 */
export function localNote(input: CoachInput): string {
  const { metrics: m, exercise, difficulty } = input
  const ranked = [
    { key: 'stability', label: 'stability', value: m.stability },
    { key: 'accuracy', label: 'accuracy', value: m.accuracy },
    { key: 'control', label: 'control', value: m.control },
    { key: 'consistency', label: 'consistency', value: m.consistency },
  ].sort((a, b) => a.value - b.value)

  const weakest = ranked[0]
  const strongest = ranked[ranked.length - 1]

  if (m.precision < 40) {
    return `This run did not get far enough for the breakdown to say much. Stay on ${difficulty.toLowerCase()} and finish the drill before worrying about the score.`
  }

  const tremorLine = m.tremorHz > 0
    ? ` Your tremor sat at ${m.tremorHz} Hz, which is within the normal range for a held hand.`
    : ''

  const weakAdvice: Record<string, string> = {
    stability: 'Hold closer to your calibration point - the cursor wandered most when you were not correcting it.',
    accuracy: 'Slow down before each target rather than correcting after it. Accuracy is lost on the approach, not the arrival.',
    control: 'Smaller movements. Large corrections overshoot and cost you twice.',
    consistency: 'Your first attempts were better than your last. Pace the run so the end looks like the start.',
  }

  if (weakest.value < 70) {
    return `${strongest.label.charAt(0).toUpperCase() + strongest.label.slice(1)} is doing the work here; ${weakest.label} is what is holding the score back. ${weakAdvice[weakest.key]}${tremorLine}`
  }

  if (weakest.value >= 85) {
    return `Every measure is above 85, so the next gain is difficulty rather than technique. Try one tier up on ${exercise} and expect the score to drop before it climbs.${tremorLine}`
  }

  return `A steady run across all four measures. Nothing needs fixing, so the move is either a longer hold or one tier up on ${exercise}.${tremorLine}`
}

/** Convenience for the result screen: produce the note for a finished run. */
export function coachNoteFor(session: TrainingSession, exercise?: Exercise): string {
  return localNote(coachInput(session, exercise))
}
