# 02 — Navigation

The v1 tab bar is gone. Navigation is now a stainless instrument tray that
morphs out of a steel bowl.

`src/components/tray/SurgicalTray.tsx` · `tray.css` · `icons.tsx`

---

## Structure

| Slot | Patient | Medical Trainee |
| --- | --- | --- |
| 1 | Home | Home |
| 2 | Tests | Tests |
| 3 | Calm | Train |
| 4 | Profile | Profile |

Home, Tests and Profile are constant. Slot 3 bifurcates, which is the same
persona split v1 used — only the container changed.

**Tests** holds lab results, result trends, previous analyses, recommended
monitoring and the explainer articles. Breathing appears here for patients, who
have no Train tab.

**Train** holds Surgeon's Edge plus Scores, Leaderboard and Breathing. Scores was
a top-level tab in v1; folding it in reflects that Train is the action and Scores
is the readout on that action.

### Editing tabs

One place — `src/components/shell.tsx`:

```tsx
export const PATIENT_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home',    trayIcon: 'clipboard' },
  { key: 'tests',   label: 'Tests',   path: '/app/tests',   icon: 'lab',     trayIcon: 'testtube' },
  { key: 'calm',    label: 'Calm',    path: '/app/calm',    icon: 'calm',    trayIcon: 'stethoscope' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile', trayIcon: 'person' },
]
```

- `trayIcon` selects the instrument · `icon` is the v1 line icon, kept so the old `TabBar` still works
- Reorder by moving a line; the entrance stagger re-derives
- Add or remove slots freely — the tray flexes to any count

Instruments available: `clipboard` `testtube` `scissors` `stethoscope` `person`
`medicine` `breath` `gauge`.

---

## The morph

Opening does not slide the tray in. It reveals it out of the bowl.

Both share a bottom edge and a horizontal centre, so a clip that starts as the
bowl's exact footprint and opens outwards reads as the tray unfolding from inside
the dish.

```ts
function revealClip(t: number): string {
  const k = 1 - t
  return `inset(calc((100% - 64px) * ${k}) calc((50% - 32px) * ${k}) 0px
                calc((50% - 32px) * ${k}) round ${32 + (22 - 32) * t}px)`
}
```

| t | revealed | radius |
| --- | --- | --- |
| 0 | 64 × 64 | 32px — a circle on the bottom centre, the bowl |
| 0.5 | 190 × 84 | 27px |
| 1 | 316 × 104 | 22px — the full tray |

**Clipping rather than scaling.** A scale transform would squash the photograph
and the instruments on the way out. A clip reveals them already at final size.

**The clip is dropped entirely once settled.** Even a correct radius approximates
a photographed edge; at rest the tray must show its own silhouette. The end
radius is 22px, not the CSS 42px, because the tray is drawn by a 9-slice
border-image whose corners render at the border width — clipping at 42px cut a
chord across each corner.

### The spring

Ported from Android's `SpringAnimation`, which integrates a damped harmonic
oscillator at mass 1, so the constants transfer directly:

```ts
const STIFFNESS_LOW = 200
const DAMPING_RATIO = 0.68
const c = 2 * DAMPING_RATIO * Math.sqrt(STIFFNESS_LOW)
const a = -STIFFNESS_LOW * (x - target) - c * v
```

Substepped at 4ms with a clamped delta, so a dropped frame cannot destabilise
the integrator. Damping 0.68 overshoots slightly past 1 — that is the pop.

### Choreography

**Open** — bowl flares to 1.22 and dissolves over 190ms; tray reveals on the
spring; instruments stagger in at `130 + i × 55` ms, 300ms each; scalpel arrives
at 260ms.

**Close** — reverse; the tray folds back to the bowl footprint and the bowl
returns with overshoot after 150ms.

**Item tap** — navigate immediately, then a 220ms beat so the pressed state
reads, then stow. `Escape` and a scrim tap also close.

### The shadow is a separate layer

`.tray-root::before` carries the cast shadow, outside the clip, fading and
widening with the reveal.

It used to be a `drop-shadow` filter on the tray itself — but a clip-path clips
an element's shadow along with its content, so the shadow was cut off at the clip
boundary during the animation and then appeared all at once when the clip was
released at settle. That was a visible flash.

---

## The tray surface

A photograph, applied with `border-image` 9-slice:

```css
border-image-source: var(--tray-img);
border-image-slice: 118 fill;
border-image-width: 19px 24px 22px;
```

The four corners are pinned at their real size and only the straight runs
stretch. Scaling the whole photo would turn the corner radii into ellipses and
thin the side rims, because the source is 1000×528 while the bar is far wider
than it is tall.

The image URL arrives as a CSS custom property (`--tray-img`, `--bowl-img`) set
from the hashed import, since a stylesheet cannot follow a content-hashed
filename. See [03-ASSET-PIPELINE](03-ASSET-PIPELINE.md).

---

## The active slot

Two signals, because one is not enough on bright metal.

**A milled recess** — darkened well, hard shadow under the top lip, bright return
along the bottom where light catches the far wall. Machined into the tray rather
than a highlight pasted on.

**An etched teal marker** under the label. The recess alone is a shading
difference, and shading is the first thing to disappear in sunlight or with
reduced contrast sensitivity.

Label contrast against the basin:

| | Colour | Ratio |
| --- | --- | --- |
| Unselected | `#3D3B38` | 7.25:1 |
| Selected | `#1F1E1C` | 10.81:1 |

WCAG AA needs 4.5:1 for small text. An earlier `#6A6864` measured 3.61:1 and was
failing.

High contrast swaps the recess for a hard 2.5px outline.

---

## The scalpel

Lies across the bottom-right corner: handle rising out past the right rim, blade
dipping below the bottom.

```
rotate(-40deg), box 24px above the tray's bottom edge
  blade tip   10px below the bottom rim
  handle end  70px above it, 34px past the right edge
```

Two things worth remembering:

**It is a sibling of the tray, not a child.** The reveal clip would otherwise cut
off the part that overhangs the rim.

**Rotation pivots about the centre.** With the origin near one end, the far end
swings down by `0.78 × length × sin(θ)` — about 25px at 14° — which pushed the
whole instrument below the tray regardless of what `bottom` was set to. Pivoting
about the centre splits that travel evenly.

---

## Retained from v1

- **Persona-aware** — `Shell` passes the tab array; the tray never decides
- **Prefix active matching** — `/app/tests/labs/panel-blood` still marks Tests
- **Hidden on immersive routes** — `/app/train/edge`, `/app/calm/check`
- **Verification pip** — on the Profile slot *and* the closed bowl, since the tray is shut most of the time
- **Safe-area insets** on both bowl and tray
- **`prefers-reduced-motion`** collapses the whole sequence
