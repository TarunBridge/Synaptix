/**
 * Instrument icons.
 *
 * Where a photograph was supplied it is used directly — clipboard, forceps and
 * test tube are real objects cut out of their backgrounds by
 * scripts/process-instruments.mjs. No amount of SVG gradient work matches a
 * photograph of polished steel, so nothing tries to.
 *
 * The remaining slots are still drawn, and are marked below. Supplying photos
 * for those two is all that is needed to finish the set.
 */

export type TrayIconName =
  | 'scissors' | 'stethoscope' | 'testtube' | 'medicine' | 'clipboard'
  | 'breath' | 'gauge' | 'person'

interface P { size?: number; className?: string }

// Imported rather than referenced by path: Vite fingerprints each file, so a
// re-processed image can never be served from a stale browser cache.
import clipboardSrc from '../../assets/instruments/clipboard.png'
import scissorsSrc from '../../assets/instruments/scissors.png'
import testtubeSrc from '../../assets/instruments/testtube.png'
import stethoscopeSrc from '../../assets/instruments/stethoscope.png'
import scalpelSrc from '../../assets/instruments/scalpel.png'

/** A photographed instrument lying in the tray. */
function PhotoIcon({ src, alt, size = 30, className, scale = 1 }: {
  src: string; alt: string; size?: number; className?: string; scale?: number
}) {
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      width={size * scale}
      height={size * scale}
      style={{
        width: size * scale,
        height: size * scale,
        objectFit: 'contain',
        display: 'block',
        // Contact shadow so the object sits in the basin rather than floating.
        filter: 'drop-shadow(0 1.5px 1.5px rgba(30,29,27,0.38))',
      }}
      draggable={false}
    />
  )
}

export const Clipboard = (p: P) => <PhotoIcon src={clipboardSrc} alt="" {...p} />
export const Scissors = (p: P) => <PhotoIcon src={scissorsSrc} alt="" {...p} scale={1.06} />
export const TestTube = (p: P) => <PhotoIcon src={testtubeSrc} alt="" {...p} scale={1.04} />

/** Legacy key from the original kit — no tab uses it; kept so the registry
 *  stays exhaustive. Points at the test tube. */
export const Medicine = TestTube
export const Stethoscope = (p: P) => <PhotoIcon src={stethoscopeSrc} alt="" {...p} scale={1.12} />

/** Scalpel resting on the tray lip. */
export const Scalpel = ({ width = 118, className }: { width?: number; className?: string }) => (
  <img
    src={scalpelSrc}
    alt=""
    className={className}
    style={{
      width,
      height: 'auto',
      display: 'block',
    }}
    draggable={false}
  />
)

const V = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 24 24' }

