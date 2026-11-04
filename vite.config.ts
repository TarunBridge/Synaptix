import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Stamped into the bundle so the running build is identifiable on-device.
 * Without it there is no way to tell a stale APK from a current one by
 * looking at the phone.
 */
function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  // Local time, with the offset spelled out. UTC was two hours behind the
  // person reading it, which reads as a stamp that did not update.
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const oh = p(Math.floor(Math.abs(off) / 60))
  const om = p(Math.abs(off) % 60)
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
         `${p(d.getHours())}:${p(d.getMinutes())} GMT${sign}${oh}:${om}`
}
const BUILD_ID = stamp(new Date())

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [react()],
  // Relative base so the same build works from a static host subpath,
  // an installed PWA, and the Capacitor WebView.
  base: './',
  server: {
    // Dev serves source assets from stable URLs like
    // /src/assets/instruments/scalpel.png, so a re-processed image is served
    // from the browser cache and edits appear to do nothing. Content hashing
    // only happens in the production build, so dev has to say no-store.
    headers: { 'Cache-Control': 'no-store' },
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    hmr: { clientPort: 443 },
  },
  preview: { host: '0.0.0.0', port: 5173, allowedHosts: true },
})
