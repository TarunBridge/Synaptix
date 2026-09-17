# 04 - Design system

All of it lives in `src/styles.css` (505 lines) and `src/components/ui.tsx` (139 lines). No UI library, no CSS framework, no runtime CSS-in-JS.

---

## Token architecture

Base tokens on `:root`, then **re-bound per persona** on a `data-experience` attribute:

```css
:root {
  --ink-0: #05070c;  --ink-1: #0a0e17;  --ink-2: #111725;
  --text: #eef2f8;   --text-dim: #98a3b8;  --text-faint: #64708a;
  --radius: 18px;    --radius-sm: 12px;    --radius-lg: 26px;
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
}

[data-experience='PATIENT'] {
  --accent: #7dd3c0;                 /* calm teal */
  --accent-soft: #7dd3c01c;
  --bg-grad: radial-gradient(120% 80% at 50% -10%, #12352f 0%, #0a0e17 55%);
  --card: #101825;
  --density: 1;
}

[data-experience='MEDICAL_TRAINEE'] {
  --accent: #ffb648;                 /* performance amber */
  --accent-soft: #ffb6481c;
  --bg-grad: radial-gradient(120% 80% at 50% -10%, #2a1d07 0%, #07090e 55%);
  --card: #0e131d;
  --density: 0.86;
}
```

The attribute is set once, on `.phone`, by `PhoneShell`. Every descendant inherits. **Switching persona re-themes the entire app without a single component re-render decision.**

Semantic tokens sit alongside: `--calm`, `--watch`, `--urgent`, `--good`. These carry meaning, not decoration - `--urgent` appears only where something genuinely needs urgency.

### Why two accents

Teal for Patient reads as calm and clinical-adjacent without being alarming. Amber for Medical reads as performance and energy. They are far enough apart that a screenshot is instantly identifiable as one persona or the other - which was the point of the bifurcation.

---

## Typography

System font stack (`Inter` first if present). Tight negative tracking on headings, which is what gives the app its modern feel:

```css
h1 { font-size: 27px; font-weight: 640; letter-spacing: -0.024em; }
.eyebrow { font-size: 10.5px; font-weight: 720; letter-spacing: .13em; text-transform: uppercase; }
.bignum  { font-size: 62px; font-weight: 700; letter-spacing: -0.045em; font-variant-numeric: tabular-nums; }
```

`tabular-nums` on every metric - countdowns and scores do not jitter as digits change.

Weights are deliberately non-standard (640, 620, 720 rather than 600/700). It reads as more considered.

---

## Component inventory

`src/components/ui.tsx` exports:

| Export | Purpose |
| --- | --- |
| `Icon` | 30 hand-drawn SVG icons, 24×24, 1.7 stroke, currentColor |
| `Card` | Variants: default, `--tap`, `--accent`, `--quiet`, `--flat`, `--urgent` |
| `Button` | `primary` / `ghost` / `quiet` / `danger`, sizes `sm` / `wide` |
| `Field` | Label + control + hint |
| `Steps` | Segmented progress |
| `Bar` | Progress bar, tones accent / calm / watch / urgent |
| `Blocks` | Segmented meter (stability display) |
| `Metric` | Label/value row |
| `FillIn` | **Amber "to fill in" note** - visible, on purpose |
| `Sheet` | Bottom sheet with scrim |
| `timeAgo` `fmtDate` `fmtDateTime` `greeting` | Formatting helpers |

`src/components/shell.tsx` exports `PhoneShell`, `StatusBar`, `TabBar`, `NavBar`, `Toast`, and the two tab definition arrays.

### Icons

All 30 are inline SVG, sharing a spread helper:

```tsx
const s = (p) => ({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
                    strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', ...p })
```

They inherit colour via `currentColor` and the active tab bumps stroke weight to 2.1 - a subtle weight shift rather than a filled/outline swap.

---

## The navigation layer

**This is what v2 replaces.** Full swap instructions in [08-MODIFICATION-GUIDE](08-MODIFICATION-GUIDE.md).

### Tab definitions

`src/components/shell.tsx`:

