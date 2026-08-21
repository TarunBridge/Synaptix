/**
 * Instrument icons — photographic-metal style, matching the reference tray.
 *
 * v2 drew these as engraved outlines. The reference renders them as solid
 * steel instruments lying in the tray, so these are filled shapes with a
 * value ramp across each form, a dark contact edge and a cast shadow. An
 * outline reads as a diagram; a filled shape with a highlight and a shadow
 * reads as an object sitting on a surface.
 *
 * Each icon carries its own <defs> with namespaced ids, so several can be
 * mounted on one page without gradient collisions.
 */

export type TrayIconName =
  | 'scissors' | 'stethoscope' | 'testtube' | 'medicine' | 'clipboard'
  | 'breath' | 'gauge' | 'person'

interface P { size?: number; className?: string }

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

/* ── Scissors ───────────────────────────────────────────────  */
export const Scissors = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-sc" />
    <g filter="url(#ic-sc-cast)" stroke={EDGE} strokeWidth={0.55} strokeLinejoin="round">
      <path fill="url(#ic-sc-steel)" d="M11.5,11.6 L7.5,2.9 Q7.3,2.3 7.9,2.2 Q8.6,2.1 8.9,2.7 L12.6,10.7 Z" />
      <path fill="url(#ic-sc-steel)" d="M12.5,11.6 L16.5,2.9 Q16.7,2.3 16.1,2.2 Q15.4,2.1 15.1,2.7 L11.4,10.7 Z" />
      <path fill="url(#ic-sc-dark)" d="M11.1,12.6 L9.9,15.9 L8.7,15.5 L10.2,12.1 Z" />
      <path fill="url(#ic-sc-dark)" d="M12.9,12.6 L14.1,15.9 L15.3,15.5 L13.8,12.1 Z" />
      <path fill="none" stroke={EDGE} strokeWidth={1.6} d="M8.6,18.6 m-2.4,-0.2 a2.4,2.3 0 1,1 4.8,0.4 a2.4,2.3 0 1,1 -4.8,-0.4" />
      <path fill="none" stroke={EDGE} strokeWidth={1.6} d="M15.4,18.6 m-2.4,0.2 a2.4,2.3 0 1,0 4.8,-0.4 a2.4,2.3 0 1,0 -4.8,0.4" />
      <path fill="url(#ic-sc-dark)" d="M12,11.9 m-1.3,0 a1.3,1.3 0 1,1 2.6,0 a1.3,1.3 0 1,1 -2.6,0" />
    </g>
    <path fill="#FFFFFF" opacity="0.7" d="M8.5,3.6 L11.4,9.9 L10.8,10.1 L7.9,3.8 Z" />
    <path fill="#FFFFFF" opacity="0.7" d="M15.5,3.6 L12.6,9.9 L13.2,10.1 L16.1,3.8 Z" />
  </svg>
)

/* ── Test tube ──────────────────────────────────────────────  */
export const TestTube = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-tt" />
    <g filter="url(#ic-tt-cast)">
      <path fill="url(#ic-tt-glass)" stroke={EDGE} strokeWidth={0.75} strokeLinejoin="round"
        d="M9.3,4.6 L9.3,17 A2.7,2.7 0 0,0 14.7,17 L14.7,4.6 Z" />
      <path fill="var(--surgical-green)" opacity="0.9"
        d="M9.3,12.3 Q12,11.3 14.7,12.3 L14.7,17 A2.7,2.7 0 0,1 9.3,17 Z" />
      <path fill="url(#ic-tt-steel)" stroke={EDGE} strokeWidth={0.7} strokeLinejoin="round"
        d="M8,3.5 L16,3.5 Q16.4,3.5 16.4,4.05 Q16.4,4.6 16,4.6 L8,4.6 Q7.6,4.6 7.6,4.05 Q7.6,3.5 8,3.5 Z" />
    </g>
    <path fill="none" stroke={EDGE} strokeWidth={0.5} opacity="0.75"
      d="M9.3,7.6 L10.9,7.6 M9.3,9.6 L10.4,9.6 M9.3,14.4 L10.4,14.4" />
    <path fill="#FFFFFF" opacity="0.85" d="M10.3,5.6 L11,5.6 L11,16.4 Q10.3,16 10.3,15.2 Z" />
  </svg>
)

