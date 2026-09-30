import type { CSSProperties } from 'react'
import { useEffect, useState } from 'react'
import { Button, Card, Icon, FillIn } from '../components/ui'
import { NavBar } from '../components/shell'
import {
  applyPrefs, FONT_STACKS, loadPrefs, savePrefs, SCALE_STEPS,
  type A11yPrefs, type Contrast, type FontChoice, type ThemeMode,
} from '../lib/theme'
import { audit } from '../lib/store'

/** Shared hook so any screen can read or change the preferences. */
export function useA11y(): [A11yPrefs, (patch: Partial<A11yPrefs>) => void] {
  const [prefs, setPrefs] = useState<A11yPrefs>(loadPrefs)

  useEffect(() => { applyPrefs(prefs); savePrefs(prefs) }, [prefs])

  const update = (patch: Partial<A11yPrefs>) => setPrefs((p) => ({ ...p, ...patch }))
  return [prefs, update]
}

/*
 * Preview metrics for the typeface swatches.
 *
 * Choosing a typeface applies more than a family: Legible also sets letter
 * spacing, word spacing, a weight floor and a taller line height in
 * html[data-font='legible'], because Android may resolve Legible and Standard
 * to the same font file. The swatches were only setting fontFamily, so the
 * Legible sample looked identical to Standard even though selecting it
 * changed the rest of the app. These mirror the CSS so what you see in the
 * swatch is what you get.
 */
const FONT_SAMPLE: Record<FontChoice, CSSProperties> = {
  default: {},
  legible: { letterSpacing: '0.018em', wordSpacing: '0.08em', fontWeight: 500, lineHeight: 1.62 },
  serif: { lineHeight: 1.58 },
}

const MODES: { id: ThemeMode; label: string; note: string; page: string; card: string; text: string }[] = [
  { id: 'light', label: 'Day', note: 'White background', page: '#F4F4F4', card: '#FFFFFF', text: '#0D9488' },
  { id: 'dark', label: 'Night', note: 'Dark grey background', page: '#15191C', card: '#1E2429', text: '#2DD4BF' },
  { id: 'system', label: 'Automatic', note: 'Follow your device', page: 'linear-gradient(115deg,#F4F4F4 50%,#15191C 50%)', card: 'linear-gradient(115deg,#FFFFFF 50%,#1E2429 50%)', text: '#0D9488' },
]

