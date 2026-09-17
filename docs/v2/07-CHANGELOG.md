# 07 - Changelog

## v2.0.1 - 22 August 2026

Three device-testing defects. All three were diagnosed by measuring real layout
in a headless browser rather than by reading the CSS - see
`scripts/layout/` and `npm run test:layout`.

---

### The tray could be left invisible by fast tapping

**Symptom.** Open the tray and dismiss it quickly, and the tray and the bowl
button both disappeared. The scalpel stayed, because it is a sibling of the
tray that never reads the mounted flag.

**Cause.** Two deferred transitions with no mutual cancellation. Opening waits
one frame before setting `open`, so the reveal has a zero state to animate
from; closing waits 420 ms before unmounting, so the tray finishes retracting
first. Tapping faster than either delay interleaved them:

- close, then reopen inside 420 ms - the stale unmount timer fired and set
  `mounted = false` while `open` was still true;
- open, then close inside one frame - the queued frame set `open = true` after
  the close had already been handled.

Either way the tray was unmounted while `open` was true, and the button is
hidden whenever `open`, so nothing was left to tap.

**Fix.** Each entry point now cancels the other's pending work, and an effect
enforces the invariant outright: open implies mounted. `scripts/layout/tray.mjs`
taps at eleven different intervals plus forty rapid taps and asserts that the
tray or the button is always visible; it reports 16 failures against the old
code and 0 against the new.

### Whole screens scrolled sideways

**Symptom.** Professional verification, Check your email, and Upload student
card let you pan the entire app sideways. Everything on those screens looked
wider than the handset.

**Cause.** `.stage` used `grid-template-columns: 1fr`. A `1fr` track is
`minmax(auto, 1fr)`, and that automatic minimum is the item's *min-content*
width. One `white-space: nowrap` run - an ellipsised filename in "Submitted
documents", the same one on the upload step, a long email address on the OTP
step - therefore set a floor of 484 px under the phone shell on a 360 px
device. Ellipsis and `min-width: 0` do not help: they govern how the flex row
lays out, not the intrinsic min-content size the grid track reads.

That is why all three reports shared a symptom despite being unrelated screens,
and why the whole shell grew rather than just the offending row.

**Fix.** `minmax(0, 1fr)` on `.stage` and `.a11y-grid`, plus `min-width: 0` and
`max-width: 100%` on `.phone`, `overflow: hidden` on the mobile `.stage`, and
`overflow-wrap: break-word` on `.screen` so unbreakable strings wrap instead of
being clipped.

### Form fields hung 33 px past the screen edge

Independent of the above, and present on every screen with a field.
`.input, .select, .textarea` set `width: 100%` with 15 px padding and a 1.5 px
border but no `box-sizing`, so each field was 33 px wider than its container.
Six fixed 46 px OTP boxes likewise came to 333 px, which does not fit the
280 px of usable width on a 320 dp handset.

Form controls now opt into `border-box` and the OTP boxes share the row. A
global reset was deliberately not used - it would resize the phone bezel,
switches, avatars, timeline nodes and the tray's 9-slice border.

### Welcome screen

`Get started` and `I already have an account` now sit on the bottom edge, in
thumb reach, 14 px apart. `margin-top: auto` does the pushing, so when the
content above is tall enough to scroll - the largest text size, or a short
screen - the pair falls back into normal flow and the screen scrolls instead
of the buttons colliding with the copy.

### Also fixed

- Status pills (`Information required`) overflowed at the largest text size.
- MFA option chips overflowed at the largest text size: the tier badge is a
  single word (`Preferred`) so it cannot shrink. `.chip--block` now wraps, and
  the badge drops to a second line.
- The passkey row on the password step overflowed the same way; it wraps too.
- `.metric` rows could not wrap, so a long email pushed the Account screen out.
- Accessibility swatch labels rendered as `DayWhite background` - both spans
  needed `display: block`. Pre-existing, spotted while verifying the above.

### Build: capacitor-cordova-android-plugins is now committed

