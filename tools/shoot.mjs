// Capture the four Emberfall screenshots with headless Chromium (playwright-core). It serves
// game/ with `node serve.ts --port 8099`, opens each ?shot= scene at 1280x720, waits for
// window.__shotReady (the scene has painted), and saves screenshots/1-start.jpg .. 4-night.jpg as
// JPEGs under 256 KiB. The capture goes through CDP Page.captureScreenshot directly so a slow
// webfont probe can never block it. Console errors and 4xx/5xx responses are collected and printed
// so a broken render fails loudly. Run: node tools/shoot.mjs
import pw from '/root/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.js';
const { chromium } = pw;
import { spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const shotsDir = join(root, 'screenshots');
mkdirSync(shotsDir, { recursive: true });

const CHROME = '/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome';
const PORT = 8099;
const BASE = `http://localhost:${PORT}`;
const MAX_BYTES = 262144;

const SCENES = [
  { name: '1-start.jpg', query: '?shot=start&seed=1' },
  { name: '2-gather.jpg', query: '?shot=gather&seed=1' },
  { name: '3-craft.jpg', query: '?shot=craft&seed=1' },
  { name: '4-night.jpg', query: '?shot=night&seed=1' },
];

function waitServer() {
  return new Promise((resolve) => {
    const tick = async () => {
      try {
        const r = await fetch(BASE + '/');
        if (r.ok) return resolve();
      } catch { /* not up yet */ }
      setTimeout(tick, 200);
    };
    tick();
  });
}

/** Capture the current frame as JPEG bytes through CDP (quality lowered until it fits the cap). */
async function captureJpeg(cdp) {
  let quality = 90;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality,
      captureBeyondViewport: false,
      optimizeForSpeed: false,
    });
    const bytes = Buffer.from(data, 'base64');
    if (bytes.length <= MAX_BYTES) return { bytes, quality };
    quality -= 6;
  }
  throw new Error('could not get the frame under 256 KiB');
}

async function main() {
  const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
  await waitServer();

  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const cdp = await page.context().newCDPSession(page);

  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('response', (res) => { if (res.status() >= 400) errors.push(`HTTP ${res.status()} ${res.url()}`); });

  for (const scene of SCENES) {
    await page.goto(BASE + '/' + scene.query, { waitUntil: 'load' });
    await page.waitForFunction('window.__shotReady === true', { timeout: 20000 });
    const { bytes, quality } = await captureJpeg(cdp);
    writeFileSync(join(shotsDir, scene.name), bytes);
    const size = statSync(join(shotsDir, scene.name)).size;
    console.log(`${scene.name}  ${size} bytes  q${quality}`);
  }

  await browser.close();
  server.kill('SIGTERM');

  // Record the scene list the hand-in expects (root shots.json).
  writeFileSync(join(root, 'shots.json'), JSON.stringify(SCENES, null, 2) + '\n');

  if (errors.length) {
    console.error('BROWSER ERRORS:\n' + errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('no console errors');
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
