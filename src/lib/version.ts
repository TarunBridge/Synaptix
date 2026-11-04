/** Kept in step with package.json by hand - it appears in the Profile footer. */
export const APP_VERSION = '2.13.1'

/**
 * Which build is actually running.
 *
 * Stamped at build time by vite.config.ts, in LOCAL time with its offset, so the
 * number on the phone matches the clock in front of the person who built it. The
 * first version printed UTC, which on a South African evening is two hours
 * earlier than the person's own clock - indistinguishable from "the stamp did not
 * update".
 *
 * Printed on the login screen as well as Profile, because a stale bundle is
 * usually discovered before anybody signs in, and logged at startup so
 * `adb logcat` can answer the same question without touching the UI.
 */
export const BUILD_ID = __BUILD_ID__

/** One line, used everywhere the build is shown. */
export const BUILD_LINE = `v${APP_VERSION} - build ${BUILD_ID}`