`android/settings.gradle` and `app/capacitor.build.gradle` both reference
`capacitor-cordova-android-plugins/` unconditionally, but Capacitor's template
gitignores it, so a fresh clone or a source zip fails at configuration time:

    Could not read script '.../cordova.variables.gradle' as it does not exist.

Same shape as the `app/src/main/assets/public` problem: Capacitor ignores
scaffolding it expects to regenerate, and anyone who obtains the project any
other way gets a broken build. It is five static files and about 2 KB - this
project carries no Cordova plugins - so it is committed, and
`npm run vendor:capacitor` recreates it if it ever goes missing.

`vendor-capacitor.mjs` also had a destructive ordering bug: it deleted
`android/capacitor-modules/` *before* checking that node_modules had the
sources to refill it. Running it without `npm install` first therefore
destroyed the only working copy and left the Android project unbuildable -
the exact failure the script exists to prevent. It now verifies every source
up front and exits without touching anything if any are missing.

### Build: syncWebAssets now reports why it failed

The task ran `npm run sync:web` without capturing its output. Android Studio's
Build panel collapses task output, so a failure showed only:

    Execution failed for task ':app:syncWebAssets'
    build.gradle line: 108

- the line number of the `throw`, with the actual npm error nowhere on screen.
It now captures the stream and puts the last 30 lines into the exception.

It also no longer fails when the failure does not matter. If npm dies but
`assets/public` is already newer than every file in `src/`, `index.html`,
`package.json` and `vite.config.ts`, the bundle is current - someone ran
`npm run sync:web` by hand, which is the documented flow - so it warns and
continues. If the bundle really is behind the source it still fails hard,
because shipping a stale UI is the bug this task exists to prevent.

Missing root `node_modules` is now its own message, since running
`npm install` inside `android/` installs the wrong `package.json` and the
resulting npm error does not say so.

### Build: Node on PATH for the Gradle child process

`npm run sync:web` succeeded in PowerShell and failed under Gradle with the
same source on the same machine. The difference is PATH.

`resolveNpm()` locates `npm.cmd` by searching known install directories, so
npm launches even when the Gradle daemon's PATH predates the Node install -
`npm.cmd` resolves `node.exe` relative to itself. The scripts npm then runs do
not: `tsc.cmd`, `vite.cmd` and `cap.cmd` in `node_modules/.bin` each invoke a
bare `node`, resolved from PATH. On a daemon started before Node existed those
fail and npm exits non-zero, while a freshly opened terminal works because it
inherited the current PATH.

Restarting the IDE is unreliable here because the Gradle daemon can outlive
it. The task now prepends Node's directory to PATH for the child process, so
the outcome no longer depends on how Android Studio happened to be launched.

### Build: readable Gradle errors, and a web root that is found not assumed

Every `GradleException` in `app/build.gradle` opened with `\n\n`. Gradle
prints the message after `> `, so the leading blank lines pushed the actual
text below the visible area of Android Studio's Build panel - the pane showed
`Execution failed for task ':app:syncWebAssets'`, a `>`, and nothing else.
Diagnosing anything meant scrolling to find the sentence. Messages now lead
with the sentence.

The web project root was hard-coded as `rootProject.projectDir.parentFile`,
which assumes Android Studio opened `android/` and that `package.json` sits
exactly one level above. It is now found by walking up until `package.json`
appears, which states the real requirement instead of assuming a layout, and
the resolved path is logged on every run. When `node_modules` is missing the
task also logs what it looked for, the Android project dir, the resolved root
and whether `package.json` is there - enough to tell "wrong folder" from
"genuinely not installed" without another round trip.

### Build: prove the bundle landed in THIS android project

`npm run sync:web` succeeding does not mean the bundle arrived where Gradle is
about to look. npm resolves `package.json` by walking up from the working
directory, so if the web project actually sits above the android folder rather
than beside it, npm builds happily and Capacitor copies into a *different*
`android/`. Gradle then zips whatever stale assets the project already had and
nothing reports a problem - the silent-stale-UI failure this task exists to
prevent, wearing a disguise.

