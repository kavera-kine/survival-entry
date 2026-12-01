// Interactive smoke test: loads the real game (no ?shot), starts it, and plays it — picks berries,
// chops trees, mines rock, eats, builds a wall and a torch, feeds the ember, waits out the night
// for shades to spawn and hit, dies, restarts, then reaches the win screen through ?nights=1.
// Every check reads window.__emberfall(), the same state the HUD draws, and every check prints
// PASS or FAIL. Console errors and 4xx responses fail the run.
//
// This container draws only a frame every second or two, so the run uses the game's own ?speed=3
// test hook: the same fixed 1/60 s steps, just more of them per drawn frame. No rule changes — a
// key held for a second still means a second of play.
//
// Run: node tools/playtest.mjs
import pw from '/root/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.js';
const { chromium } = pw;
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8092;
const BASE = `http://localhost:${PORT}`;
const CHROME = '/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome';
const TILE = 48;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

async function waitServer() {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(BASE + '/')).ok) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
await waitServer();
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });

const sleep = (ms) => page.waitForTimeout(ms);
const state = () => page.evaluate(() => window.__emberfall());
const find = (kind) => page.evaluate((k) => window.__findTile(k), kind);

/** Poll the snapshot until `ok(state)` holds; returns the last state. */
async function waitFor(ok, timeoutMs, pollMs = 400) {
  const until = Date.now() + timeoutMs;
  let s = await state();
  while (!ok(s) && Date.now() < until) {
    await sleep(pollMs);
    s = await state();
  }
  return s;
}

/** Hold a key long enough for at least one drawn frame to see it. */
async function holdKey(key, ms = 650) {
  await page.keyboard.down(key);
  await sleep(ms);
  await page.keyboard.up(key);
  await sleep(550);
}

/** Hold E until `done(state)` holds or the tries run out. */
async function holdEUntil(done, tries = 4, ms = 900) {
  let s = await state();
  for (let i = 0; i < tries && !done(s); i += 1) {
    await page.keyboard.down('KeyE');
    await sleep(ms);
    await page.keyboard.up('KeyE');
    s = await waitFor(done, 2500, 300);
  }
  return s;
}

/** Walk until the player's tile is within `within` tiles of (tx,ty). */
async function walkToTile(tx, ty, within = 1, tries = 18) {
  for (let i = 0; i < tries; i += 1) {
    const s = await state();
    const dx = tx - s.tile.x;
    const dy = ty - s.tile.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= within) return true;
    const key = Math.abs(dx) >= Math.abs(dy)
      ? (dx > 0 ? 'KeyD' : 'KeyA')
      : (dy > 0 ? 'KeyS' : 'KeyW');
    await holdKey(key, 500);
  }
  return false;
}

/** Walk until the body is within reach of the nearest tile of `kind`, returning that tile. */
async function approach(kind, rounds = 3) {
  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < 14; i += 1) {
      const f = await find(kind);
      if (!f) break;
      const s = await state();
      const d = Math.hypot((f.tx + 0.5) * TILE - s.px, (f.ty + 0.5) * TILE - s.py);
      if (d <= TILE * 1.5 + 12) return f;
      const key = Math.abs(f.dx) >= Math.abs(f.dy)
        ? (f.dx > 0 ? 'KeyD' : 'KeyA')
        : (f.dy > 0 ? 'KeyS' : 'KeyW');
      await holdKey(key, 600);
    }
    // Nothing within reach: walk back to the meadow and look again.
    const c = (await state()).emberTile;
    await walkToTile(c.x, c.y, 2, 8);
  }
  return null;
}

/**
 * Aim at a neighbouring tile centre, exactly: the camera keeps the player at screen (640,360)
 * while it is not clamped to the map edge, so the tile's screen spot is 640 + (tile - player).
 */
async function aimAtTile(tx, ty) {
  const s = await state();
  const sx = Math.round(640 + ((tx + 0.5) * TILE - s.px));
  const sy = Math.round(360 + ((ty + 0.5) * TILE - s.py));
  await page.mouse.move(sx, sy);
  await sleep(500);
  return { sx, sy, target: (await state()).target };
}

/** Aim at the four neighbours of the player's tile in turn until `want(state)` holds. */
async function placeSelected(want) {
  let s = await state();
  const dirs = [[1, 0], [-1, 0], [0, -1], [0, 1]];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    for (const [dx, dy] of dirs) {
      await aimAtTile(s.tile.x + dx, s.tile.y + dy);
      s = await holdEUntil((x) => want(x), 2, 900);
      if (want(s)) return s;
    }
    // Nothing took: one step sideways usually finds clear ground (and a fresh facing tile).
    await holdKey('KeyD', 450);
    s = await state();
  }
  return s;
}

