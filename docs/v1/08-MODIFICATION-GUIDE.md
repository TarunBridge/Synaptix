# 08 - Modification guide

Written specifically for the v2 work: **dropping in a different navigation bar** and **revamping the UI**.

It marks what is load-bearing and what is cosmetic, so you can move fast without breaking the parts that matter.

---

## What is safe to change, and what is not

| Layer | File(s) | Safe to replace? |
| --- | --- | --- |
| Visual styling | `src/styles.css` | **Yes, entirely.** No logic depends on class names except the persona attribute. |
| Presentational components | `src/components/ui.tsx` | **Yes.** Keep the export names or update imports. |
| Navigation bar | `src/components/shell.tsx` | **Yes.** ~20 lines, three responsibilities. See below. |
| Screen composition | `src/screens/*.tsx` | **Yes,** but preserve the flow order - several sequences are safety-critical. |
| Routing | `src/App.tsx` | Careful. The persona guards are load-bearing. |
| Domain logic | `src/lib/*.ts` | **Do not casually change.** Safety gate, RBAC and crypto are the substance. |

**Rule of thumb:** anything in `lib/` encodes a decision from the blueprint or a security requirement. Anything in `components/` or `styles.css` is presentation and yours to redo.

---

## Replacing the navigation bar

### The three contracts your bar must honour

Everything else is yours.

**1. It renders from a tab array, not hard-coded markup.**

```ts
interface TabDef { key: string; label: string; path: string; icon: keyof typeof Icon; badge?: boolean }
```

Keeping this shape means your bar stays persona-aware for free. Extend it freely - add `activeIcon`, `color`, `showTray`, whatever your design needs.

**2. It receives which tabs to show. It does not decide.**

The caller passes `PATIENT_TABS` or `MEDICAL_TABS`. If the bar decides internally, the persona bifurcation leaks into the component and the next change gets harder.

**3. It navigates with `useNavigate()` and marks active with `useLocation()`.**

Active detection is `pathname.startsWith(t.path)` - a prefix match, so `/app/health/labs/panel-blood` still highlights Health. Keep the prefix behaviour or deep screens will show no active tab.

### The swap, step by step

**Step 1 - Replace the component.** In `src/components/shell.tsx`, swap the body of `TabBar`. Keep the signature:

```tsx
export function TabBar({ tabs, alertOnProfile }: { tabs: TabDef[]; alertOnProfile?: boolean }) {
  // your implementation
}
```

Nothing else in the app changes. It is mounted in exactly one place.

**Step 2 - Bring your styles.** Delete the `.tabbar` / `.tab` / `.tab__dot` rules in `styles.css` (they are contiguous, under the `── Tab bar ──` comment) and add yours. Use the tokens so it re-themes per persona:

```css
.your-nav__item[data-active='true'] { color: var(--accent); }
```

Hard-coding `#7dd3c0` instead of `var(--accent)` will make the bar stay teal in the medical experience.

**Step 3 - Keep the safe-area padding.** On a real device the OS home indicator overlaps the bottom:

```css
padding-bottom: calc(18px + env(safe-area-inset-bottom));
```

Omit it and the bar sits under the iPhone home bar. There is also a native-shell rule:

```css
html[data-native='true'] .tabbar { padding-bottom: calc(10px + env(safe-area-inset-bottom)); }
```

Update the selector to match your class.

**Step 4 - Decide about immersive routes.** `src/App.tsx`:

```ts
const IMMERSIVE = ['/app/train/edge', '/app/calm/check']
```

The bar is hidden on both. Keep this. Being able to tab away mid-flow would let a user leave the Neutralizer's safety gate, which is the one place navigation must not be available.

**Step 5 - Wire the badge.** `alertOnProfile` is true when a medical trainee's verification is incomplete. Currently a red dot on Profile. Map it to your bar's equivalent.

### If your bar has a centre action or tray

Common patterns - a raised circular button, an expanding tray, a FAB. Three notes:

- **Five slots with a centre action still works.** Pass a 4-item array and render your centre button separately, or extend `TabDef` with `kind: 'tab' | 'action'` and filter.
- **The tab bar is inside the phone frame, not the page.** `.phone__screen` is `overflow: hidden` with `isolation: isolate`. An overlay or tray must render inside that stacking context. The existing `.scrim` / `.sheet` pattern in `ui.tsx` shows how - `position: absolute; inset: 0; z-index: 100` relative to the screen, not `position: fixed` to the viewport. `position: fixed` will escape the frame on desktop.
- **Tab bar `z-index` is 50; sheets are 100.** Keep a tray below 100 if sheets should still overlay it.

### Testing the swap

```bash
npm run dev
```

Then check: both personas (Profile -> Experience to switch), a deep route like `/app/health/labs/panel-blood` still highlights Health, both immersive routes hide the bar, the verification badge appears for an unverified trainee, and the safe-area padding on a real device or narrow viewport.

