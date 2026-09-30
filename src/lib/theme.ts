/**
 * Synaptix v2 — theme and accessibility preferences.
 *
 * Palette sampled directly from the reference screens:
 *   #F4F4F4  page background      #0D9488  primary teal (buttons)
 *   #0F766E  deep teal (wordmark) #495057  slate grey (surfaces)
 *
 * Four independent axes, all persisted:
 *   mode      light | dark | system
 *   contrast  normal | high
 *   font      default | legible | serif
 *   scale     1 | 1.15 | 1.3 | 1.5
 *   boldText, largeTouch, lineSpacing
 *
 * Everything is applied as data attributes on <html> plus two custom
 * properties. No component reads these directly — they read design tokens,
 * which rebind underneath. Same mechanism as the persona theming.
 */

export type ThemeMode = 'light' | 'dark' | 'system'
export type Contrast = 'normal' | 'high'
export type FontChoice = 'default' | 'legible' | 'serif'

export interface A11yPrefs {
  mode: ThemeMode
  contrast: Contrast
  font: FontChoice
  scale: number
  boldText: boolean
  /** Raises every control to a 52px minimum hit area. */
  largeTouch: boolean
  /** Opens up line height and paragraph spacing for easier tracking. */
  lineSpacing: boolean
}

export const DEFAULT_PREFS: A11yPrefs = {
  mode: 'light',
  contrast: 'normal',
  font: 'default',
  scale: 1,
  boldText: false,
  largeTouch: false,
  lineSpacing: false,
}

const KEY = 'synaptix.a11y.v1'

/*
 * Font stacks.
 *
 * The first version listed Verdana and Tahoma for Legible and Inter for
 * Standard. Android ships none of those, so both fell through to Roboto and
 * the two options rendered identically on the phone - the setting looked
 * broken because it was.
 *
 * These stacks name families that Android actually installs: Roboto and Noto
 * Sans are on every device, Noto Serif on all modern ones. Legible then adds
 * letter spacing, word spacing, a weight floor and a taller line height in
 * CSS (html[data-font='legible']), so it stays visibly different even where
 * the family resolves to the same file.
 */
export const FONT_STACKS: Record<FontChoice, { label: string; note: string; stack: string }> = {
  default: {
    label: 'Standard',
    note: 'Compact, tightly spaced',
    stack: "Roboto, system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  legible: {
    label: 'Legible',
    note: 'Wider spacing and heavier strokes',
    stack: "'Noto Sans', 'Open Sans', Roboto, system-ui, sans-serif",
  },
  serif: {
    label: 'Serif',
    note: 'Traditional letterforms with clear stems',
    stack: "'Noto Serif', Georgia, 'Times New Roman', serif",
  },
}

export const SCALE_STEPS = [
  { value: 1, label: 'Default' },
  { value: 1.15, label: 'Large' },
  { value: 1.3, label: 'Larger' },
  { value: 1.5, label: 'Largest' },
]

// ── Persistence ──────────────────────────────────────────────
export function loadPrefs(): A11yPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) }
  } catch { /* corrupt — fall through to defaults */ }
  return { ...DEFAULT_PREFS }
}

export function savePrefs(p: A11yPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* quota */ }
}

/** Clears display preferences and re-applies the defaults immediately. */
export function resetPrefs() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  applyPrefs({ ...DEFAULT_PREFS })
}

// ── Application ──────────────────────────────────────────────
export function resolveMode(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'system') return mode
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark' : 'light'
}

export function applyPrefs(p: A11yPrefs) {
  const root = document.documentElement
  const resolved = resolveMode(p.mode)

  root.dataset.theme = resolved
  root.dataset.contrast = p.contrast
  root.dataset.font = p.font
  root.dataset.bold = String(p.boldText)
  root.dataset.touch = String(p.largeTouch)
  root.dataset.spacing = String(p.lineSpacing)

  root.style.setProperty('--font-stack', FONT_STACKS[p.font].stack)
  root.style.setProperty('--font-scale', String(p.scale))

  // The in-app "Reduce motion" switch was removed in v2.10.6 - Android already
  // exposes one in Settings > Accessibility, and duplicating an OS control in
  // the app only lets the two disagree. The OS setting is still honoured.
  const osReduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  root.dataset.motion = osReduce ? 'reduced' : 'full'

  // Native status-bar / browser chrome colour follows the theme.
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#15191C' : '#F4F4F4')

  // Native status bar, when running inside Capacitor.
  void import('./platform').then((m) => m.syncNativeTheme())
}

/** Re-applies when the OS scheme changes and mode is 'system'. */
export function watchSystemScheme(onChange: () => void): () => void {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
  if (!mq) return () => {}
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