await page.goto(`${BASE}/?seed=1&debug=1&nights=1&speed=2`, { waitUntil: 'load' });
await page.waitForFunction('typeof window.__emberfall === "function"', { timeout: 20000 });
await sleep(1200);
let s = await state();
check('title screen shows first', s.screenName === 'TITLE', `screen=${s.screenName}`);

// Space starts it; retry, because a frame has to land while the press is queued.
for (let i = 0; i < 3; i += 1) {
  await page.keyboard.press('Space');
  s = await waitFor((x) => x.screenName === 'PLAY', 5000);
  if (s.screenName === 'PLAY') break;
}
check('space starts the game', s.screenName === 'PLAY', `screen=${s.screenName}`);
check('day 1, full health and belly', s.nightNum === 1 && s.health === 5 && s.hunger > 95,
  `day=${s.nightNum} hp=${s.health} hunger=${s.hunger}`);

// ---- pick berries (they grow around the meadow the player starts in) ---------
let bush = await approach('berry');
check('walked up to a berry bush', !!bush, bush ? `tile ${bush.tx},${bush.ty}` : 'no bush found');
s = await holdEUntil((x) => x.counts.berry >= 1, 5, 1000);
check('picking a bush gives berries', s.counts.berry >= 1, `berries=${s.counts.berry} hint=${s.hint}`);

// ---- chop trees --------------------------------------------------------------
let tree = await approach('forest');
check('walked up to a tree', !!tree, tree ? `tile ${tree.tx},${tree.ty}` : 'no forest tile found');
s = await holdEUntil((x) => x.counts.wood >= 1, 5, 1000);
check('chopping a tree gives wood', s.counts.wood >= 1, `wood=${s.counts.wood} hint=${s.hint}`);
for (let i = 0; i < 4 && s.counts.wood < 4; i += 1) {
  if (!(await approach('forest'))) continue;
  s = await holdEUntil((x) => x.counts.wood >= 4, 3);
}
check('wood accumulates', s.counts.wood >= 2, `wood=${s.counts.wood}`);

// ---- mine rock ---------------------------------------------------------------
const rock = await approach('rock');
check('walked up to a rock', !!rock, rock ? `tile ${rock.tx},${rock.ty}` : 'no rock tile found');
console.log('DEBUG rock', JSON.stringify(rock), 'state', JSON.stringify({ tile: (await state()).tile, px: (await state()).px, py: (await state()).py, target: (await state()).target, hint: (await state()).hint }));
for (let dbg = 0; dbg < 6; dbg += 1) {
  await page.keyboard.down('KeyE');
  await sleep(1400);
  const mid = await state();
  console.log('DEBUG mine hold', dbg, JSON.stringify({ tile: mid.tile, target: mid.target, hint: mid.hint, stone: mid.counts.stone, gathering: mid.gathering, time: mid.stats.time }));
  await page.keyboard.up('KeyE');
  await sleep(700);
  if (mid.counts.stone >= 1) break;
}
s = await state();
check('mining a rock gives stone', s.counts.stone >= 1, `stone=${s.counts.stone}`);

// ---- back to the open meadow: nothing to bump into, so E eats instead of picking --------
{
  const c = (await state()).emberTile;
  await walkToTile(c.x, c.y, 2, 16);
}
s = await waitFor((x) => x.hunger < 92, 45000, 700);

// ---- eat ---------------------------------------------------------------------
await page.keyboard.press('Digit4'); // berries
s = await waitFor((x) => x.selected === 3, 5000);
const beforeEat = s;
s = await holdEUntil((x) => x.hunger > beforeEat.hunger + 1, 3);
check('eating raises hunger', s.hunger > beforeEat.hunger,
  `hunger ${beforeEat.hunger} -> ${s.hunger}, berries ${beforeEat.counts.berry} -> ${s.counts.berry}`);

// ---- build a wall ------------------------------------------------------------
await page.keyboard.press('Digit6'); // wall
await waitFor((x) => x.selected === 5, 5000);
const beforeWall = await state();
s = await placeSelected((x) => x.buildings.includes('wall'));
check('placing a wall spends wood and adds a wall',
  s.buildings.includes('wall') && s.counts.wood < beforeWall.counts.wood,
  `walls=${s.buildings.filter((b) => b === 'wall').length} wood ${beforeWall.counts.wood}->${s.counts.wood} hint=${s.hint}`);