```tsx
export interface TabDef {
  key: string; label: string; path: string; icon: keyof typeof Icon; badge?: boolean
}

export const PATIENT_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home' },
  { key: 'health',  label: 'Health',  path: '/app/health',  icon: 'health' },
  { key: 'calm',    label: 'Calm',    path: '/app/calm',    icon: 'calm' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile' },
]

export const MEDICAL_TABS: TabDef[] = [
  { key: 'home',    label: 'Home',    path: '/app/home',    icon: 'home' },
  { key: 'train',   label: 'Train',   path: '/app/train',   icon: 'train' },
  { key: 'scores',  label: 'Scores',  path: '/app/scores',  icon: 'scores' },
  { key: 'profile', label: 'Profile', path: '/app/profile', icon: 'profile' },
]
```

Data, not markup. Adding or reordering a tab is a one-line edit - no JSX changes.

### The bar itself

```tsx
export function TabBar({ tabs, alertOnProfile }: { tabs: TabDef[]; alertOnProfile?: boolean }) {
  const nav = useNavigate()
  const { pathname } = useLocation()
  return (
    <nav className="tabbar">
      {tabs.map((t) => {
        const I = Icon[t.icon]
        const active = pathname.startsWith(t.path)
        return (
          <button key={t.key} className="tab" data-active={active} onClick={() => nav(t.path)}>
            {alertOnProfile && t.key === 'profile' && <span className="tab__dot" />}
            <I strokeWidth={active ? 2.1 : 1.7} />
            {t.label}
          </button>
        )
      })}
    </nav>
  )
}
```

Roughly 20 lines. It has exactly three responsibilities: render tabs, mark the active one, navigate. It holds no persona logic - the caller decides which array to pass.

```css
.tabbar {
  display: grid; grid-template-columns: repeat(4, 1fr);
  padding: 9px 8px calc(18px + env(safe-area-inset-bottom));
  background: #070a11e8; backdrop-filter: blur(22px);
  border-top: 1px solid var(--line);
}
.tab[data-active='true'] { color: var(--accent); }
.tab__dot { position: absolute; top: 1px; right: calc(50% - 16px); width: 6px; height: 6px;
            border-radius: 50%; background: var(--urgent); }
```

`.tab__dot` is the verification-pending indicator on Profile.

### Where it is mounted

`src/App.tsx`, inside `Shell` - one place:

```tsx
<PhoneShell experience={exp}>
  <div className="viewport" key={pathname}><Outlet /></div>
  {!immersive && <TabBar tabs={tabs} alertOnProfile={alert} />}
</PhoneShell>
```

`immersive` hides it on `/app/train/edge` and `/app/calm/check`.

---

## The phone shell

`.phone` renders a device frame on desktop for review purposes. **It disappears on real devices:**

```css
@media (max-width: 720px), (display-mode: standalone) {
  .phone { width: 100%; height: 100dvh; border-radius: 0; padding: 0; box-shadow: none; }
  .notch { display: none; }
  .statusbar { height: env(safe-area-inset-top, 0px); visibility: hidden; }
  .panel { display: none !important; }
}
```

On an installed PWA or native build the app is full-bleed with safe-area insets. The frame is a reviewing aid, never shipped chrome.

---

## Motion

Every transition uses one easing curve - `cubic-bezier(0.22, 1, 0.36, 1)`, an expressive ease-out.

| Animation | Where |
| --- | --- |
| `rise` | Screen entry, 340 ms, 10 px translate + fade |
| `slideup` | Bottom sheets, 300 ms |
| `breathe` | Calm orb, 11 s loop matching the 4-7-8 rhythm |
| `popfx` | PRECISION HIT, 620 ms scale + rise + fade |
| `ringpulse` | Calibration target |
| `spin` | Processing spinner |

Button presses use `transform: scale(.975)` on `:active` - a physical, immediate response.

The breathing exercise sets its transition duration **from the phase length in JavaScript**, so the orb expansion literally lasts four seconds on the inhale and eight on the exhale. The animation is the instruction.

---

## Accessibility

Implemented: semantic elements, `aria-pressed` on chips, `role="switch"` with `aria-checked`, `aria-label` on icon buttons, `.sr` visually-hidden class, focus-visible borders, 44 px minimum touch targets, `currentColor` throughout.

**Not yet done:** no focus trap in `Sheet`, no `prefers-reduced-motion` handling, no screen-reader pass, contrast not formally audited (`--text-faint` on `--card` is likely below AA). Worth folding into the v2 revamp - see [06-OPEN-ITEMS](06-OPEN-ITEMS.md).
