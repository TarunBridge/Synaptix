/**
 * Engraved instrument icons.
 *
 * Drawn as if etched into the tray floor: dark stroke, no flat fills except
 * where a real instrument has a lighter material (paper, glass, steel face).
 * 24×24 viewport, 1.5 stroke, round joins — matching the Surgical Tray Kit.
 *
 * The v2 set is redrawn from the instruments themselves rather than from
 * generic pictograms: a spring-clip clipboard, a graduated test tube with a
 * meniscus, Mayo scissors with elongated bows and a pivot screw, and a
 * head-and-shoulders outline with real shoulder slope.
 */

export type TrayIconName =
  | 'scissors' | 'stethoscope' | 'testtube' | 'medicine' | 'clipboard'
  | 'breath' | 'gauge' | 'person'

interface P { size?: number; className?: string }

const V = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 24 24' }

/** Engraved line: the default treatment for every instrument. */
const line = {
  stroke: 'var(--engrave-dark)',
  fill: 'none',
  strokeWidth: 1.5,
  strokeLinejoin: 'round' as const,
  strokeLinecap: 'round' as const,
}
/** Hairline detail — grind lines, graduations, ruling. */
const hair = { ...line, strokeWidth: 0.85 }
/** Lighter material inside an outline: paper, glass, a steel face. */
const material = { ...line, fill: 'var(--silver-light)' }

/* ── Clipboard ──────────────────────────────────────────────
   Board, inset sheet, sprung metal clip with its jaw slot, ruled lines. */
export const Clipboard = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...line} d="M6.6,7 Q6.6,5.6 8,5.6 L16,5.6 Q17.4,5.6 17.4,7 L17.4,20.1 Q17.4,21.5 16,21.5 L8,21.5 Q6.6,21.5 6.6,20.1 Z" />
    <path {...material} d="M8.5,8.7 L15.5,8.7 L15.5,19.4 L8.5,19.4 Z" />
    <path {...hair} d="M9.9,11.3 L14.1,11.3 M9.9,13.7 L14.1,13.7 M9.9,16.1 L12.7,16.1" />
    {/* sprung clip */}
    <path {...material} d="M9.7,3.3 L14.3,3.3 Q15.3,3.3 15.3,4.3 L15.3,6.6 Q15.3,7.5 14.4,7.5 L9.6,7.5 Q8.7,7.5 8.7,6.6 L8.7,4.3 Q8.7,3.3 9.7,3.3 Z" />
    <path {...hair} d="M10.7,4.7 L13.3,4.7" />
    <path {...hair} d="M9.4,7.5 L14.6,7.5" />
  </svg>
)

/* ── Test tube ──────────────────────────────────────────────
   Flared rim, graduation ticks, sample with a concave meniscus. */
export const TestTube = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    {/* sample, drawn first so the glass outline sits over it */}
    <path
      fill="var(--surgical-green)"
      opacity="0.85"
      d="M9.4,12.4 Q12,11.5 14.6,12.4 L14.6,17 A2.6,2.6 0 0,1 9.4,17 Z"
    />
    {/* glass */}
    <path {...line} d="M9.4,4.4 L9.4,17 A2.6,2.6 0 0,0 14.6,17 L14.6,4.4" />
    {/* flared rim */}
    <path {...line} d="M8.2,4.4 L15.8,4.4" />
    <path {...hair} d="M9.4,6 L14.6,6" />
    {/* meniscus */}
    <path {...hair} d="M9.4,12.4 Q12,11.5 14.6,12.4" />
    {/* graduations */}
    <path {...hair} d="M9.4,8.2 L11,8.2 M9.4,10.2 L10.4,10.2 M9.4,14.4 L10.4,14.4 M9.4,16.2 L11,16.2" />
  </svg>
)

/** Kept for compatibility — the original kit's medicine jar. */
export const Medicine = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...line} d="M8.2,3.8 L15.8,3.8 L15.8,7 L8.2,7 Z" />
    <path {...hair} d="M10,4.6 L10,6.2 M12,4.6 L12,6.2 M14,4.6 L14,6.2" />
    <path {...line} d="M6.8,9.2 Q6.8,7 9,7 L15,7 Q17.2,7 17.2,9.2 L17.2,18 Q17.2,20.2 15,20.2 L9,20.2 Q6.8,20.2 6.8,18 Z" />
    <path fill="var(--surgical-green)" d="M11.1,10.6 L12.9,10.6 L12.9,12.5 L14.8,12.5 L14.8,14.3 L12.9,14.3 L12.9,16.2 L11.1,16.2 L11.1,14.3 L9.2,14.3 L9.2,12.5 L11.1,12.5 Z" />
  </svg>
)

/* ── Scissors ───────────────────────────────────────────────
   Mayo pattern: elongated bows, shanks crossing at a pivot screw,
   tapered blades with a grind line down each. */
