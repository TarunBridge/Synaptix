// Generate Android adaptive launcher icons from the Synaptix logo.
// Replaces Capacitor's default white-grid/badge icons.
// Foreground = full-bleed gradient + ECG mark (from public/icons/icon.svg artwork).
// Background = solid dark fallback color (hidden by opaque foreground).

import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');

// Full-bleed logo artwork on a 512 canvas (same geometry as public/icons/icon.svg).
const ART = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#12352f"/>
      <stop offset=".55" stop-color="#0a0e17"/>
      <stop offset="1" stop-color="#1a1430"/>
    </linearGradient>
    <linearGradient id="fg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7dd3c0"/>
      <stop offset="1" stop-color="#ffb648"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <g fill="none" stroke="url(#fg)" stroke-width="20" stroke-linecap="round" stroke-linejoin="round">
    <path d="M126 296h44l30-72 44 148 40-104 26 60h76"/>
  </g>
  <circle cx="170" cy="170" r="13" fill="#7dd3c0"/>
  <circle cx="342" cy="170" r="13" fill="#ffb648"/>
  <path d="M170 170h172" stroke="#ffffff" stroke-opacity=".18" stroke-width="8" stroke-linecap="round"/>
</svg>`;

// Foreground canvas sizes per density (108dp base * density factor).
const FOREGROUND = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
// Legacy (pre-API26) square launcher icon sizes.
const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

async function writePng(pathname, buffer) {
  fs.mkdirSync(path.dirname(pathname), { recursive: true });
  await sharp(buffer).png().toFile(pathname);
}

async function main() {
  const svgBuf = Buffer.from(ART);

  // Adaptive foreground per density (full-bleed, opaque).
  for (const [den, px] of Object.entries(FOREGROUND)) {
    const p = path.join(resDir, `mipmap-${den}`, 'ic_launcher_foreground.png');
    const rendered = await sharp(svgBuf).resize(px, px).png().toBuffer();
    await writePng(p, rendered);
    console.log('foreground', den, px, '->', p);
  }

  // Legacy square + round icons per density (crop to rounded square / circle).
  for (const [den, px] of Object.entries(LEGACY)) {
    const base = `mipmap-${den}`;
    const square = await sharp(svgBuf).resize(px, px).png().toBuffer();
    await writePng(path.join(resDir, base, 'ic_launcher.png'), square);
    // round
    const round = await sharp(svgBuf).resize(px, px).png().toBuffer();
    await writePng(path.join(resDir, base, 'ic_launcher_round.png'), round);
    console.log('legacy', den, px, '->', base);
  }

  // Background color fallback -> dark teal (matches gradient start).
  const valsDir = path.join(resDir, 'values');
  fs.mkdirSync(valsDir, { recursive: true });
  fs.writeFileSync(
    path.join(valsDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0A0E17</color>\n</resources>\n`
  );
  console.log('background color ->', path.join(valsDir, 'ic_launcher_background.xml'));

  console.log('\nDone. Rebuild the APK to see it on device.');
}

main().catch((e) => { console.error(e); process.exit(1); });
