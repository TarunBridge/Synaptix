# 07 — Changelog

## v2.0.0 — 21 August 2026

Light medical palette, photographic instrument-tray navigation, accessibility
layer. Frozen after the UI overhaul.

---

### Palette and theming

Colours sampled pixel-for-pixel from the supplied brand screens rather than
approximated: `#F4F4F4` page, `#0D9488` / `#0F766E` teal, `#495057` slate.
Clinical blues and greens replaced the decorative red and amber; red is retained
only for emergency escalation and destructive actions. The medical persona accent
moved from amber to clinical blue.

Day and night themes where only the ground changes, with a single-step accent
lightening on dark purely to hold contrast. Splash screen matched to the
reference, with optical centring for the letter-spaced wordmark.

### Accessibility

Full settings screen: appearance, high contrast, four text sizes, three system
typefaces, bold text, underline links, reduce motion, with a live preview.
Text scaling uses `zoom` so touch targets grow with the type.
`prefers-reduced-motion` is now honoured app-wide, closing a v1 gap.

### Navigation

Replaced the four-tab bar with the Surgical Tray Kit supplied as Android
source — every icon path, colour value, duration and spring constant ported
exactly, then progressively rebuilt around real photographs.

Structure changed to Home · Tests · Calm/Train · Profile. Labs was promoted and
relabelled; Scores and Breathing folded into Train. Legacy `/app/health/*` and
`/app/scores/*` paths redirect.

The tray now morphs out of the bowl via a spring-driven clip-path rather than
sliding in. Active slot shown as a milled recess plus an etched teal marker.

### Assets

A processing pipeline turns supplied product photographs into transparent,
tonally matched PNGs: flood-fill cutout, silverising, principal-axis
auto-orientation, coverage-based disc-edge detection, content-hashed output and
a generated barrel. Documented in [03-ASSET-PIPELINE](03-ASSET-PIPELINE.md).

### Screens

New: Account (photo, details, password change), Accessibility, Splash, Reset.
Rebuilt: the onboarding identity step (photo, name rules, date of birth with an
18-year floor). Fixed: the leaderboard display-name control, which was dead, and
account recovery, which never reset anything.

### Content safety

`lib/moderation.ts` with four policies, evasion-resistant normalisation, a
clinical safe-word list, and title-impersonation blocking. 44 regression
assertions. Deliberately not applied to private clinical free text.

---

## Bugs worth remembering

Recorded because each cost real time and the class recurs.

**Three caching layers each hid a completed fix.** A service worker registering
in preview because the environment is HTTPS; stable `public/` filenames; stable
dev asset URLs, since Vite only fingerprints in production builds. Each time the
server was serving correct bytes and the browser was not fetching them.
*Verifying the server is not verifying the client.* Closed by disabling the
worker in dev, moving assets into `src/`, hashing filenames at the pipeline
level, and sending `Cache-Control: no-store`.

**A CSS specificity tie.** `[aria-pressed='true']` carries the same weight as a
class, so `.panel-slate .chip` and `.chip[aria-pressed]` tied and source order
decided. Feature blocks appended later kept winning. Selected-chip rules now sit
at the end of the sheet with a doubled `.chip.chip` selector.

**Two layout-shift bugs in one component.** A selected chip grew its border
1.5px → 2px, shrinking the content box and rewrapping the label; and the
selection tick was rendered conditionally, so selecting a card inserted 25px of
flex item. Border width is now pinned and the tick always occupies its space.

**Rotation does not move a layout box.** With `transform-origin` near one end, the
far end of the scalpel swung down ~25px, so it sat below the tray regardless of
`bottom`. Pivoting about the centre splits the travel evenly.

**Clip-path clips an element's shadow too.** The tray's cast shadow was cut off
during the reveal and appeared all at once when the clip released — a visible
flash. The shadow moved to its own unclipped layer.

**Three ways to find a disc edge, two of which fail.** Alpha extent includes the
fringe; mean ring luminance cannot separate a bright rolled rim from bright
paper. Ring *coverage* separates them cleanly. Verification must composite on
mid-grey — a pale fringe is invisible against a white preview.

**sharp orders `extract` before `composite`** within one pipeline regardless of
call order.

**Reset lived behind auth.** Forgetting the demo password locked the tester out
with no way back. Escape hatches belong on the unauthenticated side.

---

## What v2 contains

| | |
| --- | --- |
| Source | ~10,400 lines |
| Screens | 35+ routes across two personas |
| Themes | 4 combinations (day/night × normal/high contrast) |
| Instrument photographs | 7, processed and content-hashed |
| Data domains | 5, logically separated |
| Permissions | 13 across 6 roles |
| Audit events | 40+ types |
| Test suites | Content moderation (44 assertions) |
| Platforms | Web · PWA · Android · iOS |
| UI dependencies | **None** |

---

## Next

1. Backend — the app has no server; everything persists to `localStorage`
2. Clinical governance sign-off on the safety gate
3. A managed identity platform
4. POPIA compliance review