export const Scissors = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    {/* blades — closed tapers, not bare lines */}
    <path {...material} d="M11.4,11.3 L7.4,3.5 Q7.2,3 7.7,2.9 Q8.3,2.8 8.6,3.3 L12.5,10.6 Z" />
    <path {...material} d="M12.6,11.3 L16.6,3.5 Q16.8,3 16.3,2.9 Q15.7,2.8 15.4,3.3 L11.5,10.6 Z" />
    <path {...hair} d="M9.1,5.3 L11.9,10.6 M14.9,5.3 L12.1,10.6" />
    {/* shanks */}
    <path {...line} d="M11.5,12.9 L9.6,16.6" />
    <path {...line} d="M12.5,12.9 L14.4,16.6" />
    {/* bows */}
    <path {...line} d="M8.5,18.7 m-2.5,-0.2 a2.5,2.3 0 1,1 5,0.4 a2.5,2.3 0 1,1 -5,-0.4" />
    <path {...line} d="M15.5,18.7 m-2.5,0.2 a2.5,2.3 0 1,0 5,-0.4 a2.5,2.3 0 1,0 -5,0.4" />
    {/* pivot screw */}
    <path {...line} fill="var(--silver-mid)" d="M12,11.9 m-1.35,0 a1.35,1.35 0 1,1 2.7,0 a1.35,1.35 0 1,1 -2.7,0" />
    <path {...hair} d="M11.35,11.9 L12.65,11.9" />
  </svg>
)

/* ── Person ─────────────────────────────────────────────────
   Head, neck, and a real shoulder slope rather than a semicircle. */
export const Person = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...line} d="M12,7.7 m-3.5,0 a3.5,3.9 0 1,1 7,0 a3.5,3.9 0 1,1 -7,0" />
    <path {...line} d="M10.3,11.1 L10.3,13.4 M13.7,11.1 L13.7,13.4" />
    <path {...line} d="M4.9,21.3 C5.2,17 8.2,14.6 12,14.6 C15.8,14.6 18.8,17 19.1,21.3" />
    <path {...hair} d="M10.1,14.9 L12,16.9 L13.9,14.9" />
  </svg>
)

/* ── Stethoscope ────────────────────────────────────────────  */
export const Stethoscope = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...line} d="M5.2,3.6 L5.2,8.4 A4.8,4.8 0 0,0 14.8,8.4 L14.8,3.6" />
    <path {...line} d="M3.9,3.6 L6.5,3.6" />
    <path {...line} d="M13.5,3.6 L16.1,3.6" />
    <path {...line} d="M10,13.2 L10,15.6 A3.6,3.6 0 0,0 13.6,19.2 L14.4,19.2 A3.2,3.2 0 0,0 17.6,16 L17.6,13.4" />
    <path {...line} fill="var(--silver-light)" d="M17.6,10.8 m-2.2,0 a2.2,2.2 0 1,1 4.4,0 a2.2,2.2 0 1,1 -4.4,0" />
    <path fill="var(--engrave-dark)" d="M17.6,10.8 m-0.7,0 a0.7,0.7 0 1,1 1.4,0 a0.7,0.7 0 1,1 -1.4,0" />
  </svg>
)

/* ── Lungs ──────────────────────────────────────────────────  */
export const Breath = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...line} d="M12,4.2 L12,12.4" />
    <path {...line} d="M9.6,6.6 L12,4.2 L14.4,6.6" />
    <path {...line} d="M12,12.4 Q12,9.8 14,9.8 Q16.8,9.8 17.6,14 Q18.2,17.4 17.9,19 Q17.7,20.4 16.3,20.1 L14.4,19.6 Q12.8,19.2 12.6,17.6 Z" />
    <path {...line} d="M12,12.4 Q12,9.8 10,9.8 Q7.2,9.8 6.4,14 Q5.8,17.4 6.1,19 Q6.3,20.4 7.7,20.1 L9.6,19.6 Q11.2,19.2 11.4,17.6 Z" />
  </svg>
)

/* ── Gauge ──────────────────────────────────────────────────  */
export const Gauge = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...line} d="M12,12.6 m-8,0 a8,8 0 1,1 16,0 a8,8 0 1,1 -16,0" />
    <path {...hair} d="M6.6,8.4 L7.7,9.4 M12,6.6 L12,8 M17.4,8.4 L16.3,9.4 M5.2,13.4 L6.6,13.4 M18.8,13.4 L17.4,13.4" />
    <path {...line} d="M12,12.6 L15.6,9.6" />
    <path fill="var(--surgical-green)" d="M12,12.6 m-1.5,0 a1.5,1.5 0 1,1 3,0 a1.5,1.5 0 1,1 -3,0" />
    <path {...line} d="M9.8,20.1 L14.2,20.1" />
  </svg>
)

/* ── Scalpel ────────────────────────────────────────────────
   Bard-Parker #3 handle with a #10 blade. Rendered with gradient fills
   rather than flat silver — a flat shape reads as a sticker, whereas the
   value shift across the bevel is what makes steel look like steel.
   48×24 viewport. */