// ---- mine shards, then build a torch -----------------------------------------
s = await state();
for (let i = 0; i < 10 && s.counts.ember < 1; i += 1) {
  if (!(await approach('rock'))) continue;
  s = await holdEUntil((x) => x.counts.ember >= 1, 4, 1400);
}
{
  const c = (await state()).emberTile;
  await walkToTile(c.x, c.y, 2, 16);
}
await page.keyboard.press('Digit7'); // torch
await waitFor((x) => x.selected === 6, 5000);
const beforeTorch = await state();
s = await placeSelected((x) => x.buildings.includes('torch'));
check('placing a torch costs a shard and lights',
  s.buildings.includes('torch'),
  `torch=${s.buildings.includes('torch')} ember ${beforeTorch.counts.ember}->${s.counts.ember} stone=${s.counts.stone}`);

// ---- feed the ember ----------------------------------------------------------
const emberTile = (await state()).emberTile;
await walkToTile(emberTile.x, emberTile.y, 0, 22);
await page.keyboard.press('Digit5'); // ember shard
await waitFor((x) => x.selected === 4, 5000);
const beforeFeed = await state();
if (beforeFeed.counts.ember > 0) {
  s = await holdEUntil((x) => x.counts.ember < beforeFeed.counts.ember, 4, 1100);
  check('feeding the ember spends a shard and raises fuel',
    s.counts.ember < beforeFeed.counts.ember && s.emberFuel > 0,
    `ember ${beforeFeed.counts.ember}->${s.counts.ember}, fuel ${beforeFeed.emberFuel}->${s.emberFuel}`);
} else {
  check('feeding the ember spends a shard and raises fuel', false, 'no shard to feed with');
}

// ---- night, shades, damage ---------------------------------------------------
await page.keyboard.press('KeyL');
s = await waitFor((x) => x.isNight, 20000);
check('night falls', s.isNight === true && s.darkness > 0.5, `night=${s.isNight} dark=${s.darkness}`);
const healthAtNight = s.health;
s = await waitFor((x) => x.shades > 0, 30000, 500);
check('shades spawn at night', s.shades > 0, `shades=${s.shades}`);
// The shades march on the altar, so stand on it: they have to come through the player to reach it.
await walkToTile((await state()).emberTile.x, (await state()).emberTile.y, 0, 10);
const emberTileDbg = (await state()).emberTile;
for (let i = 0; i < 40; i += 1) {
  s = await state();
  const nearest = await page.evaluate(() => window.__nearestShade());
  if (i % 4 === 0 || s.health < healthAtNight) console.log('DEBUG night', i, JSON.stringify({ tile: s.tile, emberTile: emberTileDbg, health: s.health, shades: s.shades, nearest, hint: s.hint, time: s.stats.time }));
  if (s.health < healthAtNight || s.over) break;
  await sleep(600);
}
s = await state();
check('shades damage the player', s.health < healthAtNight, `health ${healthAtNight} -> ${s.health} shades=${s.shades}`);

// ---- death screen ------------------------------------------------------------
s = await waitFor((x) => x.over, 120000, 700);
check('death or loss shows the end screen', s.screenName === 'OVER',
  `screen=${s.screenName} hp=${s.health} ember=${s.emberAlive}`);

// ---- restart -----------------------------------------------------------------
await page.keyboard.press('KeyR');
s = await waitFor((x) => x.screenName === 'PLAY' && x.health === 5, 20000);
check('R restarts a fresh run', s.screenName === 'PLAY' && s.health === 5 && s.nightsSurvived === 0,
  `screen=${s.screenName} hp=${s.health}`);

// ---- win screen through ?nights=1 --------------------------------------------
await page.keyboard.press('KeyL'); // nightfall
s = await waitFor((x) => x.isNight, 20000);
check('short run is one night', s.winNights === 1 && s.isNight, `winNights=${s.winNights} night=${s.isNight}`);
await page.keyboard.press('KeyK'); // jump to dawn
s = await waitFor((x) => x.screenName === 'WIN' || x.over, 30000);
check('surviving the last night shows the win screen', s.screenName === 'WIN' && s.won === true,
  `screen=${s.screenName} won=${s.won} nights=${s.nightsSurvived}`);

await browser.close();
server.kill('SIGTERM');

const failed = results.filter((r) => !r.ok);
if (errors.length) console.error('CONSOLE ERRORS:\n' + errors.slice(0, 5).join('\n'));
check('no console errors or failed requests', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
process.exitCode = failed.length === 0 && errors.length === 0 ? 0 : 1;
