#!/usr/bin/env node
/**
 * Landing-page pixel guard.
 *
 *   node scripts/landing-guard.mjs shoot   <distDir> <outDir> [runs=3] [basePath]
 *   node scripts/landing-guard.mjs compare <dirA> <dirB> [diffDir]
 *
 * "shoot" serves a built `dist/` folder with a tiny static server (SPA fallback),
 * opens `/` at 390x844 and 1440x900 in Playwright's Chromium and saves a
 * viewport and a full-page screenshot for each size.
 *
 * Determinism rules (identical for every run):
 *  - Every request to a host other than localhost and Google Fonts is aborted,
 *    so the production API is never contacted. `/api/public/*` is answered with
 *    fixed mock data.
 *  - The hero background video is blocked, so the gradient fallback is shown
 *    instead of a moving frame.
 *  - Service workers are blocked (the guard compares the page, not PWA prompts).
 *  - The page is scrolled top to bottom so scroll reveals and counters settle,
 *    then CSS animations are disabled for the capture.
 *
 * Even so, Chromium's backdrop-filter raster is not fully deterministic: the
 * unchanged baseline flips between two states that differ in ~50 pixels of one
 * mobile full-page capture. "shoot" therefore captures `runs` independent sets
 * (outDir/run-1..N; run-1 is also copied to outDir as the canonical set).
 *
 * "compare" passes an image only if at least one before/after pair of runs is
 * byte-identical (which implies pixel-identical). Otherwise it reports the
 * closest pair pixel by pixel (decoded in Chromium), writes a diff image when a
 * diffDir is given, and exits non-zero. No tolerance is applied.
 */
import { chromium } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const VIEWPORTS = [
  { name: 'mobile-390x844', width: 390, height: 844, isMobile: true },
  { name: 'desktop-1440x900', width: 1440, height: 900, isMobile: false },
];

// Software raster with fixed colour profile and no LCD text, so backdrop blurs
// and gradients rasterise identically across runs.
const CHROMIUM_ARGS = ['--disable-gpu', '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none'];

const MOCK_STATS = { success: true, data: { jobs: 1234, workers: 5678, employers: 321 } };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
  '.wasm': 'application/wasm',
};

function serve(distDir, basePath) {
  const root = path.resolve(distDir);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel.startsWith(basePath)) rel = rel.slice(basePath.length);
    else rel = rel.replace(/^\//, '');
    let file = path.join(root, rel);
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(root, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function shootOnce(distDir, outDir, basePath) {
  fs.mkdirSync(outDir, { recursive: true });
  const server = await serve(distDir, basePath);
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const blocked = new Set();

  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
        isMobile: vp.isMobile,
        hasTouch: vp.isMobile,
        serviceWorkers: 'block',
        locale: 'en-IN',
        timezoneId: 'Asia/Kolkata',
      });
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        const local = url.origin === origin;
        if (url.pathname.includes('/api/public/stats')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_STATS) });
        }
        if (url.pathname.includes('/api/')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: [] }) });
        }
        if (local && url.pathname.endsWith('.mp4')) {
          return route.abort();
        }
        if (local || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
          return route.continue();
        }
        blocked.add(url.hostname);
        return route.abort();
      });

      const page = await context.newPage();
      await page.goto(`${origin}${basePath}`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);

      // Scroll through the page so IntersectionObserver reveals and counters run.
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y <= total; y += Math.floor(vp.height / 2)) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await page.waitForTimeout(120);
      }
      await page.waitForTimeout(2500);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(600);

      const opts = { animations: 'disabled', caret: 'hide' };
      await page.screenshot({ ...opts, path: path.join(outDir, `${vp.name}-viewport.png`) });
      await page.screenshot({ ...opts, fullPage: true, path: path.join(outDir, `${vp.name}-full.png`) });
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  const listed = fs.readdirSync(outDir).filter((f) => f.endsWith('.png')).sort();
  for (const f of listed) {
    const buf = fs.readFileSync(path.join(outDir, f));
    process.stdout.write(`${f}  sha256=${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}\n`);
  }
  process.stdout.write(`blocked external hosts: ${[...blocked].sort().join(', ') || '(none)'}\n`);
}