export const Scalpel = ({ width = 48, className }: { width?: number; className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 24" width={width} height={width / 2} className={className}>
    <defs>
      <linearGradient id="sxBlade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="0.28" stopColor="#F2F0EC" />
        <stop offset="0.52" stopColor="#CBC9C5" />
        <stop offset="0.72" stopColor="#EDEBE7" />
        <stop offset="1" stopColor="#A5A39E" />
      </linearGradient>
      <linearGradient id="sxHandle" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#F6F4F1" />
        <stop offset="0.42" stopColor="#DAD8D4" />
        <stop offset="0.62" stopColor="#B6B4AF" />
        <stop offset="1" stopColor="#8F8D88" />
      </linearGradient>
      <linearGradient id="sxCollar" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#E4E2DE" />
        <stop offset="0.5" stopColor="#A8A6A1" />
        <stop offset="1" stopColor="#7C7A75" />
      </linearGradient>
    </defs>

    {/* handle — flat stock, widening slightly toward the collar */}
    <path
      fill="url(#sxHandle)" stroke="#4A4844" strokeWidth={0.9} strokeLinejoin="round"
      d="M2.6,10.5 Q1.3,10.9 1.3,12 Q1.3,13.1 2.6,13.5 L20.8,14.5 L20.8,9.5 Z"
    />
    {/* hanging hole */}
    <path fill="#9C9A95" stroke="#4A4844" strokeWidth={0.7} d="M4.9,12 m-0.95,0 a0.95,0.95 0 1,1 1.9,0 a0.95,0.95 0 1,1 -1.9,0" />
    {/* centre fuller */}
    <path fill="none" stroke="#FFFFFF" strokeWidth={0.7} opacity="0.65" d="M7.2,11.1 L20,11.5" />
    {/* grip ribs, front section only */}
    <path
      fill="none" stroke="#5A5854" strokeWidth={0.62} strokeLinecap="round" opacity="0.85"
      d="M12.4,10.4 L12.4,13.7 M14.2,10.5 L14.2,13.8 M16,10.5 L16,13.9 M17.8,10.6 L17.8,14 M19.6,10.7 L19.6,14.1"
    />

    {/* collar / blade seat */}
    <path fill="url(#sxCollar)" stroke="#4A4844" strokeWidth={0.9} strokeLinejoin="round"
      d="M20.8,9.3 L24,9.7 L24,15.1 L20.8,14.7 Z" />
    <path fill="none" stroke="#FFFFFF" strokeWidth={0.5} opacity="0.6" d="M21.8,10 L21.8,14.2" />

    {/* #10 blade — straight back, convex belly, fine point */}
    <path
      fill="url(#sxBlade)" stroke="#4A4844" strokeWidth={0.9} strokeLinejoin="round"
      d="M24,9.9 L44.6,5.7 Q46.5,5.3 45.5,6.9 C42.1,12.3 34.4,15.1 26.3,15.3 L24,15.3 Z"
    />
    {/* bevel following the cutting edge */}
    <path fill="none" stroke="#7E7C77" strokeWidth={0.6} opacity="0.85"
      d="M25.6,13.7 C33,13.3 40,10.7 44.2,6.7" />
    {/* specular along the flat */}
    <path fill="#FFFFFF" opacity="0.6"
      d="M25.8,10.9 L43.2,7.3 C41.4,8.9 38.8,10.3 35.8,11.3 L26.6,12.1 Z" />
  </svg>
)

/* ── Cross on the tray button ───────────────────────────────
   Etched into the metal rather than printed on it: a dark shadow along
   the upper-left where the cut catches shade, and a light bevel along
   the lower-right where it catches the room. */
export const GreenCross = ({ size = 24, className }: P) => {
  const d = "M9.2,4.5 L14.8,4.5 Q15.3,4.5 15.3,5 L15.3,8.7 L19,8.7 Q19.5,8.7 19.5,9.2 L19.5,14.8 Q19.5,15.3 19,15.3 L15.3,15.3 L15.3,19 Q15.3,19.5 14.8,19.5 L9.2,19.5 Q8.7,19.5 8.7,19 L8.7,15.3 L5,15.3 Q4.5,15.3 4.5,14.8 L4.5,9.2 Q4.5,8.7 5,8.7 L8.7,8.7 L8.7,5 Q8.7,4.5 9.2,4.5 Z"
  return (
    <svg {...V} width={size} height={size} className={className}>
      <defs>
        <linearGradient id="sxCross" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="var(--surgical-green-dark)" />
          <stop offset="0.55" stopColor="var(--surgical-green)" />
          <stop offset="1" stopColor="var(--surgical-green-dark)" />
        </linearGradient>
      </defs>
      {/* lit lower bevel of the cut */}
      <g transform="translate(0.45, 0.5)"><path d={d} fill="#FFFFFF" opacity="0.55" /></g>
      {/* shaded upper wall of the cut */}
      <g transform="translate(-0.3, -0.35)"><path d={d} fill="#000000" opacity="0.28" /></g>
      <path d={d} fill="url(#sxCross)" />
      {/* faint sheen across the recessed floor */}
      <path d={d} fill="#FFFFFF" opacity="0.14" clipPath="none"
        transform="translate(0,-0.2) scale(1,0.5)" />
    </svg>
  )
}

/** Registry — edit a tab's `trayIcon` in components/shell.tsx to swap instruments. */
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
