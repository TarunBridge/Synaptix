import { useEffect, useState } from 'react'
import { useRealBackend } from './auth/provider'
import { fetchBoard, fetchStanding, type BoardRow } from './auth/trainingBoard'
import { leaderboard, rankOf } from './training'

/**
 * The rank and the nearby rows, from the server when there is one.
 *
 * Three screens - the medical home card, the Scores summary and the
 * post-run leaderboard update - each built their own board from
 * `leaderboard(ti)`, which merged the local score into a hard-coded array
 * of six invented trainees. Every trainee in the app therefore saw the
 * same six names and an entirely fictional position among them.
 *
 * This hook replaces that with the real board and keeps the old
 * calculation as the demo-mode fallback, so the prototype path still
 * renders something while VITE_AUTH_MODE is unset.
 */
export function useBoard(identity: { handle: string; edgeScore: number } | null): {
  rows: BoardRow[]
  rank: number
  loading: boolean
  live: boolean
} {
  const real = useRealBackend()
  const [rows, setRows] = useState<BoardRow[] | null>(null)
  const [rank, setRank] = useState(0)

  useEffect(() => {
    if (!real || !identity) return
    let cancelled = false
    Promise.all([fetchBoard('GLOBAL', 50), fetchStanding()])
      .then(([b, st]) => {
        if (cancelled) return
        setRows(b)
        setRank(st?.globalRank ?? 0)
      })
      .catch(() => { if (!cancelled) setRows([]) })
    return () => { cancelled = true }
    // identity is read for its presence only; refetching on every score
    // change would hammer the RPC after each run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, !!identity])

  if (!real) {
    const local = identity ? leaderboard(identity) : []
    return {
      rows: local.map((r) => ({ rank: r.rank, handle: r.handle, edgeScore: r.edgeScore, isYou: r.isYou })),
      rank: local.length ? rankOf(local) : 0,
      loading: false,
      live: false,
    }
  }

  return {
    rows: rows ?? [],
    rank: rank || (rows?.find((r) => r.isYou)?.rank ?? 0),
    loading: rows === null,
    live: true,
  }
}