export default function Accessibility() {
  const [prefs, update] = useA11y()

  // Spelled out next to the preview so it is obvious the sample tracks the
  // live settings rather than showing a fixed illustration.
  const summary = [
    FONT_STACKS[prefs.font].label,
    SCALE_STEPS.find((step) => step.value === prefs.scale)?.label ?? 'Default',
    prefs.contrast === 'high' ? 'High contrast' : null,
    prefs.boldText ? 'Bold' : null,
    prefs.largeTouch ? 'Large targets' : null,
    prefs.lineSpacing ? 'Open spacing' : null,
  ].filter(Boolean).join(' - ')

  const set = (patch: Partial<A11yPrefs>, event: string) => {
    update(patch)
    audit('EXPERIENCE_CHANGED', 'SUCCESS', `accessibility: ${event}`)
  }

  return (
    <div className="screen">
      <NavBar title="Accessibility" />
      <div className="stack gap-24">

        <Card className="card--quiet">
          <p className="small dim">
            These settings apply everywhere in Synaptix and are remembered on this device.
          </p>
        </Card>

        {/* ── Appearance ── */}
        <section className="stack gap-12">
          <div>
            <div className="eyebrow">Appearance</div>
            <p className="tiny faint mt-4">Day or night. The colours stay the same — only the background changes.</p>
          </div>
          <div className="a11y-grid">
            {MODES.map((m) => (
              <button
                key={m.id}
                className="a11y-swatch"
                aria-pressed={prefs.mode === m.id}
                style={m.id === 'system' ? { gridColumn: 'span 2' } : undefined}
                onClick={() => set({ mode: m.id }, `mode=${m.id}`)}
              >
                <span className="a11y-swatch__preview" style={{ background: m.page }}>
                  <span style={{ background: m.card, flex: 2 }} />
                  <span style={{ background: m.text, flex: 1 }} />
                  <span style={{ background: '#495057', flex: 1 }} />
                </span>
                <span className="a11y-swatch__label">{m.label}</span>
                <span className="a11y-swatch__note">{m.note}</span>
              </button>
            ))}
          </div>
        </section>

        {/* ── Contrast ── */}
        <section className="stack gap-12">
          <div className="eyebrow">Contrast</div>
          <Card>
            <div className="row between">
              <div className="grow" style={{ paddingRight: 14 }}>
                <div className="strong small">High contrast</div>
                <div className="tiny faint mt-4">
                  Stronger text, heavier borders, no faint greys. Helpful in bright sunlight
                  or with reduced vision.
                </div>
              </div>
              <button
                className="switch"
                role="switch"
                aria-checked={prefs.contrast === 'high'}
                aria-label="High contrast"
                onClick={() => set(
                  { contrast: (prefs.contrast === 'high' ? 'normal' : 'high') as Contrast },
                  `contrast=${prefs.contrast === 'high' ? 'normal' : 'high'}`,
                )}
              />
            </div>
          </Card>
        </section>

        {/* ── Text size ── */}
        <section className="stack gap-12">
          <div>
            <div className="eyebrow">Text size</div>
            <p className="tiny faint mt-4">Scales buttons and spacing too, not just the words.</p>
          </div>
          <div className="a11y-scale">
            {SCALE_STEPS.map((s) => (
              <button
                key={s.value}
                aria-pressed={prefs.scale === s.value}
                onClick={() => set({ scale: s.value }, `scale=${s.value}`)}
              >
                <b style={{ fontSize: `${11 + (s.value - 1) * 20}px` }}>Aa</b>
                <span className="tiny" style={{ fontSize: 10 }}>{s.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* ── Typeface ── */}
        <section className="stack gap-12">
          <div className="eyebrow">Typeface</div>
          <div className="stack gap-10">
            {(Object.keys(FONT_STACKS) as FontChoice[]).map((f) => (
              <button
                key={f}
                className="a11y-swatch"
                aria-pressed={prefs.font === f}
                onClick={() => set({ font: f }, `font=${f}`)}
              >
                <span
                  className="a11y-swatch__label"
                  style={{ fontFamily: FONT_STACKS[f].stack, fontSize: 17, ...FONT_SAMPLE[f] }}
                >
                  {FONT_STACKS[f].label}
                </span>
                <span
                  className="a11y-swatch__note"
                  style={{ fontFamily: FONT_STACKS[f].stack, fontSize: 12.5, marginTop: 4, ...FONT_SAMPLE[f] }}
                >
                  Blood results are looking steady — {FONT_STACKS[f].note.toLowerCase()}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/*
          * Reading and touch.
          *
          * "Underline links" was removed in v2.10.6 - nothing in the app is a
          * hyperlink, so all it did was underline list rows and quiet buttons
          * and make them look like web links.
          * "Reduce motion" went with it: Android carries that switch in its
          * own accessibility settings and the app still honours it through
          * the prefers-reduced-motion query, so an in-app duplicate could
          * only ever contradict the system one.
          */}
        <section className="stack gap-12">
          <div className="eyebrow">Reading and touch</div>
          <Card style={{ padding: '2px 16px' }}>
            {([
              ['boldText', 'Bold text', 'Heavier weight on every label, heading and button'],
              ['largeTouch', 'Larger tap targets', 'Raises buttons and rows to a 52px hit area'],
              ['lineSpacing', 'Extra line spacing', 'More room between lines and paragraphs'],
            ] as const).map(([key, title, note]) => (
              <button
                key={key}
                type="button"
                className="listrow listrow--toggle"
                role="switch"
                aria-checked={prefs[key]}
                onClick={() => set({ [key]: !prefs[key] } as Partial<A11yPrefs>, `${key}=${!prefs[key]}`)}
              >
                <span className="grow stack gap-2" style={{ paddingRight: 12 }}>
                  <span className="small strong">{title}</span>
                  <span className="tiny faint">{note}</span>
                </span>
                <span className="switch" aria-hidden="true" data-on={prefs[key]} />
              </button>
            ))}
          </Card>
        </section>

        {/*
          * Live preview.
          *
          * Not a mock-up: every setting on this screen is applied as a data
          * attribute on <html>, so this block is ordinary app markup
          * inheriting the same rules as the rest of Synaptix, and it restyles
          * the instant a switch is tapped. Each piece is here so that some
          * control has something visible to change - heading and body copy
          * for weight, typeface and spacing, a list row and a full-size
          * button for tap targets, badges for contrast.
          */}
        <section className="stack gap-12">
          <div className="row between">
            <div className="eyebrow">Preview</div>
            <span className="tiny faint">{summary}</span>
          </div>
          <div className="a11y-sample stack gap-12">
            <div className="strong" style={{ fontSize: 17 }}>Blood Work</div>
            <div className="small" style={{ color: 'var(--calm)' }}>Looking steady</div>
            <p className="small dim">
              8 results reviewed. 6 sit within the expected range and 2 are worth
              discussing with your healthcare professional at your next visit.
            </p>
            <div className="row gap-8">
              <span className="badge badge--good">In range</span>
              <span className="badge badge--watch">Monitor</span>
            </div>
            <div className="listrow listrow--static">
              <span className="grow stack gap-2">
                <span className="small strong">Haemoglobin</span>
                <span className="tiny faint">14.2 g/dL</span>
              </span>
              <span className="badge badge--good">Normal</span>
            </div>
            <Button size="sm">View results</Button>
          </div>
        </section>

        <Button
          variant="ghost"
          onClick={() => set(
            { mode: 'light', contrast: 'normal', font: 'default', scale: 1, boldText: false, largeTouch: false, lineSpacing: false },
            'reset',
          )}
        >
          Reset to defaults
        </Button>

        <FillIn>
          <strong>To fill in:</strong> a screen-reader pass with TalkBack and VoiceOver, a
          formal WCAG contrast audit of the final palette, and whether Synaptix should honour
          the OS dynamic-type setting in addition to this in-app control.
        </FillIn>
      </div>
    </div>
  )
}

/** Compact day/night toggle for the Profile header. */
export function QuickThemeToggle() {
  const [prefs, update] = useA11y()
  const next = prefs.mode === 'dark' ? 'light' : 'dark'
  return (
    <button
      className="iconbtn"
      aria-label={`Switch to ${next} mode`}
      onClick={() => update({ mode: next })}
    >
      {prefs.mode === 'dark'
        ? <Icon.spark width={17} height={17} />
        : <Icon.calm width={17} height={17} />}
    </button>
  )
}
