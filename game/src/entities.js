// The moving things that are not the player or the tile grid: shades (the night threat), the
// particle bursts for hits and gathering, and the player-built structures (walls, torches,
// campfires). Each is a plain object in an array; these helpers spawn, age and cull them. The
// actual chase/attack decisions live in main.js so the rules stay in one place.
import { BUILD, EMBER, SHADE, WORLD } from './config.js';
import { T } from './config.js';

export function createEntities() {
  return { shades: [], particles: [], buildings: [], wraith: null, lastWraith: null };
}

// ---- particles -----------------------------------------------------------------------------

export function burst(entities, x, y, color, count, speed = 140, life = 0.5) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.4 + Math.random() * 0.8);
    entities.particles.push({
      x, y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life, max: life,
      color,
      size: 2 + Math.random() * 3,
    });
  }
}

export function stepParticles(entities, dt) {
  const ps = entities.particles;
  for (let i = ps.length - 1; i >= 0; i -= 1) {
    const p = ps[i];
    p.life -= dt;
    if (p.life <= 0) { ps.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
  }
}

// ---- shades --------------------------------------------------------------------------------

/** Spawn a shade at a dark, walkable tile a little way off-screen from the player. */
export function spawnShade(entities, world, px, py) {
  const { cols, rows } = world;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const tx = Math.floor(Math.random() * cols);
    const ty = Math.floor(Math.random() * rows);
    const wx = (tx + 0.5) * WORLD.tile;
    const wy = (ty + 0.5) * WORLD.tile;
    const d = Math.hypot(wx - px, wy - py);
    const t = world.at(tx, ty);
    if (d > 420 && d < 900 && t !== T.WATER && t !== T.ROCK) {
      entities.shades.push({ x: wx, y: wy, vx: 0, vy: 0, health: SHADE.health, hurt: 0, wob: Math.random() * 6.28 });
      return true;
    }
  }
  return false;
}

export function stepShadesTimers(entities, dt) {
  for (const s of entities.shades) {
    if (s.hurt > 0) s.hurt = Math.max(0, s.hurt - dt);
    s.wob += dt * 6;
  }
  const w = entities.wraith;
  if (w) {
    w.wob += dt * 3;
    if (w.hurt > 0) w.hurt = Math.max(0, w.hurt - dt);
    if (w.spawn > 0) w.spawn = Math.max(0, w.spawn - dt);
  }
}

export function killShade(entities, index) {
  const s = entities.shades[index];
  burst(entities, s.x, s.y, '#7a5cff', 16, 200, 0.6);
  entities.shades.splice(index, 1);
}

/** Spawn the night-five Emberwraith at a dark edge of the map, walking in from far off. */
export function spawnWraith(entities, world, px, py, health) {
  const { cols, rows } = world;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const tx = Math.floor(Math.random() * cols);
    const ty = Math.floor(Math.random() * rows);
    const wx = (tx + 0.5) * WORLD.tile;
    const wy = (ty + 0.5) * WORLD.tile;
    const d = Math.hypot(wx - px, wy - py);
    const t = world.at(tx, ty);
    if (d > 380 && d < 900 && t !== T.WATER && t !== T.ROCK) {
      const w = { x: wx, y: wy, health, maxHealth: health, hurt: 0, wob: 0, spawn: 1.2, drainTick: 0 };
      entities.wraith = w;
      return w;
    }
  }
  return null;
}

export function killWraith(entities) {
  const w = entities.wraith;
  if (!w) return;
  burst(entities, w.x, w.y, '#b07cff', 46, 260, 1.1);
  burst(entities, w.x, w.y, '#ff8a2a', 26, 190, 0.9);
  entities.wraith = null;
}

// ---- buildings -----------------------------------------------------------------------------

export function addBuilding(entities, type, tx, ty) {
  const wx = (tx + 0.5) * WORLD.tile;
  const wy = (ty + 0.5) * WORLD.tile;
  const def = BUILD[type];
  const b = {
    type, tx, ty, x: wx, y: wy,
    health: def.health ?? 999,
    light: def.light ?? 0,
    flick: Math.random() * 6.28,
    hit: 0,
  };
  entities.buildings.push(b);
  return b;
}

export function buildingAtTile(entities, tx, ty) {
  for (const b of entities.buildings) if (b.tx === tx && b.ty === ty) return b;
  return null;
}

/** True when a wall occupies the world-pixel point (walls block movement). */
export function wallBlocks(entities, wx, wy) {
  const tx = Math.floor(wx / WORLD.tile);
  const ty = Math.floor(wy / WORLD.tile);
  const b = buildingAtTile(entities, tx, ty);
  return b !== null && b.type === 'wall';
}

export function stepBuildings(entities, dt) {
  for (const b of entities.buildings) {
    b.flick += dt * 8;
    if (b.hit > 0) b.hit = Math.max(0, b.hit - dt);
  }
}

/** Every light source (ember altar + torches + campfires) as {x,y,radius} for the lighting pass. */
export function lightSources(entities, ember) {
  const lights = [];
  if (ember.alive) lights.push({ x: ember.x, y: ember.y, radius: EMBER.lightRadius * (0.5 + 0.5 * ember.fuel / EMBER.maxFuel) });
  for (const b of entities.buildings) {
    if (b.light > 0) lights.push({ x: b.x, y: b.y, radius: b.light * (0.92 + 0.08 * Math.sin(b.flick)) });
  }
  return lights;
}