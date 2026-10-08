# Changelog

Every tagged release, newest first. Generated from the Git history: the
branch names under each version are the actual branches merged into it, and
the one-line summaries are the subjects of those merges.

Branches are merged with `--no-ff` so each piece of work stays visible as a
unit. See `docs/GIT-WORKFLOW.md`.

## v2.12.2  -  2026-10-08

- Add the handover pack: guide, code tour, deck, learning plan

Branches: `docs/handover-pack`

## v2.12.1  -  2026-10-08

- Give the review desk the app's accent colours

Branches: `fix/admin-accent-tokens`

## v2.12.0  -  2026-10-07

- Make the leaderboard real

Branches: `feature/real-leaderboards`

## v2.11.7  -  2026-10-07

- Remove the diagnostics card and every FillIn note

Branches: `chore/remove-scaffolding`

## v2.11.6  -  2026-10-07

- Patch the Capacitor proxy-origin advisory and source-map-js

Branches: `chore/security-capacitor-769`

## v2.11.5  -  2026-10-07

- Read the notifications plugin off the bridge, not an import

Branches: `fix/notifications-bridge-load`

## v2.11.4  -  2026-10-05

- Report why a notification did not arrive

Branches: `fix/notification-diagnostics`

## v2.11.3  -  2026-10-05

- Fix the password floor, calibration and stuck controls

Branches: `fix/password-calibration-actions`

## v2.11.2  -  2026-10-03

- Stop the Reminders controls freezing after a failed call

Branches: `fix/reminders-stuck-busy`

## v2.11.1  -  2026-10-02

- Give the launch screen a mark that is not bound to a circle

Branches: `chore/splash-mark`

## v2.11.0  -  2026-10-01

- Add a daily reminder that knows what you have been doing

Branches: `feature/daily-reminders`

## v2.10.16  -  2026-09-30

- Show the applications the desk was counting

Branches: `fix/review-desk-queue-and-scroll`

## v2.10.15  -  2026-09-30

- Stop the session restore signing people in mid-typing

Branches: `fix/session-restore-bypasses-mfa`

## v2.10.14  -  2026-09-30

- Name the APK after the app and its version

Branches: `chore/apk-naming-and-version`

## v2.10.13  -  2026-09-30

- Document the tester rollout

Branches: `docs/tester-setup`

## v2.10.12  -  2026-09-30

- Recover the password with an emailed code

Branches: `feature/password-recovery-by-code`

## v2.10.11  -  2026-09-30

- Scan android res for orphans and add -PruneOrphans

Branches: `chore/orphan-scan-resources`

## v2.10.10  -  2026-09-30

- Make the step-up gate verify something

Branches: `feature/real-step-up`

## v2.10.9  -  2026-09-30

- Anchor sheets to the bottom of the screen again

Branches: `fix/sheet-position-and-drag`

## v2.10.8  -  2026-09-30

- Rebuild the launcher and splash from the new mark

Branches: `chore/brand-artwork-v2`

## v2.10.7  -  2026-09-30

- Brand the launcher and fix the switch rows

Branches: `feature/brand-icon-and-touch-fixes`

## v2.10.6  -  2026-09-30

- Make the accessibility settings do what they claim

Branches: `feature/accessibility-rework`

## v2.10.5  -  2026-09-30

- Stop high contrast drawing boxes on the nav bar

Branches: `fix/high-contrast-tray-outline`

## v2.10.4  -  2026-09-30

- Remove the desktop-only and PWA delivery code
- Refuse to update from a subfolder of the repo
- Bump brace-expansion past the quadratic-expansion advisory

Branches: `chore/mobile-only-cleanup`

## v2.10.3  -  2026-09-29

- Make exercise cards read as the primary action

Branches: `fix/exercise-card-emphasis`

## v2.10.2  -  2026-09-29

- fix the nav box and the half-drawn card border

## v2.10.1  -  2026-09-28

- sharpen control, surface the exercises, stop the nav flashing

