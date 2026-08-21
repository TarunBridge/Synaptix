# 08 — Modification guide

What is safe to change, what is load-bearing, and the traps that cost time in v2.

---

## Layers

| Layer | Files | Safe to replace? |
| --- | --- | --- |
| Instrument photographs | `assets-source/` + the pipeline | **Yes** — drop in, re-run, done |
| Tray visuals | `components/tray/tray.css` | **Yes** |
| Tray behaviour | `components/tray/SurgicalTray.tsx` | Careful — the spring and clip are coupled |
| Theme tokens | top of `styles.css`, `lib/theme.ts` | **Yes** |
| Presentational components | `components/ui.tsx` | **Yes** |
| Screen composition | `screens/*.tsx` | **Yes**, but preserve flow order |
| Routing | `App.tsx` | Careful — persona guards are load-bearing |
| Domain logic | `lib/*.ts` | **Do not casually change** |

Anything in `lib/` encodes a blueprint decision or a security requirement.
`safety.ts` in particular needs clinical sign-off before it changes at all.

---

## Common tasks

**Change a tab's instrument** — edit `trayIcon` in `components/shell.tsx`.

**Add an instrument** — see [03-ASSET-PIPELINE](03-ASSET-PIPELINE.md).

**Re-colour the app** — roughly 80% of the identity is ~40 lines of tokens at the
top of `styles.css`. Change those before rewriting components.

**Add a theme** — add an `html[data-theme='x']` block rebinding the same token
names, then extend `ThemeMode` in `lib/theme.ts`.

**Add a screen** — build it, add a route inside `<Shell>`, wrap in
`<PatientOnly>` / `<MedicalOnly>` if persona-specific, link it from the relevant
tab, call `audit()` if it reads health data, gate sensitive actions with
`useStepUp()`.

**Add a permission** — add to the `Permission` union, add to the holding roles in
`MATRIX`, add to `REQUIRES_VERIFICATION` if it needs verification, optionally add
to `WATCHED` in `SidePanel.tsx` to observe it live.

---

## Traps

**`npm run sync` after every web change.** The native shells serve a *copy* of
`dist/`. Pressing Run in Android Studio does not rebuild the web bundle.

**Re-processed images need the pipeline, not a file swap.** Dropping a PNG into
`src/assets/instruments` by hand skips the hash, so the barrel keeps pointing at
the old file. Always `npm run assets:instruments`.

**Verify the client, not the server.** Three separate caching layers hid
completed fixes during v2. If a change "does nothing", confirm the *browser* has
it — hard reload, or check the served bytes match disk.

**`[aria-pressed]` ties with a class on specificity.** Rules targeting selected
state need either higher specificity or last position.

**Never change an element's box on state change.** Border width, padding,
font-weight and conditionally rendered siblings all reflow content. Use
`box-shadow`, `outline` and always-present elements toggled by opacity.

**`clip-path` clips shadows.** Anything that needs a shadow outside the clip
belongs on its own layer.

**Rotation does not move a layout box.** Compute the end positions before
adjusting offsets: each end travels `½·length·sin(θ)` about a centre origin.

**Persona guards redirect silently.** A patient hitting `/app/train` bounces to
Home with no message.

**Two storage keys.** `synaptix.state.v1` and `synaptix.a11y.v1`. Use `#/reset`
rather than clearing one by hand.

---

## Verifying visual work

Three things that repeatedly caught what eyeballing missed:

**Composite offline before shipping.** For pose and placement, render the
arrangement with sharp and look at it, rather than adjusting and asking for a
screenshot.

**Composite on mid-grey.** Pale fringes and soft edges are invisible against a
white preview.

**Compute contrast ratios.** The tray labels measured 3.61:1 — below AA — while
looking acceptable.

---

## Before production

1. Remove the `#/reset` route and `screens/Reset.tsx`
2. Remove `SidePanel` from `App.tsx`
3. `grep -r "FillIn" src/screens` should return nothing
4. Confirm licensing for the instrument photographs
5. Move persistence off `localStorage`
6. Work [06-OPEN-ITEMS](06-OPEN-ITEMS.md)

---

## Restoring

```bash
git checkout v2.0.0
git checkout v1.0.0                 # the dark prototype
git checkout -b fix v2.0.0
git diff v1.0.0 v2.0.0 --stat
```