---

## Revamping the UI

### Where visual identity actually lives

Roughly 80% of the look comes from ~40 lines of tokens at the top of `styles.css`. Change those first and see how far it gets you before rewriting components.

```css
:root { --radius, --radius-sm, --radius-lg, --ease, greys, text colours }
[data-experience='PATIENT']        { --accent, --accent-soft, --bg-grad, --card, --density }
[data-experience='MEDICAL_TRAINEE'] { same four, different values }
```

### Preserve the persona attribute

`PhoneShell` sets `data-experience` on `.phone`. Whatever you rebuild, keep that attribute somewhere above the app content - the entire theming mechanism hangs off it.

### `--density` is currently declared but unused

It is set to `1` for Patient and `0.86` for Medical, and nothing reads it. Density difference is currently achieved by hand in the medical screens. If you want it systematic, wire it into spacing:

```css
.card { padding: calc(17px * var(--density)); }
```

That would be a genuine improvement over what v1 does.

### Copy that must not be softened in a redesign

These were deliberate, and a visual pass can quietly undo them:

- Interpretive result cards, **never** percentage dashboards on Patient Home. The blueprint is explicit: for an anxious user every number becomes something to re-check.
- Lab numbers stay one level deep, behind **Show the numbers**.
- The Neutralizer entry point is never alarm-styled. No red, no siren iconography, no "HYPOCHONDRIA NEUTRALIZER" heading.
- Processing copy stays calm and deterministic. Never "Analyzing your medical condition".
- No fake precision. No "97.3% chance you're fine".
- The final Neutralizer screen tells the user to **stop checking**. It is the point of the feature.
- Medical Home leads with the current training state and Resume, not a module grid.
- The leaderboard appears **after** the personal result, never alongside it.

### The `FillIn` component

Amber notes marking what the team still owes. They are meant to be visible.

```tsx
<FillIn><strong>To fill in:</strong> clinical sign-off on the red-flag rule set.</FillIn>
```

Keep them through the revamp - restyle, don't remove. When an item is resolved, delete that specific note and tick it off in [06-OPEN-ITEMS](06-OPEN-ITEMS.md). Before any real user sees the app, `grep -r "FillIn" src/screens` should return nothing.

### The Architecture Inspector

`src/components/SidePanel.tsx`, desktop-only, hidden below 1180 px. Remove for production: delete the import and the three `<SidePanel />` usages in `App.tsx`.

---

## Adding a screen

1. Build it in `src/screens/`.
2. Add a route in `App.tsx` inside `<Shell>`, wrapping in `<PatientOnly>` or `<MedicalOnly>` if persona-specific.
3. Link to it from the relevant tab landing.
4. If it reads health data, call `audit('HEALTH_RECORD_VIEW', ...)`.
5. If it exposes a sensitive action, gate it with `useStepUp()`.

## Adding a permission

1. Add to the `Permission` union in `rbac.ts`.
2. Add it to the roles that hold it in `MATRIX`.
3. If it requires verification, add it to `REQUIRES_VERIFICATION`.
4. Optionally add it to `WATCHED` in `SidePanel.tsx` to observe it live.

## Changing the safety rules

`src/lib/safety.ts`. **This file needs clinical sign-off before any real deployment.** `RED_FLAG_QUESTIONS` maps symptoms to qualifiers; `URGENT_LABELS` maps qualifier IDs to the reasons displayed. Add to both. Version the rule set and regression test it - a false negative here is the highest-severity failure mode in the product.

---

## Things that will bite you

**`npm run sync` after every web change.** The native shells serve a *copy* of `dist/`. Pressing Run in Android Studio does not rebuild the web bundle. This is the single most common Capacitor mistake.

**`HashRouter`, not `BrowserRouter`.** URLs carry a `#`. Changing it breaks the native build and static hosting without server rewrites.

**Persona guards redirect silently.** A patient hitting `/app/train` bounces to Home with no message. If you add persona-specific routes, add the guard, or the other persona sees a broken screen.

**`store.set` must be immutable.** Mutating state directly will not notify subscribers and the UI will not update.

**The viewport is keyed on pathname.** `<div className="viewport" key={pathname}>` forces a remount per route, which resets scroll and replays the entry animation. Remove the key and screens will retain the previous scroll position.

**Reset the prototype when state gets weird.** `localStorage` persists across reloads and schema changes. Profile -> *Reset prototype data*, or the inspector's Reset button.

---

## Restoring v1

```bash
git checkout v1.0.0             # inspect
git checkout -b v1-fix v1.0.0   # branch from it
git diff v1.0.0 -- src/         # what changed since
```

Archive: `synaptix-v1.0.0.zip`, alongside the project folder.
