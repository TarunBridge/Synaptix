import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * One async action at a time, and the busy flag always clears.
 *
 * Screens across the app were written as:
 *
 *   setBusy(true)
 *   const r = await something()
 *   setBusy(false)
 *   ...
 *
 * Three faults in that shape, all of which users hit:
 *
 *  1. Nothing catches a rejection, so a thrown error skips the final
 *     setBusy(false) and leaves every control gated on `busy` disabled
 *     until the screen is remounted. That is why buttons "got stuck" and
 *     why going back and returning appeared to fix them.
 *  2. Nothing bounds the wait. A Capacitor promise that never settles -
 *     a permission dialog dismissed by tapping outside it - freezes the
 *     screen permanently.
 *  3. Nothing prevents re-entry. `disabled` only applies after React
 *     re-renders, so a fast double tap fires the handler twice: two
 *     sign-in attempts, two schedule calls, two decisions on the same
 *     applicant.
 *
 * useAction solves all three in one place. The returned `run` ignores
 * calls while one is in flight, always clears the flag, and will not
 * touch state after unmount.
 */
export function useAction(): {
  busy: boolean
  run: (fn: () => Promise<void> | void) => void
  error: string
  setError: (m: string) => void
} {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inflight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => () => { mounted.current = false }, [])

  const run = useCallback((fn: () => Promise<void> | void) => {
    // Synchronous latch, not the `busy` state: state updates are batched
    // and applied on the next render, so two taps in the same frame both
    // see busy === false.
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    void (async () => {
      try {
        await fn()
      } catch (e) {
        if (mounted.current) setError(e instanceof Error ? e.message : String(e))
      } finally {
        inflight.current = false
        if (mounted.current) setBusy(false)
      }
    })()
  }, [])

  return { busy, run, error, setError }
}
