import { useEffect, useState } from 'react'

/**
 * Splash — matched to the reference screen.
 *
 *   background  #FFFFFF      wordmark  #0F766E, 700, ~0.16em tracking
 *   subtitle    #0F766E, ~0.22em tracking, near the lower edge
 *
 * Colours are literal rather than tokenised: a splash paints before the
 * theme is meaningful, and the brand lock-up should look identical every
 * launch regardless of the user's day/night preference.
 */

/*
 * The launch is two stages: Android draws the teal logo screen for 1000ms
 * (windowSplashScreenAnimationDuration in styles.xml), then the WebView
 * paints this one. 1600 keeps the whole sequence under three seconds.
 */
export const SPLASH_MS = 1600

export default function Splash({ onDone, autoContinue = true }: {
  onDone?: () => void
  /**
   * False holds the splash until the caller says so.
   *
   * App renders this while it is still asking Supabase whether the stored
   * session is real. Without the hold, a stale store showed the home screen for
   * a frame and then yanked it away to the login screen, which looks like a
   * crash. The animation is finite, so the component keeps re-arming rather than
   * sitting on a finished splash.
   */
  autoContinue?: boolean
}) {
  const [leaving, setLeaving] = useState(false)
  const [armed, setArmed] = useState(0)

  useEffect(() => {
    if (!onDone || !autoContinue) {
      // Hold at the end of the animation until the caller is ready. The timeout
      // is re-armed every few seconds so a slow check does not look frozen.
      if (!autoContinue) {
        const t = setTimeout(() => setArmed((n) => n + 1), 2400)
        return () => clearTimeout(t)
      }
      return
    }
    setLeaving(false)
    const a = setTimeout(() => setLeaving(true), SPLASH_MS - 320)
    const b = setTimeout(onDone, SPLASH_MS)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [onDone, autoContinue, armed])

  return (
    <div className="splash" data-leaving={leaving}>
      <div className="splash__mark">
        <h1 className="splash__word">Synaptix</h1>
      </div>
      <p className="splash__tag">Medical Intelligence Platform</p>
    </div>
  )
}

/** The same lock-up, reusable at the top of auth screens. */
export function Wordmark({ tagline = true }: { tagline?: boolean }) {
  return (
    <div className="wordmark">
      <div className="wordmark__word">Synaptix</div>
      {tagline && <div className="wordmark__tag">Medical Intelligence Platform</div>}
    </div>
  )
}
