import pw from '/root/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.js';
const { chromium } = pw;
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8096;
const BASE = `http://localhost:${PORT}`;
const CHROME = '/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
for (let i = 0; i < 60; i += 1) { try { if ((await fetch(BASE + '/')).ok) break; } catch {} await sleep(200); }
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
await page.goto(`${BASE}/?seed=1&debug=1&nights=1&speed=2`, { waitUntil: 'load' });
await page.waitForFunction('typeof window.__emberfall === "function"');
await sleep(1000);
await page.keyboard.press('Space');
await page.waitForFunction('window.__emberfall().screenName === "PLAY"');
await sleep(800);
const state = () => page.evaluate(() => window.__emberfall());
const find = (k) => page.evaluate((x) => window.__findTile(x), k);

// Walk to the nearest rock with the same approach logic, printing progress.
async function holdKey(key, ms = 500) { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); await sleep(500); }
for (let i = 0; i < 20; i += 1) {
  const f = await find('rock');
  if (!f) { console.log('no rock'); break; }
  const s = await state();
  const d = Math.hypot((f.tx + 0.5) * 48 - s.px, (f.ty + 0.5) * 48 - s.py);
  console.log('round', i, 'screen', s.screenName, 'craft', s.craftOpen, 'player', s.tile, 'rock', f.tx, f.ty, 'dist', Math.round(d), 'time', s.stats.time.toFixed(1), 'target', s.target, 'hint', JSON.stringify(s.hint));
  if (d <= 84) break;
  const key = Math.abs(f.dx) >= Math.abs(f.dy) ? (f.dx > 0 ? 'KeyD' : 'KeyA') : (f.dy > 0 ? 'KeyS' : 'KeyW');
  await holdKey(key, 600);
}
console.log('before mine', await state());
await page.keyboard.down('KeyE');
for (let j = 0; j < 10; j += 1) { await sleep(600); const s = await state(); console.log('E', j, 'tile', s.tile, 'target', s.target, 'hint', JSON.stringify(s.hint), 'stone', s.counts.stone, 'gathering', s.gathering); }
await page.keyboard.up('KeyE');
await sleep(500);
console.log('after mine', await state());
await browser.close();
server.kill('SIGTERM');