/** Kept in the registry for compatibility. */
export const Medicine = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-md" />
    <g filter="url(#ic-md-cast)" stroke={EDGE} strokeWidth={0.6} strokeLinejoin="round">
      <path fill="url(#ic-md-steel)" d="M7.2,8.4 Q7.2,7 8.6,7 L15.4,7 Q16.8,7 16.8,8.4 L16.8,18.6 Q16.8,20 15.4,20 L8.6,20 Q7.2,20 7.2,18.6 Z" />
      <path fill="url(#ic-md-dark)" d="M8.6,3.9 L15.4,3.9 L15.4,7 L8.6,7 Z" />
    </g>
    <path fill="var(--surgical-green)" d="M11.1,10.9 L12.9,10.9 L12.9,12.8 L14.8,12.8 L14.8,14.6 L12.9,14.6 L12.9,16.5 L11.1,16.5 L11.1,14.6 L9.2,14.6 L9.2,12.8 L11.1,12.8 Z" />
  </svg>
)

/* ── Clipboard ──────────────────────────────────────────────  */
export const Clipboard = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-cb" />
    <g filter="url(#ic-cb-cast)" stroke={EDGE} strokeWidth={0.6} strokeLinejoin="round">
      <path fill="url(#ic-cb-dark)" d="M6.4,6.6 Q6.4,5.2 7.8,5.2 L16.2,5.2 Q17.6,5.2 17.6,6.6 L17.6,20.2 Q17.6,21.6 16.2,21.6 L7.8,21.6 Q6.4,21.6 6.4,20.2 Z" />
      <path fill="#F6F5F2" d="M8.2,8.3 L15.8,8.3 L15.8,19.7 L8.2,19.7 Z" />
      <path fill="url(#ic-cb-steel)" d="M9.6,2.9 L14.4,2.9 Q15.4,2.9 15.4,3.9 L15.4,6.5 Q15.4,7.4 14.5,7.4 L9.5,7.4 Q8.6,7.4 8.6,6.5 L8.6,3.9 Q8.6,2.9 9.6,2.9 Z" />
    </g>
    <path fill="none" stroke="#6E6C67" strokeWidth={0.85} strokeLinecap="round"
      d="M9.7,11.2 L14.3,11.2 M9.7,13.6 L14.3,13.6 M9.7,16 L12.8,16" />
    <path fill="none" stroke={EDGE} strokeWidth={0.5} d="M10.7,4.4 L13.3,4.4" />
  </svg>
)

/* ── Person ─────────────────────────────────────────────────  */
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

/* ── Stethoscope ────────────────────────────────────────────  */
export const Stethoscope = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <SteelDefs id="ic-st" />
    <g filter="url(#ic-st-cast)">
      <path fill="none" stroke="url(#ic-st-dark)" strokeWidth={1.9} strokeLinecap="round"
        d="M5.2,3.8 L5.2,8.4 A4.8,4.8 0 0,0 14.8,8.4 L14.8,3.8" />
      <path fill="none" stroke="url(#ic-st-dark)" strokeWidth={1.9} strokeLinecap="round"
        d="M10,13.2 L10,15.6 A3.6,3.6 0 0,0 13.6,19.2 L14.4,19.2 A3.2,3.2 0 0,0 17.6,16 L17.6,13.6" />
      <path fill="url(#ic-st-steel)" stroke={EDGE} strokeWidth={0.6}
        d="M17.6,10.9 m-2.4,0 a2.4,2.4 0 1,1 4.8,0 a2.4,2.4 0 1,1 -4.8,0" />
      <path fill="url(#ic-st-steel)" stroke={EDGE} strokeWidth={0.5} d="M4,3.2 L6.4,3.2 L6.4,4.4 L4,4.4 Z" />
      <path fill="url(#ic-st-steel)" stroke={EDGE} strokeWidth={0.5} d="M13.6,3.2 L16,3.2 L16,4.4 L13.6,4.4 Z" />
    </g>
    <path fill="#3C3B38" d="M17.6,10.9 m-0.9,0 a0.9,0.9 0 1,1 1.8,0 a0.9,0.9 0 1,1 -1.8,0" />
    <path fill="#FFFFFF" opacity="0.55" d="M16.1,9.5 A2.3,2.3 0 0,1 18.4,8.8 A1.9,1.9 0 0,0 16.7,10.3 Z" />
  </svg>
)