## v2.10.0  -  2026-09-28

- steepen the difficulty curve, and stop a resting phone from scoring

## v2.9.6  -  2026-09-28

- show hold progress, and make Tremor Hold winnable

## v2.9.5  -  2026-09-28

- make the training stage playable: one cursor, palm-sized tilt

## v2.9.4  -  2026-09-28

- stop the Gradle build deleting the modules it is building

## v2.9.3  -  2026-09-28

- fix the stray brace in build.gradle, and check for it automatically

## v2.9.2  -  2026-09-28

- report files removed upstream but still on disk

## v2.9.1  -  2026-09-28

- remove biometric device unlock

## v2.9.0  -  2026-09-28

- make the three training exercises actually different

## v2.8.4  -  2026-09-24

- pin vendored plugins to the project's AGP version

## v2.8.3  -  2026-09-24

- fix the Android build failing on the vendored biometric plugin

## v2.8.2  -  2026-09-24

- register the biometric plugin with the bridge; drop the redundant MFA switch

## v2.8.1  -  2026-09-24

- make the prototype reset clear MFA, and give sheets real height

## v2.8.0  -  2026-09-18

- add a reveal toggle to every password field

## v2.7.8  -  2026-09-18

- give the admin console the app's palette and status-bar clearance

## v2.7.7  -  2026-09-18

- fix the sign-up dead end, reset leaving factors behind, and device unlock

## v2.7.6  -  2026-09-18

- fix device unlock never initialising, and the grey band under the sheet

## v2.7.5  -  2026-09-17

- fix the Activate button never enabling, and content bleeding above the sheet handle

## v2.7.4  -  2026-09-17

- enrol the authenticator during onboarding; fix the half-open sheet

## v2.7.3  -  2026-09-17

- remove puppeteer from the dependency list

## v2.7.2  -  2026-09-17

- drop the iOS project; clarify that this is not a web app

## v2.7.1  -  2026-09-17

- enforce the second factor at sign-in

## v2.7.0  -  2026-09-17

- real credential storage, and honest MFA options

## v2.6.0  -  2026-09-17

- separate the admin console, and automate review triage

## v2.5.1  -  2026-09-17

- fix: sign-out race, stacked ranks, sheet overflow; reviewer entry point
- fix: 'Cannot resolve symbol BuildConfig' on a fresh clone
- rewrite the documentation in a consistent first-person voice
- add a review desk, and stop applicants approving themselves

## v2.4.0  -  2026-09-16

- make both Home tabs earn their place
- chore: clear both high-severity advisories

## v2.3.2  -  2026-09-16

- fix: update script was unparseable on Windows PowerShell 5.1
- bump to 2.3.2
- fix: 0004 raised 42501 on its own backfill

## v2.3.1  -  2026-09-16

- fix: RLS failure stranded trainees outside the app, then lied about why

## v2.3.0  -  2026-09-16

- add a safe zip-update path that cannot destroy .git
- bring the README up to 2.3.0
- add the GitHub push procedure
- document the technology stack
- document the branching model and push procedure
- release 2.3.0
- ...and 9 more

## v2.0.1  -  2026-08-22

- fail only when the bundle is actually stale
- verify the bundle landed in this android project, not merely that npm exited 0
- make the Gradle failures readable and stop assuming the web root
- put Node on PATH for the syncWebAssets child process
- surface the npm error from syncWebAssets; do not fail when the bundle is current
- commit the cordova plugins stub; stop vendor script destroying its own output
- ...and 5 more

## v2.0.0  -  2026-08-21

- Synaptix v2.0.0
- swap in the replacement bowl
- swap in the replacement tray; darken unselected labels
- trim the bowl's pale fringe using ring coverage
- fade the tray shadow in; centre the bowl mask on the disc
- show the active slot; clean the bowl's edge
- ...and 29 more

## v1.0.0  -  2026-08-20

- SYNAPTIX v1.0.0

