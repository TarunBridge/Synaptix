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

export default function Splash({ onDone }: { onDone?: () => void }) {
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (!onDone) return
    const a = setTimeout(() => setLeaving(true), SPLASH_MS - 320)
    const b = setTimeout(onDone, SPLASH_MS)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [onDone])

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
