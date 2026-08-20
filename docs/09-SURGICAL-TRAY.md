# 09 — Surgical Tray navigation

The v1 `TabBar` has been replaced by a web port of the **Surgical Tray Kit** (Android, Java + `layer-list` drawables).

---

## What was ported, and how faithfully

| Element | Source | Fidelity |
| --- | --- | --- |
| Instrument icons | `ic_nav_*.xml` | **Exact.** Android `pathData` and SVG `d` are the same syntax — every path is byte-identical. Nothing redrawn. |
| Scalpel | `ic_scalpel.xml` | **Exact**, 48×24 viewport preserved |
| Green cross | `ic_cross_green.xml` | **Exact**, including the `#66FFFFFF` bevel highlight |
| Colour ramp | `surgical_tray_colors.xml` | **Exact**, all 11 values, as CSS variables |
| Tray body | `bg_surgical_tray.xml` | Rebuilt — `layer-list` items become layered gradients and inset shadows |
| Button | `bg_tray_button.xml` | Rebuilt — polished ring over a dished face |
| Divider | `bg_tray_divider.xml` | Exact gradient: transparent → `#9A9894` → transparent |
| Spring | `SpringAnimation` | **Real physics.** `STIFFNESS_LOW = 200`, `dampingRatio = 0.68`, mass 1, integrated per frame |
| Timings | `SurgicalTrayView.java` | Every duration, delay and stagger preserved |
| Geometry | `view_surgical_tray.xml` | Tray 92, insets 20, bottom 30, button 64, icons 30, labels 9px/0.18em |

### The spring is not an approximation

Android's `SpringForce` integrates a damped harmonic oscillator with mass 1. The same constants reproduce the same motion, so `useSpring` in `SurgicalTray.tsx` runs the real integrator rather than a bezier that looks similar:

```ts
const c = 2 * DAMPING_RATIO * Math.sqrt(STIFFNESS_LOW)
const a = -STIFFNESS_LOW * (x - target) - c * v
```

Substepped at 4 ms with a clamped delta, so a dropped frame cannot destabilise it. Rest thresholds mirror Android's.

Everything else — overshoot on the button return, the scalpel entrance — uses CSS beziers tuned to match `OvershootInterpolator(1.4f)` and `(1.1f)`.

### Choreography, preserved exactly

**Open:** scrim → 0.32 over 280 ms · button shrinks to 0.55 and fades over 200 ms · tray springs from `height + 90` · items stagger in at `130 + i × 55` ms, 300 ms each, 22 px rise · scalpel slides from 130 → 22 px, rotating 26° → −14°, after 300 ms.

**Close:** scrim out 220 ms · scalpel out 180 ms · tray drops 240 ms · button returns after 120 ms with overshoot · cross rotates 180°.

**Item tap:** navigate immediately, then a 220 ms beat so the engraved pressed state reads, then stow. Matches `postDelayed(..., 220)`.

`handleBackPressed()` maps to **Escape** and scrim tap.

---

## Editing the tabs

One place — `src/components/shell.tsx`:

```tsx
export const PATIENT_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home',    trayIcon: 'clipboard' },
  { key: 'health',  label: 'Health',  path: '/app/health',  icon: 'health',  trayIcon: 'medicine' },
  { key: 'calm',    label: 'Calm',    path: '/app/calm',    icon: 'calm',    trayIcon: 'breath' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile', trayIcon: 'person' },
]

export const MEDICAL_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home',    trayIcon: 'stethoscope' },
  { key: 'train',   label: 'Train',   path: '/app/train',   icon: 'train',   trayIcon: 'scissors' },
  { key: 'scores',  label: 'Scores',  path: '/app/scores',  icon: 'scores',  trayIcon: 'gauge' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile', trayIcon: 'person' },
]
```

- **Change an instrument** — edit `trayIcon`
- **Rename a slot** — edit `label` (rendered uppercase)
- **Reorder** — move the line; the stagger re-derives
- **Add or remove a slot** — the tray flexes to any count, like `addTrayItem()`
- **`icon`** is the v1 line icon, kept so `TabBar` still works as a fallback

Available instruments: `scissors` · `stethoscope` · `medicine` · `clipboard` · `breath` · `gauge` · `person`

### Adding an instrument

The kit shipped four icons; SYNAPTIX needs eight slots, so `breath`, `gauge` and `person` were authored to match — 24 viewport, 1.5 stroke, round joins, `--engrave-dark`. To add more, follow the same pattern in `src/components/tray/icons.tsx` and register in `TRAY_ICONS`.

If you have the icon as an Android vector drawable, paste the `pathData` straight into a `<path d="…">`. The syntax is identical.

---

## Retinting

All colours are variables in `tray.css`, defaulting to the kit's palette:

```css
--silver-highlight --silver-light --silver-mid --silver-dark
--tray-edge --tray-rim-light --tray-inner-shadow
--engrave-dark --engrave-light --surgical-green
```

The metal is deliberately **not** persona-tinted — a physical instrument tray reads as the same object in both experiences. To change that, scope an override:

```css
[data-experience='MEDICAL_TRAINEE'] { --surgical-green: var(--accent); }
```

Geometry is variables too: `--tray-height` `--tray-inset` `--tray-bottom` `--tray-button`.

Tuning the feel — `SurgicalTray.tsx`:

```ts
const STIFFNESS_LOW = 200    // higher = faster
const DAMPING_RATIO = 0.68   // → 0.9 for a tighter snap
const CLOSE_BEAT = 220       // pause before stowing
```

---

## Behaviour retained from v1

- **Persona-aware.** `Shell` still passes `PATIENT_TABS` or `MEDICAL_TABS`; the tray never decides.
- **Prefix active matching.** `/app/health/labs/panel-blood` still marks Health selected.
- **Hidden on immersive routes** — `/app/train/edge` and `/app/calm/check`.
- **Verification pip** — on the Profile slot *and* on the closed button, since the tray is shut most of the time.
- **Safe-area insets** on both button and tray.
- **`prefers-reduced-motion`** collapses all transitions — a v1 accessibility gap, closed here.

Content gets `.viewport--tray` bottom padding so nothing hides behind the floating button.

---

## Two things worth deciding

**1. The tray is bright metal; the app is dark.**

The kit's palette is a silver ramp from `#F7F5F2` to `#6E6C67`. Against SYNAPTIX's near-black it reads as a real instrument tray on a dark surface — striking, and the brushed-grain and rim-light treatment lean into it. But it is a genuine tonal break, and it's the loudest element on screen.

Since a UI revamp is next, the question is whether the app moves toward the tray's material language, or the tray gets a darkened variant. Worth settling before restyling screens, because it determines the whole palette direction.

**2. Navigation is now behind a tap.**

v1 showed four labelled destinations permanently. The tray shows one button until opened. That is a real trade — more screen, more focus, better for the immersive flows, but destinations are no longer glanceable and every navigation costs an extra tap.

For the Patient persona this is worth watching. An anxious user reaching for Calm now has to open a tray first. The blueprint's argument for a visible Calm tab was that it should be obvious where to go when worried. Options: keep the Patient Home "Feeling worried?" card as the primary path to Calm (it exists and still works), or give the Patient persona a resting state that shows labels.

`TabBar` is still exported and functional if you want to A/B them.
