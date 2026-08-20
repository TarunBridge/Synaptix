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

const MODES: { id: ThemeMode; label: string; note: string; page: string; card: string; text: string }[] = [
  { id: 'light', label: 'Day', note: 'White background', page: '#F4F4F4', card: '#FFFFFF', text: '#0D9488' },
  { id: 'dark', label: 'Night', note: 'Dark grey background', page: '#15191C', card: '#1E2429', text: '#2DD4BF' },
  { id: 'system', label: 'Automatic', note: 'Follow your device', page: 'linear-gradient(115deg,#F4F4F4 50%,#15191C 50%)', card: 'linear-gradient(115deg,#FFFFFF 50%,#1E2429 50%)', text: '#0D9488' },
]

export default function Accessibility() {
  const [prefs, update] = useA11y()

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
            These settings apply everywhere in SYNAPTIX and are remembered on this device.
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
                  style={{ fontFamily: FONT_STACKS[f].stack, fontSize: 17 }}
                >
                  {FONT_STACKS[f].label}
                </span>
                <span
                  className="a11y-swatch__note"
                  style={{ fontFamily: FONT_STACKS[f].stack, fontSize: 12.5, marginTop: 4 }}
                >
                  Blood results are looking steady — {FONT_STACKS[f].note.toLowerCase()}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* ── Reading aids ── */}
        <section className="stack gap-12">
          <div className="eyebrow">Reading and motion</div>
          <Card style={{ padding: '2px 16px' }}>
            {([
              ['boldText', 'Bold text', 'Heavier weight throughout'],
              ['underlineLinks', 'Underline links', 'Makes tappable text obvious'],
              ['reduceMotion', 'Reduce motion', 'Removes sliding and springing animations'],
            ] as const).map(([key, title, note]) => (
              <div className="listrow listrow--static" key={key}>
                <span className="grow stack gap-2" style={{ paddingRight: 12 }}>
                  <span className="small strong">{title}</span>
                  <span className="tiny faint">{note}</span>
                </span>
                <button
                  className="switch"
                  role="switch"
                  aria-checked={prefs[key]}
                  aria-label={title}
                  onClick={() => set({ [key]: !prefs[key] } as Partial<A11yPrefs>, `${key}=${!prefs[key]}`)}
                />
              </div>
            ))}
          </Card>
        </section>

        {/* ── Live preview ── */}
        <section className="stack gap-12">
          <div className="eyebrow">Preview</div>
          <div className="a11y-sample stack gap-12">
            <div className="strong" style={{ fontSize: 17 }}>Blood Work</div>
            <div className="small" style={{ color: 'var(--calm)' }}>Looking steady</div>
            <p className="small dim">
              8 results reviewed · 6 within expected range · 2 worth discussing with your
              healthcare professional
            </p>
            <div className="row gap-8">
              <span className="badge badge--good">In range</span>
              <span className="badge badge--watch">Monitor</span>
            </div>
            <Button size="sm">View results</Button>
          </div>
        </section>

        <Button
          variant="ghost"
          onClick={() => set(
            { mode: 'light', contrast: 'normal', font: 'default', scale: 1, boldText: false, reduceMotion: false, underlineLinks: false },
            'reset',
          )}
        >
          Reset to defaults
        </Button>

        <FillIn>
          <strong>To fill in:</strong> a screen-reader pass with TalkBack and VoiceOver, a
          formal WCAG contrast audit of the final palette, and whether SYNAPTIX should honour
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
