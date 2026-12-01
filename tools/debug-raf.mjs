import pw from '/root/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.js';
const { chromium } = pw;
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8093;
const BASE = `http://localhost:${PORT}`;
const CHROME = '/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
for (let i = 0; i < 60; i += 1) { try { if ((await fetch(BASE + '/')).ok) break; } catch {} await sleep(200); }
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { setInterval(() => {}, 200); });
await page.goto(`${BASE}/?seed=1&debug=1&nights=1&speed=2`, { waitUntil: 'load' });
await page.waitForFunction('typeof window.__emberfall === "function"');
await page.evaluate(() => { window.raf = 0; (function f() { window.raf += 1; requestAnimationFrame(f); })(); });
await sleep(1000);
await page.keyboard.press('Space');
await page.waitForFunction('window.__emberfall().screenName === "PLAY"');
for (let i = 0; i < 6; i += 1) {
  await sleep(2000);
  console.log(i, JSON.stringify(await page.evaluate(() => ({ raf: window.raf, time: window.__emberfall().stats.time }))));
}
await browser.close();
server.kill('SIGTERM');
