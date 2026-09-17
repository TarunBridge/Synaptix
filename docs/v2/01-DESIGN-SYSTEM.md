# 01 - Design system

Everything lives in `src/styles.css` (933 lines) and `src/lib/theme.ts`. No UI
library, no CSS framework, no runtime CSS-in-JS.

---

## Palette

Sampled pixel-for-pixel from the brand screens rather than approximated:

| Token | Value | Source |
| --- | --- | --- |
| `--page` | `#F4F4F4` | Screen background |
| `--teal-600` | `#0D9488` | Primary buttons |
| `--teal-700` | `#0F766E` | Wordmark, headings |
| `--card-alt` | `#495057` | The slate role-selector panel |
| `--card` | `#FFFFFF` | Surfaces |

Extended with clinical hues only:

```
--clinical-blue      #0284C7      --clinical-green       #15803D
--clinical-blue-soft #38BDF8      --clinical-green-soft  #22C55E
--clinical-red       #C0392B      <- emergency and destructive only
```

### Red is restricted, not removed

Two places keep it: the Neutralizer's safety-gate escalation, and destructive
actions such as account deletion.

Recolouring an emergency escalation to blue or green would be a safety
regression. When the gate fires, that screen has to read as *different in kind*
from everything else in the app, instantly, to a frightened person. Everywhere
red previously appeared decoratively - the monitor state, warning chips,
secondary alerts - is now clinical blue.

### Persona accents

| | v1 | v2 |
| --- | --- | --- |
| Patient | Teal `#7dd3c0` | Teal `#0D9488` |
| Medical | Amber `#ffb648` | Clinical blue `#0284C7` |

Amber read as gamification. Blue reads as instrumentation and still separates the
two experiences at a glance.

---

## Day and night

The hues do not change. Only the ground does.

| | Day | Night |
| --- | --- | --- |
| Page | `#F4F4F4` | `#15191C` |
| Card | `#FFFFFF` | `#1E2429` |
| Text | `#212529` | `#E9ECEF` |
| Teal | `#0D9488` | `#14B8A6` |
| Blue | `#0284C7` | `#38BDF8` |

Night sits between Instagram's `#121212` and WhatsApp's `#0B141A` - a neutral
dark grey with a faint cool cast, so the teals stay in family rather than
floating on pure black.

The one shift is a single-step lightening of accents on dark. Teal `#0D9488` on
`#15191C` fails contrast for body text; `#14B8A6` passes. Same hue, same
identity, legible on both grounds.

**Automatic** follows the OS and re-applies live when the system scheme changes.

---

## Accessibility

`Profile -> Accessibility -> Display and text`, plus a day/night toggle in the
Profile header.

| Control | Options | Effect |
| --- | --- | --- |
| Appearance | Day · Night · Automatic | Background and surfaces |
| High contrast | On / off | Near-black or pure-white text, 2px borders, faint greys removed |
| Text size | 100 · 115 · 130 · 150 % | Scales **layout and touch targets**, not only glyphs |
| Typeface | Standard · Legible · Serif | See below |
| Bold text | On / off | Heavier weight throughout |
| Underline links | On / off | Makes tappable text unmistakable |
| Reduce motion | On / off | Collapses every transition and animation |

A live preview card at the foot of the screen shows a real result card under the
current settings, so a change can be judged before leaving the screen.

### Text size uses `zoom`, deliberately

```css
.viewport { zoom: var(--font-scale, 1); }
```

Scaling font-size alone grows the words and leaves buttons, padding and tap
targets untouched - which for an elderly user solves the smaller half of the
problem. `zoom` scales the whole layout, so 150% produces genuinely larger
controls. Supported in Chrome, Safari and Firefox 126+, covering both Capacitor
WebViews.

### Typefaces

| Choice | Stack | Why |
| --- | --- | --- |
| Standard | Inter -> system-ui | Compact, the default |
| **Legible** | Verdana -> Tahoma -> DejaVu Sans | Wide letterforms, open apertures. The most legible sans available on every platform without a download. |
| Serif | Georgia -> Iowan Old Style | Clear stems, high x-height |

All three are system fonts. Nothing loads over the network, nothing shifts on
arrival.

### Reduce motion

The in-app toggle can only *add* reduction - if the OS already asks for it,
animation stays off regardless:

```ts
root.dataset.motion = p.reduceMotion || osReduce ? 'reduced' : 'full'
```

This closed a v1 gap: the breathing orb and tray spring previously ignored
`prefers-reduced-motion` entirely.

---

## How theming is applied

Five data attributes on `<html>` plus two custom properties:

```
data-theme     light | dark
data-contrast  normal | high
data-font      default | legible | serif
data-bold      true | false
data-motion    full | reduced
--font-stack   --font-scale
```

Applied in `main.tsx` **before React mounts**, so there is no flash of the wrong
theme.

No component reads any of this. They read design tokens, which rebind
underneath - the same mechanism as persona theming, now layered:

```
theme (light/dark) -> contrast (normal/high) -> persona (patient/medical)
```

Each layer overrides only what it must.

---

## Splash

`src/screens/Splash.tsx`. `#F4F4F4` ground, `Synaptix` at 700 weight with
0.115em tracking in `#0F766E`, tagline near the lower edge at 0.215em.

Tracking adds trailing space after the final letter, which shifts a centred word
visibly left. A matching `text-indent` corrects it - the wordmark is *optically*
centred, not merely mathematically.

Colours here are literal rather than tokenised. A splash paints before the theme
is meaningful, and the brand lock-up should look identical on every launch.

Shows once per app launch (2.0s, 320ms fade), and is skipped entirely when
arriving on a `#/reset` link. `Wordmark` exports the same lock-up for the Welcome
and Login headers.

---

## Component notes worth keeping

**Selected chips are opaque, not tinted.** A translucent selection let the slate
panel show through and dragged the label below readable contrast. Every
descendant flips to on-accent ink with `!important`, because several carry inline
colours, and `opacity` is reset or `.faint` text stays washed out on the fill.

**Selected chips never change border width.** Growing 1.5px -> 2px shrank the
content box by 1px, which rewrapped the label. Only colour changes; the heavier
edge is an inset shadow, which costs no layout.

**The selection tick is always in the DOM.** Rendering it conditionally removed
~25px from the label column the moment a card was tapped. It toggles opacity
instead.

**Selected-chip rules sit at the very end of the stylesheet** with a doubled
`.chip.chip[aria-pressed]` selector. `[aria-pressed]` carries the same
specificity as a class, so `.panel-slate .chip` was tying and winning on source
order.

---

## Still open

- Screen-reader pass with TalkBack and VoiceOver
- Formal WCAG audit across all four theme/contrast combinations
- Whether to honour the OS dynamic-type setting alongside the in-app control
- Native splash screens; currently web-only, so there is a white flash before the WebView paints
