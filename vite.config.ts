import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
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