The task now records `assets/public/index.html`'s timestamp before the build
and fails if it did not change, naming both paths.

`scripts/where-is-everything.ps1` reports `npm prefix` and `npm root` from each
candidate directory and lists every `package.json`, `node_modules`, `android`,
`dist` and built bundle under the workspace, with timestamps and the CSS hash
that identifies the version.

### Build: fail only when the bundle is actually stale

The task had grown three independent failure conditions - npm not found,
`node_modules` missing, npm exited non-zero - each of which aborted the build
on its own. That is the wrong test. The task exists to guarantee the APK
contains the current UI, so the only thing worth failing over is a bundle that
is genuinely behind the source.

The distinction is not academic: a build was blocked while a correct, current
bundle sat in `assets/public` and Gradle refused to package it, because
`node_modules` had gone missing. Nothing about the APK would have been wrong.

All three paths now route through one question - is `assets/public` newer than
everything in `src/`, `index.html`, `package.json` and `vite.config.ts`? If yes,
warn and continue. If no, fail with the specific reason. Verified across four
states: current bundle with no node_modules, stale bundle with no node_modules,
node_modules restored, and nothing on disk at all.

### Coverage

`npm run test:layout` sweeps 24 in-app routes and all 11 onboarding steps
across 320/360/393/412 dp and all four text sizes, asserting nothing overflows
and nothing can be panned. Currently 0 failures. Puppeteer is not a dependency;
install it with `npm i -D puppeteer` when you want to run the suite.

---

## v2.0.0 - 21 August 2026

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
source - every icon path, colour value, duration and spring constant ported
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

**`1fr` is `minmax(auto, 1fr)`, and `auto` means min-content.** A grid track
declared `1fr` cannot shrink below the min-content width of what is in it. One
`white-space: nowrap` element anywhere inside - an ellipsised filename, an email
address - therefore pins the whole track wider than the screen, and the symptom
appears at the top of the tree rather than at the element responsible. Use
`minmax(0, 1fr)` for any track that must be allowed to shrink. `min-width: 0` on
the flex item does not help: it changes how the row lays out, not the intrinsic
min-content size the track reads.

**Two deferred transitions need mutual cancellation.** An open deferred by a
frame and a close deferred by 420 ms will interleave if the user taps faster
than either delay, and can leave contradictory state - here, unmounted while
open, which hid both the tray and the button that would reopen it. Cancel the
other side's pending work at each entry point, then assert the invariant in an
effect rather than trusting the ordering.

**`width: 100%` without `box-sizing: border-box` adds padding and border on
top.** Worth checking on any control that also declares padding. A global
`* { box-sizing: border-box }` was *not* the right fix in this codebase: the
phone bezel, switches, avatars, timeline nodes and the tray's 9-slice border all
size themselves as content-box on purpose.

**Reasoning about CSS was not enough to find any of the three.** Measuring
`scrollWidth` against `clientWidth` in a real engine, then bisecting by hiding
subtrees until the width dropped, found the culprit in minutes. That harness is
now `npm run test:layout`.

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
1.5px -> 2px, shrinking the content box and rewrapping the label; and the
selection tick was rendered conditionally, so selecting a card inserted 25px of
flex item. Border width is now pinned and the tick always occupies its space.

**Rotation does not move a layout box.** With `transform-origin` near one end, the
far end of the scalpel swung down ~25px, so it sat below the tray regardless of
`bottom`. Pivoting about the centre splits the travel evenly.

**Clip-path clips an element's shadow too.** The tray's cast shadow was cut off
during the reveal and appeared all at once when the clip released - a visible
flash. The shadow moved to its own unclipped layer.

**Three ways to find a disc edge, two of which fail.** Alpha extent includes the
fringe; mean ring luminance cannot separate a bright rolled rim from bright
paper. Ring *coverage* separates them cleanly. Verification must composite on
mid-grey - a pale fringe is invisible against a white preview.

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

1. Backend - the app has no server; everything persists to `localStorage`
2. Clinical governance sign-off on the safety gate
3. A managed identity platform
4. POPIA compliance review
