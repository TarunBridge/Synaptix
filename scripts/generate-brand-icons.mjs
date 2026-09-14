// Full brand icon generator — WHITE background + LIGHT BLUE ECG.
// Regenerates: web/PWA icons, favicon, and Android adaptive + legacy launcher icons.
// Usage: node scripts/generate-brand-icons.mjs

import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pubIcons = path.join(root, 'public', 'icons');
const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');

// ---- Palette ----
const BLUE = '#4aa3f5';      // light blue (ECG stroke)
const BLUE_DARK = '#2f83d9'; // slightly deeper for small endpoints
const BG = '#ffffff';        // background
const LINE = '#d7e6f5';      // connector line
const POINT = '#7fc0f7';

// Full-bleed artwork on 512 canvas.
const ART = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${BG}"/>
  <g fill="none" stroke="${LINE}" stroke-width="14" stroke-linecap="round">
    <path d="M170 176h172"/>
  </g>
  <circle cx="170" cy="176" r="20" fill="${POINT}"/>
  <circle cx="342" cy="176" r="20" fill="${POINT}"/>
  <g fill="none" stroke="${BLUE}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round">
    <path d="M110 300h48l32-88 48 176 44-136 28 72h84"/>
  </g>
</svg>`;

// Rounded-square web icon (with rounded corners, transparent outside).
const ROUNDED_ART = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><clipPath id="r"><rect x="0" y="0" width="512" height="512" rx="112"/></clipPath></defs>
  <g clip-path="url(#r)">
    <rect width="512" height="512" fill="${BG}"/>
    <g fill="none" stroke="${LINE}" stroke-width="14" stroke-linecap="round">
      <path d="M170 176h172"/>
    </g>
    <circle cx="170" cy="176" r="20" fill="${POINT}"/>
    <circle cx="342" cy="176" r="20" fill="${POINT}"/>
    <g fill="none" stroke="${BLUE}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round">
      <path d="M110 300h48l32-88 48 176 44-136 28 72h84"/>
    </g>
  </g>
</svg>`;

const FOREGROUND = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

async function toPng(buffer, px) {
  return sharp(buffer).resize(px, px, { fit: 'contain' }).png().toBuffer();
}

async function main() {
  const artBuf = Buffer.from(ART);
  const roundedBuf = Buffer.from(ROUNDED_ART);
  fs.mkdirSync(pubIcons, { recursive: true });

  // --- Web / PWA icons ---
  const web = [
    ['icon-1024.png', 1024, roundedBuf],
    ['icon-512.png', 512, roundedBuf],
    ['icon-192.png', 192, roundedBuf],
    ['icon.svg', null, roundedBuf],
    ['maskable-512.png', 512, artBuf], // no rounding -> maskable
    ['apple-touch-icon.png', 180, artBuf],
    ['favicon.svg', null, roundedBuf],
    ['favicon.png', null, roundedBuf],
  ];
  for (const [name, px, buf] of web) {
    if (name.endsWith('.svg')) {
      fs.writeFileSync(path.join(pubIcons, name), buf.toString());
    } else {
      await sharp(buf).resize(px, px, { fit: 'contain' }).png().toFile(path.join(pubIcons, name));
    }
    console.log('web', name);
  }

  // --- favicon.svg at root ---
  fs.writeFileSync(path.join(root, 'public', 'favicon.svg'), roundedBuf.toString());
  console.log('web public/favicon.svg (root)');

  // --- Android adaptive foreground ---
  for (const [den, px] of Object.entries(FOREGROUND)) {
    const p = path.join(resDir, `mipmap-${den}`, 'ic_launcher_foreground.png');
    const buf = await sharp(roundedBuf).resize(px, px, { fit: 'contain' }).png().toBuffer();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, buf);
    console.log('android foreground', den);
  }

  // --- Android legacy square + round ---
  for (const [den, px] of Object.entries(LEGACY)) {
    const base = path.join(resDir, `mipmap-${den}`);
    fs.mkdirSync(base, { recursive: true });
    fs.writeFileSync(path.join(base, 'ic_launcher.png'), await toPng(artBuf, px));
    fs.writeFileSync(path.join(base, 'ic_launcher_round.png'), await toPng(artBuf, px));
    console.log('android legacy', den);
  }

  // background fallback -> white
  fs.mkdirSync(path.join(resDir, 'values'), { recursive: true });
  fs.writeFileSync(
    path.join(resDir, 'values', 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n`
  );
  console.log('android background -> #FFFFFF');
  console.log('\nDone.');
}

main().catch((e) => { console.error(e); process.exit(1); });
