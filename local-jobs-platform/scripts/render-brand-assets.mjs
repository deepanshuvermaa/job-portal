/**
 * Renders the raster brand files that index.html references from public/logo.svg, using the Chromium that
 * Playwright already installed (no extra dependency). Run it when the logo changes: `node scripts/render-brand-assets.mjs`.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const logo = readFileSync(`${publicDir}logo.svg`, 'utf8');
const logoUri = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`;

const FONT = `-apple-system, 'Segoe UI', Roboto, 'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Devanagari Sangam MN', sans-serif`;

const icon = (size) => `<html><body style="margin:0"><img src="${logoUri}" width="${size}" height="${size}" style="display:block"></body></html>`;

// Android crops maskable icons to a circle or squircle: keep the logo inside the central 80% safe zone, on a
// full-bleed square of the logo's own blue so the crop never shows an edge.
const maskable = (size) => {
  const inner = Math.round(size * 0.8);
  return `<html><body style="margin:0;width:${size}px;height:${size}px;background:#3b82f6;display:flex;align-items:center;justify-content:center"><img src="${logoUri}" width="${inner}" height="${inner}"></body></html>`;
};

const card = `<html><body style="margin:0;width:1200px;height:630px;background:#eff6ff;font-family:${FONT};display:flex;align-items:center;gap:56px;padding:0 96px;box-sizing:border-box">
  <img src="${logoUri}" width="260" height="260" style="flex:none">
  <div>
    <div style="font-size:112px;font-weight:700;color:#1e3a8a;line-height:1">LocalJobs</div>
    <div style="margin-top:28px;font-size:40px;font-weight:600;color:#1d4ed8;line-height:1.3">Jobs near you, hired fast</div>
    <div style="margin-top:8px;font-size:40px;font-weight:600;color:#1d4ed8;line-height:1.3">आपके पास की नौकरी, जल्दी काम</div>
  </div></body></html>`;

const jobs = [
  { file: 'favicon-16x16.png', html: icon(16), width: 16, height: 16 },
  { file: 'favicon-32x32.png', html: icon(32), width: 32, height: 32 },
  { file: 'apple-touch-icon.png', html: icon(180), width: 180, height: 180 },
  { file: 'logo.png', html: icon(512), width: 512, height: 512 },
  // Web app manifest (site.webmanifest): transparent corners for "any", full bleed for "maskable".
  { file: 'icon-192.png', html: icon(192), width: 192, height: 192, transparent: true },
  { file: 'icon-512.png', html: icon(512), width: 512, height: 512, transparent: true },
  { file: 'icon-512-maskable.png', html: maskable(512), width: 512, height: 512 },
  { file: 'og-image.jpg', html: card, width: 1200, height: 630, type: 'jpeg' },
  { file: 'twitter-image.jpg', html: card, width: 1200, height: 630, type: 'jpeg' },
];

const browser = await chromium.launch();
try {
  for (const { file, html, width, height, type = 'png', transparent = false } of jobs) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(transparent ? html.replace('<body style="margin:0">', '<body style="margin:0;background:transparent">') : html);
    await page.screenshot({ path: `${publicDir}${file}`, type, omitBackground: transparent, ...(type === 'jpeg' ? { quality: 82 } : {}) });
    await page.close();
    const kb = Math.round(statSync(`${publicDir}${file}`).size / 1024);
    if (kb > 150) throw new Error(`${file} is ${kb} KB, over the 150 KB limit`);
    writeFileSync(1, `${file} ${kb} KB\n`);
  }
} finally {
  await browser.close();
}
