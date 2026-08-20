/**
 * Engraved instrument icons — ported from the Surgical Tray Kit vector drawables.
 *
 * Android `android:pathData` and SVG `d` are the same syntax, so every path here
 * is byte-identical to the original drawable. Nothing was redrawn or approximated.
 *
 * Colour attributes map as:
 *   android:strokeColor="@color/engrave_dark"  →  stroke="var(--engrave-dark)"
 *   android:fillColor="@color/transparent"     →  fill="none"
 *
 * The three icons marked AUTHORED did not exist in the kit. Synaptix needs eight
 * slots (four per persona) and the kit shipped four, so these were drawn to match:
 * 24dp viewport, 1.5 stroke, round joins, engrave_dark, same visual weight.
 */

export type TrayIconName =
  | 'scissors' | 'stethoscope' | 'medicine' | 'clipboard'
  | 'breath' | 'gauge' | 'person'

interface P { size?: number; className?: string }

const V = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 24 24' }
const stroke = {
  stroke: 'var(--engrave-dark)',
  fill: 'none',
  strokeWidth: 1.5,
  strokeLinejoin: 'round' as const,
}

/** Surgical scissors — kit original. */
export const Scissors = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} d="M6.2,4.2 m-2.4,0 a2.4,2.4 0 1,1 4.8,0 a2.4,2.4 0 1,1 -4.8,0" />
    <path {...stroke} d="M6.2,19.8 m-2.4,0 a2.4,2.4 0 1,1 4.8,0 a2.4,2.4 0 1,1 -4.8,0" />
    <path {...stroke} strokeLinecap="round" d="M8.2,5.9 L20.2,17.6" />
    <path {...stroke} strokeLinecap="round" d="M8.2,18.1 L20.2,6.4" />
    <path fill="var(--engrave-dark)" d="M12,12 m-1.1,0 a1.1,1.1 0 1,1 2.2,0 a1.1,1.1 0 1,1 -2.2,0" />
  </svg>
)

/** Stethoscope — kit original. */
export const Stethoscope = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} strokeLinecap="round" d="M5.2,3.6 L5.2,8.4 A4.8,4.8 0 0,0 14.8,8.4 L14.8,3.6" />
    <path {...stroke} strokeLinecap="round" d="M3.9,3.6 L6.5,3.6" />
    <path {...stroke} strokeLinecap="round" d="M13.5,3.6 L16.1,3.6" />
    <path {...stroke} strokeLinecap="round" d="M10,13.2 L10,15.6 A3.6,3.6 0 0,0 13.6,19.2 L14.4,19.2 A3.2,3.2 0 0,0 17.6,16 L17.6,13.4" />
    <path {...stroke} d="M17.6,10.8 m-2.2,0 a2.2,2.2 0 1,1 4.4,0 a2.2,2.2 0 1,1 -4.4,0" />
    <path fill="var(--engrave-dark)" d="M17.6,10.8 m-0.7,0 a0.7,0.7 0 1,1 1.4,0 a0.7,0.7 0 1,1 -1.4,0" />
  </svg>
)

/** Medicine jar with cross — kit original. */
export const Medicine = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} d="M8.2,3.8 L15.8,3.8 L15.8,7 L8.2,7 Z" />
    <path {...stroke} strokeWidth={0.9} strokeLinecap="round" d="M10,4.6 L10,6.2 M12,4.6 L12,6.2 M14,4.6 L14,6.2" />
    <path {...stroke} d="M6.8,9.2 Q6.8,7 9,7 L15,7 Q17.2,7 17.2,9.2 L17.2,18 Q17.2,20.2 15,20.2 L9,20.2 Q6.8,20.2 6.8,18 Z" />
    <path fill="var(--surgical-green)" d="M11.1,10.6 L12.9,10.6 L12.9,12.5 L14.8,12.5 L14.8,14.3 L12.9,14.3 L12.9,16.2 L11.1,16.2 L11.1,14.3 L9.2,14.3 L9.2,12.5 L11.1,12.5 Z" />
  </svg>
)

/** Patient chart clipboard — kit original. */
export const Clipboard = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} d="M6.4,5.6 Q6.4,4.4 7.6,4.4 L16.4,4.4 Q17.6,4.4 17.6,5.6 L17.6,19.6 Q17.6,20.8 16.4,20.8 L7.6,20.8 Q6.4,20.8 6.4,19.6 Z" />
    <path {...stroke} fill="var(--silver-light)" d="M9.4,3.2 L14.6,3.2 Q15.2,3.2 15.2,3.8 L15.2,5.8 Q15.2,6.4 14.6,6.4 L9.4,6.4 Q8.8,6.4 8.8,5.8 L8.8,3.8 Q8.8,3.2 9.4,3.2 Z" />
    <path {...stroke} strokeWidth={1.1} strokeLinecap="round" d="M8.8,10.2 L15.2,10.2 M8.8,13.2 L15.2,13.2 M8.8,16.2 L12.6,16.2" />
  </svg>
)