/* ── Lungs ──────────────────────────────────────────────────  */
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

/* ── Scalpel ────────────────────────────────────────────────
   Bard-Parker #3 handle with a #10 blade, lying at an angle across the
   tray lip. Long viewport so the handle keeps its real proportion —
   roughly two-thirds handle to one-third blade. */
export const Scalpel = ({ width = 96, className }: { width?: number; className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 24" width={width} height={width / 4} className={className}>
    <defs>
      <linearGradient id="sxBlade" x1="0" y1="0" x2="0.1" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="0.3" stopColor="#EFEDE9" />
        <stop offset="0.55" stopColor="#B9B7B2" />
        <stop offset="0.74" stopColor="#F4F2EE" />
        <stop offset="1" stopColor="#8E8C87" />
      </linearGradient>
      <linearGradient id="sxHandle" x1="0" y1="0" x2="0.05" y2="1">
        <stop offset="0" stopColor="#F7F5F2" />
        <stop offset="0.3" stopColor="#D6D4D0" />
        <stop offset="0.5" stopColor="#A3A19C" />
        <stop offset="0.66" stopColor="#E9E7E3" />
        <stop offset="1" stopColor="#7E7C77" />
      </linearGradient>
      <filter id="sxShadow" x="-10%" y="-60%" width="120%" height="240%">
        <feDropShadow dx="0" dy="1.6" stdDeviation="1.3" floodColor="#1F1E1C" floodOpacity="0.45" />
      </filter>
    </defs>

    <g filter="url(#sxShadow)">
      {/* handle */}
      <path fill="url(#sxHandle)" stroke="#403F3C" strokeWidth={0.7} strokeLinejoin="round"
        d="M3.2,10.4 Q1.6,10.8 1.6,12 Q1.6,13.2 3.2,13.6 L58,14.9 L58,9.1 Z" />
      {/* collar */}
      <path fill="url(#sxHandle)" stroke="#403F3C" strokeWidth={0.7} strokeLinejoin="round"
        d="M58,8.9 L63,9.5 L63,14.5 L58,15.1 Z" />
      {/* #10 blade */}
      <path fill="url(#sxBlade)" stroke="#403F3C" strokeWidth={0.7} strokeLinejoin="round"
        d="M63,9.7 L91.6,4.6 Q94.2,4.1 92.8,6.3 C88.4,13 78.2,16.4 66.6,16.7 L63,16.7 Z" />
    </g>

    {/* hanging hole */}
    <path fill="#8E8C87" stroke="#403F3C" strokeWidth={0.55}
      d="M5.6,12 m-1.1,0 a1.1,1.1 0 1,1 2.2,0 a1.1,1.1 0 1,1 -2.2,0" />
    {/* centre fuller */}
    <path fill="none" stroke="#FFFFFF" strokeWidth={0.75} opacity="0.7" d="M9,11 L56,12.1" />
    <path fill="none" stroke="#5C5A56" strokeWidth={0.5} opacity="0.5" d="M9,13.2 L56,14" />
    {/* ribbed grip, front third only */}
    <path fill="none" stroke="#4E4C48" strokeWidth={0.55} strokeLinecap="round" opacity="0.8"
      d="M40,10.2 L40,14 M43,10.3 L43,14.1 M46,10.4 L46,14.2 M49,10.4 L49,14.3 M52,10.5 L52,14.4 M55,10.6 L55,14.5" />
    {/* collar knurl */}
    <path fill="none" stroke="#4E4C48" strokeWidth={0.5} opacity="0.8"
      d="M59.4,9.7 L59.4,14.4 M60.6,9.8 L60.6,14.3 M61.8,9.9 L61.8,14.2" />
    {/* blade bevel + specular */}
    <path fill="none" stroke="#7E7C77" strokeWidth={0.6} opacity="0.9"
      d="M66,15 C76,14.4 85,11.2 90.4,6.1" />
    <path fill="#FFFFFF" opacity="0.62"
      d="M66,10.9 L89,5.9 C86.4,8.4 82.2,10.6 77.4,12 L67.2,12.6 Z" />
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
