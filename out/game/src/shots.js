// The screenshot scenes behind ?shot=start|gather|build|night. Each one builds a real game state
// with the same helpers the rules use (the inventory, the building list, the lights), so the frame
// is a moment the game can actually be in, and the same seed always gives the same frame. Returns
// the screen to draw over it; main.js paints it and sets window.__shotReady.
//
// The four scenes are the four things a cover sheet has to show: the title and the objective, a
// gather in progress with the inventory and health, a built wall and fire at dusk with the
// resources spent, and the night with shades closing in on a lit ember.
import { CYCLE, EMBER, PLAYER, T, WORLD } from './config.js';
import { SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { add } from './inventory.js';
import { addBuilding, burst, lightSources } from './entities.js';

/** Give the inventory an exact, readable set of counts. */
function stock(g, counts) {
  for (const key of Object.keys(g.inv.counts)) g.inv.counts[key] = 0;
  for (const [id, n] of Object.entries(counts)) if (n > 0) add(g.inv, id, n);
}

/** Clear everything the previous scene (or a reload) may have left behind. */
function clean(g) {
  g.entities.shades.length = 0;
  g.entities.buildings.length = 0;
  g.entities.particles.length = 0;
  g.floats = [];
  g.gather = null;
  g.target = null;
  g.shake = 0;
  g.player.swing = 0;
  g.player.invulnerable = 0;
}

/** Put the player's feet on the centre of tile (tx,ty), facing `facing`. */
function stand(g, tx, ty, facing) {
  g.player.x = (tx + 0.5) * WORLD.tile;
  g.player.y = (ty + 0.5) * WORLD.tile;
  g.player.facing = facing;
  g.player.moving = false;
  g.player.step = 0;
}

/** Nearest tile of `kind` to (cx,cy), searching outward; null when there is none close by. */
function findKind(g, kind, cx, cy, maxR) {
  for (let r = 1; r <= maxR; r += 1) {
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const t = g.world.at(cx + dx, cy + dy);
        if (t === kind) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return null;
}

function prepLights(g) {
  g.lights = lightSources(g.entities, g.ember);
  g.camera.x = Math.max(0, Math.min(WORLD.cols * WORLD.tile - 1280, g.player.x - 640));
  g.camera.y = Math.max(0, Math.min(WORLD.rows * WORLD.tile - 720, g.player.y - 360));
}

function floatText(g, x, y, msg, color) {
  g.floats.push({ x, y, text: msg, color, life: 1, max: 1 });
}

export function stageShot(name, g) {
  clean(g);
  const cx = Math.floor(g.world.center.x);
  const cy = Math.floor(g.world.center.y);
  // Every scene starts from the same mild state; each one then overrides what it needs.
  g.time.clock = 24;
  g.time.phase = 0;
  g.time.isNight = false;
  g.time.nightNum = 1;
  g.time.darkness = 0;
  g.player.health = PLAYER.maxHealth;
  g.player.hunger = PLAYER.maxHunger * 0.88;
  g.player.invulnerable = 0;
  g.ember.alive = true;
  g.ember.fuel = EMBER.maxFuel;
  g.inv.selected = 0;
  g.snapCamera = true;
  g.hint = '';

  if (name === 'gather') {
    // A tree line beside the meadow, the spear out, a chop half done, wood chips in the air.
    let spot = findKind(g, T.FOREST, cx, cy, 9);
    if (!spot) {
      g.world.set(cx + 3, cy, T.FOREST);
      spot = { x: cx + 3, y: cy };
    }
    stand(g, spot.x - 1, spot.y, 0);
    stock(g, { wood: 5, stone: 3, berry: 2, ember: 1 });
    g.inv.selected = 0; // spear
    g.target = { tx: spot.x, ty: spot.y, ok: true };
    g.gather = { tx: spot.x, ty: spot.y, progress: 0.38, kind: { res: 'wood' } };
    g.player.swing = 0.2;
    const wx = (spot.x + 0.5) * WORLD.tile;
    const wy = (spot.y + 0.5) * WORLD.tile;
    floatText(g, wx, wy - 44, '+1 WOOD', '#ffd166');
    burst(g.entities, wx, wy, '#9a6430', 14, 150, 0.55);
    g.player.hunger = 74;
    g.hint = 'hold E: chop wood';
    g.renderTime = 8;
    prepLights(g);
    return { screen: SCREEN_PLAY, best: 0 };
  }

  if (name === 'build') {
    // Dusk, three wall panels up, a campfire and a torch lit, the next wall aimed at.
    stock(g, { wood: 4, stone: 2, berry: 3, ember: 2 });
    g.inv.selected = 5; // wall
    g.time.clock = CYCLE.day - 4;
    g.time.isNight = false;
    g.time.darkness = 0.46; // the last light of the day
    stand(g, cx, cy + 2, -Math.PI / 2);
    for (let i = -1; i <= 1; i += 1) addBuilding(g.entities, 'wall', cx + i, cy - 1);
    addBuilding(g.entities, 'campfire', cx - 2, cy + 1);
    addBuilding(g.entities, 'torch', cx + 2, cy + 1);
    g.target = { tx: cx + 2, ty: cy - 1, ok: true };
    g.ember.fuel = 78;
    g.player.health = PLAYER.maxHealth;
    g.player.hunger = 62;
    g.hint = 'E: place wall';
    floatText(g, (cx - 2.5) * WORLD.tile, (cy + 1.5) * WORLD.tile - 30, 'CAMPFIRE LIT', '#ffb347');
    g.renderTime = CYCLE.day - 4;
    prepLights(g);
    return { screen: SCREEN_PLAY, best: 0 };
  }

  if (name === 'craft') {
    // Same dusk build as "build", with the Tab crafting panel open over it.
    stock(g, { wood: 4, stone: 2, berry: 3, ember: 2 });
    g.inv.selected = 5;
    g.time.clock = CYCLE.day - 4;
    g.time.isNight = false;
    g.time.darkness = 0.46;
    stand(g, cx, cy + 2, -Math.PI / 2);
    for (let i = -1; i <= 1; i += 1) addBuilding(g.entities, 'wall', cx + i, cy - 1);
    addBuilding(g.entities, 'campfire', cx - 2, cy + 1);
    addBuilding(g.entities, 'torch', cx + 2, cy + 1);
    g.ember.fuel = 78;
    g.player.health = PLAYER.maxHealth;
    g.player.hunger = 62;
    g.hint = 'tab: craft';
    g.craftOpen = true;
    g.craftFlash = -1;
    g.renderTime = CYCLE.day - 4;
    prepLights(g);
    return { screen: SCREEN_PLAY, best: 0 };
  }

  if (name === 'night') {
    // Deep night: the ember burning, the wall holding, shades pressing in at the edge of the fire.
    stock(g, { wood: 2, stone: 1, berry: 3, ember: 1 });
    g.inv.selected = 4; // ember shard, ready to feed
    g.time.clock = CYCLE.day + 16;
    g.time.isNight = true;
    g.time.nightNum = 5;
    g.time.darkness = 0.94;
    g.player.health = 2;
    g.player.hunger = 34;
    stand(g, cx, cy + 2, -Math.PI / 2);
    for (let i = -2; i <= 2; i += 1) addBuilding(g.entities, 'wall', cx + i, cy - 1);
    addBuilding(g.entities, 'campfire', cx - 2, cy + 2);
    addBuilding(g.entities, 'torch', cx + 2, cy + 2);
    g.ember.fuel = 55;
    // Shades in a loose ring, stepping in: some at the light's edge, two nearly on the player.
    const ring = [
      [0.0, -230], [1.05, -250], [-1.0, -240], [2.2, -190], [-2.2, -205],
      [0.6, 170], [-2.6, 190], [2.9, 60], [-2.9, 120],
    ];
    ring.forEach(([a, d], i) => {
      g.entities.shades.push({
        x: g.player.x + Math.cos(a) * Math.abs(d) * 0.9,
        y: g.player.y + Math.sin(a) * Math.abs(d) * 0.55 + d * 0.35,
        vx: 0, vy: 0, health: 2, hurt: 0, wob: i * 1.3,
      });
    });
    g.hint = 'feed the ember: E';
    g.entities.wraith = {
      x: g.player.x + 150, y: g.player.y - 70,
      health: 8, maxHealth: 8, hurt: 0, wob: 0, spawn: 0, drainTick: 0,
    };
    floatText(g, g.player.x - 90, g.player.y - 70, '-1 HEART', '#ff5a5a');
    burst(g.entities, g.player.x - 26, g.player.y - 10, '#ff5a5a', 10, 130, 0.6);
    g.renderTime = CYCLE.day + 16;
    prepLights(g);
    return { screen: SCREEN_PLAY, best: 0 };
  }

  // start (default): the lit altar in the meadow, the cover banner over the lower third.
  stock(g, { wood: 4, stone: 2, berry: 3, ember: 1 });
  stand(g, cx, cy + 2, -Math.PI / 2);
  addBuilding(g.entities, 'campfire', cx - 2, cy + 1);
  addBuilding(g.entities, 'torch', cx + 2, cy + 1);
  g.time.clock = 26;
  g.time.darkness = 0;
  g.hint = 'gather · build · survive';
  g.renderTime = 26;
  prepLights(g);
  return { screen: SCREEN_TITLE, best: 0 };
}