async function shoot(distDir, outDir, runs = 3, basePath = '/local-job-portal/') {
  for (let i = 1; i <= runs; i++) {
    process.stdout.write(`-- run ${i}/${runs}\n`);
    await shootOnce(distDir, path.join(outDir, `run-${i}`), basePath);
  }
  for (const f of fs.readdirSync(path.join(outDir, 'run-1')).filter((n) => n.endsWith('.png'))) {
    fs.copyFileSync(path.join(outDir, 'run-1', f), path.join(outDir, f));
  }
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Every capture of `name` under dir: dir/run-N/name, or dir/name when there are no runs. */
function variants(dir, name) {
  const runs = fs
    .readdirSync(dir)
    .filter((d) => d.startsWith('run-') && fs.existsSync(path.join(dir, d, name)))
    .sort()
    .map((d) => path.join(dir, d, name));
  if (runs.length) return runs;
  return fs.existsSync(path.join(dir, name)) ? [path.join(dir, name)] : [];
}

async function compare(dirA, dirB, diffDir) {
  const files = fs.readdirSync(dirA).filter((f) => f.endsWith('.png')).sort();
  if (files.length === 0) throw new Error(`no PNGs in ${dirA}`);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let failed = false;

  for (const f of files) {
    const va = variants(dirA, f);
    const vb = variants(dirB, f);
    if (vb.length === 0) {
      process.stdout.write(`${f}: MISSING in ${dirB}\n`);
      failed = true;
      continue;
    }
    const ha = va.map(sha);
    const hb = vb.map(sha);
    const statesA = new Set(ha).size;
    const statesB = new Set(hb).size;
    const match = ha.findIndex((h) => hb.includes(h));
    if (match >= 0) {
      const bi = hb.indexOf(ha[match]);
      process.stdout.write(
        `${f}: IDENTICAL (byte-identical pair ${path.relative(dirA, va[match]) || f} == ${path.relative(dirB, vb[bi]) || f}; ` +
          `distinct states before=${statesA}/${va.length}, after=${statesB}/${vb.length})\n`
      );
      continue;
    }

    let best = null;
    for (const a of va) {
      for (const b of vb) {
        const r = await pixelDiff(page, a, b);
        if (!best || r.diff < best.diff) best = r;
      }
    }
    const result = best;
    if (result.aSize.join('x') !== result.bSize.join('x')) {
      process.stdout.write(`${f}: SIZE MISMATCH ${result.aSize.join('x')} vs ${result.bSize.join('x')}\n`);
      failed = true;
      continue;
    }
    if (result.diff === 0) {
      process.stdout.write(`${f}: IDENTICAL (pixel-identical, PNG bytes differ; 0 of ${result.total} pixels differ)\n`);
    } else {
      failed = true;
      process.stdout.write(
        `${f}: DIFFERS: closest pair has ${result.diff} of ${result.total} pixels different, max channel delta ${result.maxDelta}, bbox ${JSON.stringify(result.bbox)}\n`
      );
      if (diffDir) {
        fs.mkdirSync(diffDir, { recursive: true });
        fs.writeFileSync(path.join(diffDir, f.replace('.png', '-diff.png')), Buffer.from(result.diffPng, 'base64'));
      }
    }
  }
  await browser.close();
  process.stdout.write(failed ? 'RESULT: FAIL\n' : 'RESULT: PASS (pixel-identical)\n');
  process.exitCode = failed ? 1 : 0;
}

async function pixelDiff(page, a, b) {
  return page.evaluate(
      async ({ a64, b64 }) => {
        const load = (src) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
          });
        const [ia, ib] = await Promise.all([load(`data:image/png;base64,${a64}`), load(`data:image/png;base64,${b64}`)]);
        const out = { aSize: [ia.width, ia.height], bSize: [ib.width, ib.height], diff: 0, maxDelta: 0, total: 0, diffPng: null, bbox: null };
        if (ia.width !== ib.width || ia.height !== ib.height) return out;
        const w = ia.width;
        const h = ia.height;
        const read = (img) => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          return ctx.getImageData(0, 0, w, h).data;
        };
        const da = read(ia);
        const db = read(ib);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        const diffImg = ctx.createImageData(w, h);
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let i = 0; i < da.length; i += 4) {
          const same = da[i] === db[i] && da[i + 1] === db[i + 1] && da[i + 2] === db[i + 2] && da[i + 3] === db[i + 3];
          if (same) {
            const g = (da[i] + da[i + 1] + da[i + 2]) / 3;
            diffImg.data[i] = diffImg.data[i + 1] = diffImg.data[i + 2] = 255 - (255 - g) * 0.2;
          } else {
            out.diff++;
            out.maxDelta = Math.max(out.maxDelta, Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3]));
            diffImg.data[i] = 255;
            diffImg.data[i + 1] = 0;
            diffImg.data[i + 2] = 0;
            const p = i / 4;
            const x = p % w;
            const y = Math.floor(p / w);
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
          diffImg.data[i + 3] = 255;
        }
        out.total = w * h;
        if (out.diff > 0) {
          out.bbox = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
          ctx.putImageData(diffImg, 0, 0);
          out.diffPng = c.toDataURL('image/png').split(',')[1];
        }
        return out;
      },
      { a64: fs.readFileSync(a).toString('base64'), b64: fs.readFileSync(b).toString('base64') }
  );
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'shoot' && args.length >= 2) {
  await shoot(args[0], args[1], args[2] ? Number(args[2]) : 3, args[3]);
} else if (cmd === 'compare' && args.length >= 2) {
  await compare(args[0], args[1], args[2]);
} else {
  process.stderr.write('usage: landing-guard.mjs shoot <distDir> <outDir> [runs] [basePath] | compare <dirA> <dirB> [diffDir]\n');
  process.exitCode = 2;
}