/** AUTHORED — Calm. Lungs with a breath trace. */
export const Breath = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} strokeLinecap="round" d="M12,4.2 L12,12.4" />
    <path {...stroke} strokeLinecap="round" d="M9.6,6.6 L12,4.2 L14.4,6.6" />
    <path {...stroke} d="M12,12.4 Q12,9.8 14,9.8 Q16.8,9.8 17.6,14 Q18.2,17.4 17.9,19 Q17.7,20.4 16.3,20.1 L14.4,19.6 Q12.8,19.2 12.6,17.6 Z" />
    <path {...stroke} d="M12,12.4 Q12,9.8 10,9.8 Q7.2,9.8 6.4,14 Q5.8,17.4 6.1,19 Q6.3,20.4 7.7,20.1 L9.6,19.6 Q11.2,19.2 11.4,17.6 Z" />
  </svg>
)

/** AUTHORED — Scores. Engraved pressure gauge. */
export const Gauge = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} d="M12,12.6 m-8,0 a8,8 0 1,1 16,0 a8,8 0 1,1 -16,0" />
    <path {...stroke} strokeWidth={0.9} strokeLinecap="round" d="M6.6,8.4 L7.7,9.4 M12,6.6 L12,8 M17.4,8.4 L16.3,9.4 M5.2,13.4 L6.6,13.4 M18.8,13.4 L17.4,13.4" />
    <path {...stroke} strokeLinecap="round" d="M12,12.6 L15.6,9.6" />
    <path fill="var(--surgical-green)" d="M12,12.6 m-1.5,0 a1.5,1.5 0 1,1 3,0 a1.5,1.5 0 1,1 -3,0" />
    <path {...stroke} strokeWidth={1.1} d="M9.8,20.1 L14.2,20.1" />
  </svg>
)

/** AUTHORED — Profile. Engraved figure. */
export const Person = ({ size = 30, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path {...stroke} d="M12,7.6 m-3.4,0 a3.4,3.4 0 1,1 6.8,0 a3.4,3.4 0 1,1 -6.8,0" />
    <path {...stroke} strokeLinecap="round" d="M5.4,20.4 A6.6,6.6 0 0,1 18.6,20.4" />
    <path {...stroke} strokeWidth={0.9} strokeLinecap="round" d="M9.4,20.4 L9.4,16.6 M14.6,20.4 L14.6,16.6" />
  </svg>
)

/** Scalpel resting on the tray lip — kit original, 48×24 viewport. */
export const Scalpel = ({ width = 48, className }: { width?: number; className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 24" width={width} height={width / 2} className={className}>
    <path fill="var(--silver-highlight)" stroke="var(--engrave-dark)" strokeWidth={1} strokeLinejoin="round"
      d="M26,10.2 C32,9.6 40,7.6 46.2,4.2 C44.8,8.6 39.4,12.6 33,13.6 L26,13.8 Z" />
    <path stroke="var(--engrave-light)" strokeWidth={0.7} strokeLinecap="round" fill="none"
      d="M28,11.6 C33,11.2 39,9.6 43.4,6.8" />
    <path fill="var(--silver-mid)" stroke="var(--engrave-dark)" strokeWidth={1}
      d="M24.2,9.4 L26.6,9.6 L26.6,14.4 L24.2,14.6 Z" />
    <path fill="var(--silver-light)" stroke="var(--engrave-dark)" strokeWidth={1.2} strokeLinejoin="round"
      d="M3.2,9.8 Q1.6,9.8 1.6,12 Q1.6,14.2 3.2,14.2 L24.2,14.6 L24.2,9.4 Z" />
    <path stroke="var(--engrave-dark)" strokeWidth={0.9} strokeLinecap="round" fill="none"
      d="M7,10.4 L7,13.6 M10.4,10.4 L10.4,13.6 M13.8,10.4 L13.8,13.6 M17.2,10.4 L17.2,13.6 M20.6,10.4 L20.6,13.6" />
  </svg>
)

/** Green surgical cross on the tray button — kit original, with bevel highlight. */
export const GreenCross = ({ size = 24, className }: P) => (
  <svg {...V} width={size} height={size} className={className}>
    <path fill="var(--surgical-green)"
      d="M9.2,4.5 L14.8,4.5 Q15.3,4.5 15.3,5 L15.3,8.7 L19,8.7 Q19.5,8.7 19.5,9.2 L19.5,14.8 Q19.5,15.3 19,15.3 L15.3,15.3 L15.3,19 Q15.3,19.5 14.8,19.5 L9.2,19.5 Q8.7,19.5 8.7,19 L8.7,15.3 L5,15.3 Q4.5,15.3 4.5,14.8 L4.5,9.2 Q4.5,8.7 5,8.7 L8.7,8.7 L8.7,5 Q8.7,4.5 9.2,4.5 Z" />
    <path fill="#66FFFFFF"
      d="M9.2,4.5 L14.8,4.5 Q15.3,4.5 15.3,5 L15.3,6 L9.7,6 Q8.7,6 8.7,7 L8.7,8.7 L8.7,5 Q8.7,4.5 9.2,4.5 Z" />
  </svg>
)

/** Registry — this is the map to edit when changing a tab's instrument. */
export const TRAY_ICONS: Record<TrayIconName, (p: P) => React.ReactElement> = {
  scissors: Scissors,
  stethoscope: Stethoscope,
  medicine: Medicine,
  clipboard: Clipboard,
  breath: Breath,
  gauge: Gauge,
  person: Person,
}