/** Steel ramp used by every instrument body. */
function SteelDefs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-steel`} x1="0.15" y1="0" x2="0.7" y2="1">
        <stop offset="0" stopColor="#FDFCFB" />
        <stop offset="0.22" stopColor="#D8D6D2" />
        <stop offset="0.48" stopColor="#96948F" />
        <stop offset="0.68" stopColor="#E6E4E0" />
        <stop offset="1" stopColor="#6F6D68" />
      </linearGradient>
      <linearGradient id={`${id}-dark`} x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stopColor="#8A8883" />
        <stop offset="0.5" stopColor="#5A5854" />
        <stop offset="1" stopColor="#3C3B38" />
      </linearGradient>
      <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.9" />
        <stop offset="0.35" stopColor="#DCE6E5" stopOpacity="0.5" />
        <stop offset="0.75" stopColor="#FFFFFF" stopOpacity="0.85" />
        <stop offset="1" stopColor="#A9B4B3" stopOpacity="0.6" />
      </linearGradient>
      <filter id={`${id}-cast`} x="-30%" y="-30%" width="170%" height="170%">
        <feDropShadow dx="0.35" dy="0.7" stdDeviation="0.5" floodColor="#2A2926" floodOpacity="0.42" />
      </filter>
    </defs>
  )
}

const EDGE = '#33322F'

/* ── Person — AWAITING PHOTOGRAPH ───────────────────────────  */
export const Person = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-pr" />
    <g filter="url(#ic-pr-cast)" stroke={EDGE} strokeWidth={0.6} strokeLinejoin="round">
      <path fill="url(#ic-pr-steel)" d="M12,7.6 m-3.5,0 a3.5,3.9 0 1,1 7,0 a3.5,3.9 0 1,1 -7,0" />
      <path fill="url(#ic-pr-dark)" d="M12,13.6 C15.9,13.6 19,16.4 19.3,21.3 L4.7,21.3 C5,16.4 8.1,13.6 12,13.6 Z" />
    </g>
    <path fill="none" stroke="#EDEBE7" strokeWidth={0.8} opacity="0.8" d="M10,14.6 L12,17 L14,14.6" />
    <path fill="#FFFFFF" opacity="0.5" d="M10,5.1 A3.3,3.6 0 0,1 12.7,4.2 A2.8,3 0 0,0 10.6,6.4 Z" />
  </svg>
)

/* ── Lungs — AWAITING PHOTOGRAPH ────────────────────────────  */
export const Breath = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-br" />
    <g filter="url(#ic-br-cast)" stroke={EDGE} strokeWidth={0.6} strokeLinejoin="round">
      <path fill="url(#ic-br-steel)" d="M12,12.4 Q12,9.7 14.1,9.7 Q17,9.7 17.8,14.1 Q18.4,17.5 18.1,19.2 Q17.9,20.6 16.4,20.3 L14.4,19.8 Q12.7,19.3 12.5,17.7 Z" />
      <path fill="url(#ic-br-steel)" d="M12,12.4 Q12,9.7 9.9,9.7 Q7,9.7 6.2,14.1 Q5.6,17.5 5.9,19.2 Q6.1,20.6 7.6,20.3 L9.6,19.8 Q11.3,19.3 11.5,17.7 Z" />
      <path fill="none" stroke="url(#ic-br-dark)" strokeWidth={1.6} strokeLinecap="round" d="M12,4 L12,12.4" />
      <path fill="none" stroke="url(#ic-br-dark)" strokeWidth={1.6} strokeLinecap="round" d="M9.5,6.5 L12,4 L14.5,6.5" />
    </g>
  </svg>
)

/* ── Gauge ──────────────────────────────────────────────────  */
export const Gauge = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-gg" />
    <g filter="url(#ic-gg-cast)" stroke={EDGE} strokeWidth={0.6}>
      <path fill="url(#ic-gg-steel)" d="M12,12.4 m-8.2,0 a8.2,8.2 0 1,1 16.4,0 a8.2,8.2 0 1,1 -16.4,0" />
      <path fill="#F6F5F2" d="M12,12.4 m-6.4,0 a6.4,6.4 0 1,1 12.8,0 a6.4,6.4 0 1,1 -12.8,0" />
    </g>
    <path fill="none" stroke="#6E6C67" strokeWidth={0.6} strokeLinecap="round"
      d="M7.6,9.2 L8.5,10 M12,7.4 L12,8.6 M16.4,9.2 L15.5,10 M6.2,13.2 L7.4,13.2 M17.8,13.2 L16.6,13.2" />
    <path fill="none" stroke="#3C3B38" strokeWidth={1.1} strokeLinecap="round" d="M12,12.4 L15.2,9.8" />
    <path fill="var(--surgical-green)" d="M12,12.4 m-1.4,0 a1.4,1.4 0 1,1 2.8,0 a1.4,1.4 0 1,1 -2.8,0" />
  </svg>
)

/* ── Cross for the bowl ─────────────────────────────────────  */
export const GreenCross = ({ size = 24, className }: P) => {
  const d = 'M9.2,4.5 L14.8,4.5 Q15.3,4.5 15.3,5 L15.3,8.7 L19,8.7 Q19.5,8.7 19.5,9.2 L19.5,14.8 Q19.5,15.3 19,15.3 L15.3,15.3 L15.3,19 Q15.3,19.5 14.8,19.5 L9.2,19.5 Q8.7,19.5 8.7,19 L8.7,15.3 L5,15.3 Q4.5,15.3 4.5,14.8 L4.5,9.2 Q4.5,8.7 5,8.7 L8.7,8.7 L8.7,5 Q8.7,4.5 9.2,4.5 Z'
  return (
    <svg {...V} width={size} height={size} className={className}>
      <defs>
        <linearGradient id="sxCross" x1="0.2" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#3FA37B" />
          <stop offset="0.45" stopColor="var(--surgical-green)" />
          <stop offset="1" stopColor="#0B5F58" />
        </linearGradient>
      </defs>
      <g transform="translate(0.4,0.5)"><path d={d} fill="#FFFFFF" opacity="0.35" /></g>
      <g transform="translate(-0.25,-0.3)"><path d={d} fill="#000000" opacity="0.45" /></g>
      <path d={d} fill="url(#sxCross)" stroke="#0A3D38" strokeWidth={0.4} />
    </svg>
  )
}

export const TRAY_ICONS: Record<TrayIconName, (p: P) => React.ReactElement> = {
  scissors: Scissors,
  stethoscope: Stethoscope,
  testtube: TestTube,
  medicine: Medicine,
  clipboard: Clipboard,
  breath: Breath,
  gauge: Gauge,
  person: Person,
}
