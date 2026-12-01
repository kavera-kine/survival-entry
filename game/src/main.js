// Boot and the one loop for Emberfall. main.js owns the game object and every rule: the seeded
// world, the player's health and hunger, the day/night cycle, gathering, building, feeding the
// ember, the shades that hunt in the dark, combat, and the win/lose conditions. It reads input
// each frame, advances the simulation in fixed 1/60 s steps, and hands the state to the renderer.
//
// ?seed=N fixes the world. ?shot=start|gather|build|night (with &seed=N) stages that scene,
// paints it twice and sets window.__shotReady for the screenshot script instead of running.
import { BEST_KEY, BUILD, CYCLE, EMBER, FOOD, MAX_FRAME, PALETTE, PLAYER, RECIPES, SHADE, STEP, T, TOOLS, WRAITH, WORLD } from './config.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';
import { createPlayer, updatePlayer, hurt, eat, canSwing, startSwing, inSwingArc, EV_HURT, EV_DIED } from './player.js';
import { createInventory, selectedId, add, consume, countOf, cycleSelection, selectSlot } from './inventory.js';
import { createEntities, burst, stepParticles, spawnShade, spawnWraith, stepShadesTimers, killShade, killWraith, addBuilding, stepBuildings, lightSources, wallBlocks } from './entities.js';
import { canPlace, place, destroyBuilding, BUILDABLE, craft, recipeLock } from './craft.js';
import { createInput, ACT_PAUSE, ACT_MUTE, ACT_RESTART, ACT_ATTACK, ACT_CONFIRM, ACT_CRAFT } from './input.js';
import { craftHitTest } from './ui.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_OVER, SCREEN_WIN } from './render.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
// ?nights=1 shortens the run to a single night (a testing shortcut for the win screen); the real
// game asks for CYCLE.nightsToWin. ?debug=1 turns on the K / L time-skip keys.
const nightsParam = Number.parseInt(params.get('nights') ?? '', 10);
const WIN_NIGHTS = Number.isInteger(nightsParam) ? Math.max(1, Math.min(CYCLE.nightsToWin, nightsParam)) : CYCLE.nightsToWin;
const DEBUG = params.get('debug') === '1' || WIN_NIGHTS < CYCLE.nightsToWin;
// Testing only: ?speed=N runs the same fixed steps, just more of them per drawn frame, so a run
// can be checked end to end on a machine that draws slowly. The rules never change.
const speedParam = Number.parseFloat(params.get('speed') ?? '');
const TIME_SCALE = DEBUG && Number.isFinite(speedParam) ? Math.max(1, Math.min(6, speedParam)) : 1;

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();

// ---- the game object -----------------------------------------------------

function createGame() {
  const world = createWorld(createRandom(seed));
  const player = createPlayer(world);
  const inv = createInventory();
  const entities = createEntities();
  const ember = { x: world.center.x * WORLD.tile, y: world.center.y * WORLD.tile, fuel: EMBER.maxFuel, alive: true };
  // Pre-place the ember altar structure at centre so it reads as built.
  addBuilding(entities, 'altar', Math.floor(world.center.x), Math.floor(world.center.y));
  const g = {
    world, player, inv, entities, ember,
    winNights: WIN_NIGHTS,
    time: { phase: 0, isNight: false, nightNum: 1, darkness: 0, clock: 0 },
    stats: { wood: 0, stone: 0, berries: 0, shards: 0, shades: 0, nights: 0, built: 0, cooked: 0, wraith: 0, time: 0 },
    camera: { x: 0, y: 0 },
    lights: [],
    floats: [],
    renderTime: 0,
    shake: 0,
    snapCamera: true,
    target: null,
    hint: '',
    cause: '',
    over: false,
    won: false,
    spawnTimer: 0,
    gather: null, // { tx, ty, kind, progress }
    feedGlow: 0,
    // The Tab crafting panel pauses the run; craftFlash marks the card just made.
    craftOpen: false,
    craftFlash: -1,
    craftMsg: '',
    wraithSpawned: false,
  };
  return g;
}

let g = createGame();

function resetGame() {
  g = createGame();
}

// ---- time & cycle --------------------------------------------------------

function advanceTime(dt) {
  const t = g.time;
  t.clock += dt;
  const total = CYCLE.day + CYCLE.night;
  t.phase = (t.clock % total) / total;
  const wasNight = t.isNight;
  // Day for the first CYCLE.day seconds of each cycle, night for the rest.
  const inCycle = t.clock % total;
  t.isNight = inCycle >= CYCLE.day;
  // Dusk builds over the last 22s of the day and the night settles from dusk to full dark in 10s,
  // so the light (and the HUD's dial) never jumps.
  let dark;
  if (t.isNight) {
    const nt = inCycle - CYCLE.day;
    dark = 0.55 + 0.45 * Math.min(1, nt / 10);
  } else {
    const left = CYCLE.day - inCycle;
    dark = left < 22 ? 0.55 * (1 - left / 22) : 0;
  }
  t.darkness = Math.max(0, Math.min(1, dark));

  if (t.isNight && !wasNight) {
    // Night begins. The last night is the Wraith's: one heavy shade that walks straight for the
    // altar and drains it fast, so the final night is a fight rather than a wait.
    g.spawnTimer = 1.0;
    audio.setNight(true);
    if (t.nightNum >= (g.winNights ?? CYCLE.nightsToWin)) {
      g.wraithSpawned = true;
      const w = spawnWraith(g.entities, g.world, g.player.x, g.player.y, WRAITH.health);
      if (w) {
        g.entities.wraith = w;
        audio.wraith();
        announce('The Emberwraith rises. Kill it before it drains the ember!');
      } else {
        announce(`Night ${t.nightNum}. Feed the ember!`);
      }
    } else {
      announce(`Night ${t.nightNum}. Feed the ember!`);
    }
  } else if (!t.isNight && wasNight) {
    // Dawn: a night survived.
    g.stats.nights = t.nightNum;
    t.nightNum += 1;
    audio.setNight(false);
    // Clear remaining shades at dawn.
    g.entities.shades.length = 0;
    if (g.stats.nights >= (g.winNights ?? CYCLE.nightsToWin)) {
      winGame();
    } else {
      announce(`Dawn. Night ${t.nightNum} comes.`);
    }
  }
}

// ---- gathering -----------------------------------------------------------

function tileGatherKind(kind) {
  if (kind === T.FOREST) return { res: 'wood', stat: 'wood', color: PALETTE.wood, label: 'chop wood' };
  if (kind === T.ROCK) return { res: 'stone', stat: 'stone', color: PALETTE.stone, label: 'mine stone' };
  if (kind === T.BERRY) return { res: 'berry', stat: 'berries', color: PALETTE.berry, label: 'pick berries' };
  return null;
}

/** The tile the player is aiming at (mouse) or, if none, the nearest resource tile in reach. */
function findTarget() {
  const p = g.player;
  // Reach is measured from the body, not the feet: standing anywhere in a neighbouring tile is
  // always close enough to chop it, which is what the hint promises.
  const reach = WORLD.tile * 1.5 + PLAYER.radius;
  // Prefer the mouse tile if it is within reach.
  const ptr = input.pointer();
  if (ptr.inside) {
    const wx = ptr.x + g.camera.x;
    const wy = ptr.y + g.camera.y;
    const tx = Math.floor(wx / WORLD.tile);
    const ty = Math.floor(wy / WORLD.tile);
    const cx = (tx + 0.5) * WORLD.tile;
    const cy = (ty + 0.5) * WORLD.tile;
    if (Math.hypot(cx - p.x, cy - p.y) <= reach) return { tx, ty };
  }
  // Otherwise the nearest gatherable tile within reach, in the facing direction.
  const ptx = Math.floor(p.x / WORLD.tile);
  const pty = Math.floor(p.y / WORLD.tile);
  // Prefer what is around the player over whatever is underfoot: standing on a tree while next to
  // the rock you walked up to must mine the rock, not chop the ground you happen to occupy. The
  // tile underfoot is still the fallback when it is the only gatherable in reach.
  let best = null; let bestD = reach; let underfoot = null;
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const tx = ptx + dx; const ty = pty + dy;
      if (!tileGatherKind(g.world.at(tx, ty))) continue;
      if (dx === 0 && dy === 0) { underfoot = { tx, ty }; continue; }
      const cx = (tx + 0.5) * WORLD.tile; const cy = (ty + 0.5) * WORLD.tile;
      const d = Math.hypot(cx - p.x, cy - p.y);
      if (d < bestD) { bestD = d; best = { tx, ty }; }
    }
  }
  return best ?? underfoot;
}

// ---- the E action: gather / build / feed --------------------------------

const GATHER_TIME = 0.55; // seconds of holding E to gather one tile

function handleInteract(dt) {
  const p = g.player;
  const held = interactHeld;
  const sel = selectedId(g.inv);
  const tgt = g.target;
  const kind = tgt ? tileGatherKind(g.world.at(tgt.tx, tgt.ty)) : null;
  // Standing anywhere around the altar is close enough to feed it: 2 tiles from its centre covers
  // the eight neighbouring tiles corner to corner, which is what "at the altar" looks like.
  const nearEmber = Math.hypot(p.x - g.ember.x, p.y - g.ember.y) < WORLD.tile * 2;

  // 1. Feeding the altar comes first: standing at it with a shard in the pack and holding E always
  //    feeds it, whatever slot is selected and whatever tile the cursor happens to be over.
  if (nearEmber && g.inv.counts.ember > 0 && held) {
    g.feedCooldown = (g.feedCooldown || 0) - dt;
    if (g.feedCooldown <= 0) {
      consume(g.inv, 'ember', 1);
      g.ember.fuel = Math.min(EMBER.maxFuel, g.ember.fuel + EMBER.shardFuel);
      g.ember.alive = true;
      g.feedGlow = 0.6;
      g.feedCooldown = 0.4;
      burst(g.entities, g.ember.x, g.ember.y - 10, PALETTE.emberCore, 12, 120, 0.6);
      g.floats.push({ x: g.ember.x, y: g.ember.y - 46, text: 'EMBER FED', color: PALETTE.emberCore, life: 1.1, max: 1.1 });
      audio.feed();
      announce('The ember flares.');
    }
    g.hint = 'E: feed the ember';
    return;
  }

  // 2. Building: a buildable selected → place it on the aimed tile.
  if (BUILDABLE.has(sel)) {
    if (tgt) {
      const chk = canPlace(g.inv, g.entities, g.world, sel, tgt.tx, tgt.ty, p);
      g.hint = chk.ok ? `E: place ${sel}` : chk.reason;
      if (held && chk.ok) {
        place(g.inv, g.entities, g.world, sel, tgt.tx, tgt.ty);
        g.stats.built += 1;
        const b = g.entities.buildings[g.entities.buildings.length - 1];
        burst(g.entities, b.x, b.y, PALETTE.wood, 8, 120, 0.5);
        audio.build();
        announce(`${sel} built.`);
        interactHeld = false; // one placement per press
      }
    } else {
      g.hint = `aim at a free tile: ${sel}`;
    }
    return;
  }

  // 3. Gathering wins over eating — except with berries in hand, where E eats you full unless the
  //    tile underfoot is a bush (pick it) rather than a tree or a rock (leave it).
  if (kind && !(sel === 'berry' && kind.res !== 'berry')) {
    g.hint = `hold E: ${kind.label}`;
    if (held) {
      if (!g.gather || g.gather.tx !== tgt.tx || g.gather.ty !== tgt.ty) {
        g.gather = { tx: tgt.tx, ty: tgt.ty, progress: 0, kind };
      }
      g.gather.progress += dt;
      if (g.gather.progress >= GATHER_TIME) {
        // Harvest.
        const cx = (tgt.tx + 0.5) * WORLD.tile; const cy = (tgt.ty + 0.5) * WORLD.tile;
        // The tool tier decides the haul; the starter ring means the first shard is never a roll.
        const amount = kind.res === 'wood' ? TOOLS.axe.yield[g.inv.tools.axe]
          : kind.res === 'stone' ? TOOLS.pick.yield[g.inv.tools.pick] : 1;
        add(g.inv, kind.res, amount);
        g.stats[kind.stat] += amount;
        // A rock holds its shard in the seeded map, so the rock the player walked to is the rock
        // that pays. The take also marks it spent, so a tile can never be farmed twice.
        if (kind.res === 'stone' && g.world.takeShard(tgt.tx, tgt.ty)) {
          add(g.inv, 'ember', 1); g.stats.shards += 1;
          g.floats.push({ x: cx, y: cy - 52, text: '+1 EMBER SHARD', color: PALETTE.ember, life: 1.4, max: 1.4 });
        }
        if (kind.res === 'wood') { g.world.set(tgt.tx, tgt.ty, T.GRASS); audio.chop(); }
        else if (kind.res === 'stone') { g.world.set(tgt.tx, tgt.ty, T.GRASS); audio.mine(); }
        else { g.world.set(tgt.tx, tgt.ty, T.GRASS); audio.pick(); }
        burst(g.entities, cx, cy, kind.color, 10, 150, 0.5);
        g.floats.push({ x: cx, y: cy - 26, text: `+${amount} ${kind.res.toUpperCase()}`, color: PALETTE.gold, life: 1.1, max: 1.1 });
        g.gather = null;
        g.shake = Math.max(g.shake, 3);
        announce(`+${amount} ${kind.res}`);
      }
    } else {
      g.gather = null;
    }
    return;
  }

  // 4. Eating: berries selected and nothing to pick underfoot.
  if (sel === 'berry' && held && g.inv.counts.berry > 0) {
    g.eatCooldown = (g.eatCooldown || 0) - dt;
    if (g.eatCooldown <= 0) {
      // A campfire roasts what you eat beside it: more belly, and a different sound and label.
      const nearFire = g.entities.buildings.some((b) => b.type === 'campfire'
        && Math.hypot(b.x - p.x, b.y - p.y) < FOOD.cookRadius * WORLD.tile);
      consume(g.inv, 'berry', 1);
      eat(p, nearFire ? FOOD.roasted : FOOD.berry);
      if (nearFire) {
        g.stats.cooked += 1;
        g.floats.push({ x: p.x, y: p.y - 42, text: 'ROASTED', color: PALETTE.emberCore, life: 1, max: 1 });
        announce('Ate roasted berries.');
      } else {
        announce('Ate berries.');
      }
      g.eatCooldown = 0.5;
      audio.eat();
    }
  }

  // 5. Only hints left: tell the player what this spot and slot offer.
  g.gather = null;
  if (sel === 'berry' && g.inv.counts.berry > 0) g.hint = 'E: eat berries';
  else if (nearEmber) g.hint = g.inv.counts.ember > 0 ? 'E: feed the ember' : 'mine stone for ember shards';
  else if (sel === 'spear') g.hint = 'find a tree, rock or berry bush';
  else g.hint = 'select a slot, then press E';
}

// ---- combat --------------------------------------------------------------

function doAttack() {
  if (!canSwing(g.player)) return;
  startSwing(g.player);
  audio.chop();
  let hitAny = false;
  for (let i = g.entities.shades.length - 1; i >= 0; i -= 1) {
    const s = g.entities.shades[i];
    if (!inSwingArc(g.player, s.x, s.y)) continue;
    s.health -= 1;
    s.hurt = 0.15;
    // Knockback away from the player.
    const dx = s.x - g.player.x; const dy = s.y - g.player.y;
    const d = Math.hypot(dx, dy) || 1;
    s.x += (dx / d) * 28; s.y += (dy / d) * 28;
    burst(g.entities, s.x, s.y, '#7a5cff', 8, 160, 0.4);
    hitAny = true;
    if (s.health <= 0) { killShade(g.entities, i); g.stats.shades += 1; }
  }
  // The Emberwraith is a big, slow target: every spear tier lands, and the last hit ends the fight.
  const w = g.entities.wraith;
  if (w && w.spawn <= 0 && inSwingArc(g.player, w.x, w.y)) {
    const dmg = TOOLS.spear.damage[g.inv.tools.spear] ?? 1;
    w.health -= dmg;
    w.hurt = 0.2;
    const kx = w.x - g.player.x; const ky = w.y - g.player.y; const kd = Math.hypot(kx, ky) || 1;
    w.x += (kx / kd) * WRAITH.knockback; w.y += (ky / kd) * WRAITH.knockback;
    burst(g.entities, w.x, w.y, '#b07cff', 14, 200, 0.6);
    hitAny = true;
    g.floats.push({ x: w.x, y: w.y - 44, text: `-${dmg}`, color: PALETTE.cyan, life: 0.9, max: 0.9 });
    if (w.health <= 0) {
      killWraith(g.entities);
      g.stats.wraith = 1;
      g.shake = Math.max(g.shake, 14);
      audio.win();
      announce('The Emberwraith is torn apart. Hold the ember!');
    }
  }
  if (hitAny) { audio.hit(); g.shake = Math.max(g.shake, 5); }
}

// ---- shades: spawn, hunt, attack ----------------------------------------

function solidAt(wx, wy) {
  if (wallBlocks(g.entities, wx, wy)) return true;
  return !g.world.circleClear(wx, wy, 10);
}

// How close a shade's centre has to get before it can strike, in world pixels: both bodies' pixel
// radii plus a small grace, so a shade that visibly touches the player always lands the hit.
const SHADE_CONTACT = SHADE.radius + PLAYER.radius + 5;

function updateShades(dt) {
  const p = g.player;
  const speed = g.time.isNight ? SHADE.nightSpeed : SHADE.speed;
  g.emberDrained = false;

  for (const s of g.entities.shades) {
    // Target: the player whenever they are near, else the ember if it is lit and closer. Standing
    // beside the altar must not make a shade walk past you to the fire: within a few tiles, you are
    // the target, which is what keeps the altar fight dangerous.
    let tgtX = p.x; let tgtY = p.y;
    const dEmber = Math.hypot(s.x - g.ember.x, s.y - g.ember.y);
    const dPlayer = Math.hypot(s.x - p.x, s.y - p.y);
    if (g.ember.alive && dEmber < dPlayer && dPlayer > 200) { tgtX = g.ember.x; tgtY = g.ember.y; }
    let dx = tgtX - s.x; let dy = tgtY - s.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    const sp = speed * dt;
    const nx = s.x + dx * sp;
    const ny = s.y + dy * sp;
    if (!wallBlocks(g.entities, nx, s.y)) s.x = nx; else { s.x += -dy * sp; }
    if (!wallBlocks(g.entities, s.x, ny)) s.y = ny; else { s.y += dx * sp; }

    // Contact with the player. Positions are world pixels and PLAYER.radius / SHADE.radius are
    // pixel radii too (the same units the renderer and the wall collider use), so the reach is a
    // plain pixel sum of the two bodies plus a small grace; there is no tile conversion here.
    const nowD = Math.hypot(s.x - p.x, s.y - p.y);
    s.atkCd = Math.max(0, (s.atkCd ?? 0) - dt);
    if (nowD < SHADE_CONTACT && s.atkCd <= 0) {
      if (hurt(g.player, SHADE.contactDamage)) {
        s.atkCd = 1.0;
        audio.hurt();
        g.shake = Math.max(g.shake, 9);
        burst(g.entities, p.x, p.y, PALETTE.danger, 12, 180, 0.5);
        // Knock the player back, a real shove clear of the shade (and never into a wall).
        const kx = p.x - s.x; const ky = p.y - s.y; const kd = Math.hypot(kx, ky) || 1;
        const kn = PLAYER.knockback * 0.22;
        if (!solidAt(p.x + (kx / kd) * kn, p.y)) p.x += (kx / kd) * kn;
        if (!solidAt(p.x, p.y + (ky / kd) * kn)) p.y += (ky / kd) * kn;
        announce('A shade struck you!');
      }
    }
    // Contact with the ember: drains fuel and damages the altar glow. The drain ignores the natural
    // burn floor, and an ember drained to nothing is out for good.
    if (g.ember.alive && dEmber < SHADE.radius + EMBER.radius) {
      g.emberDrained = true;
      g.ember.fuel = Math.max(0, g.ember.fuel - 22 * dt);
      if (Math.random() < 0.2) burst(g.entities, g.ember.x, g.ember.y, PALETTE.ember, 4, 80, 0.4);
      if (g.ember.fuel <= 0) {
        g.ember.alive = false;
        burst(g.entities, g.ember.x, g.ember.y, '#555', 20, 120, 0.8);
        loseGame('The shades drank the ember dry.');
        return;
      }
    }
  }
  // Spawning at night.
  if (g.time.isNight) {
    g.spawnTimer -= dt;
    if (g.spawnTimer <= 0) {
      if (g.entities.shades.length < 22) spawnShade(g.entities, g.world, p.x, p.y);
      const base = SHADE.spawnInterval / (1 + (g.time.nightNum - 1) * 0.35);
      g.spawnTimer = base;
    }
  }
}

// ---- the Emberwraith -----------------------------------------------------

/** One heavy shade that ignores walls and the player, walking straight at the altar to drain it. */
function updateWraith(dt) {
  const w = g.entities.wraith;
  if (!w || w.spawn > 0) return;
  const dx = g.ember.x - w.x; const dy = g.ember.y - w.y;
  const d = Math.hypot(dx, dy) || 1;
  w.x += (dx / d) * WRAITH.speed * dt;
  w.y += (dy / d) * WRAITH.speed * dt;
  w.drainTick = (w.drainTick ?? 0) + dt;
  if (d < WRAITH.radius + EMBER.radius + 12 && g.ember.alive) {
    g.ember.fuel = Math.max(0, g.ember.fuel - WRAITH.drainPerSecond * dt);
    if (w.drainTick > 0.12) {
      w.drainTick = 0;
      burst(g.entities, g.ember.x, g.ember.y - 8, '#b07cff', 5, 90, 0.5);
      g.shake = Math.max(g.shake, 4);
      announce('The Emberwraith is drinking the ember!');
    }
    if (g.ember.fuel <= 0) {
      g.ember.alive = false;
      loseGame('The Emberwraith drank the ember dry.');
      return;
    }
  }
  const dp = Math.hypot(w.x - g.player.x, w.y - g.player.y);
  w.atkCd = Math.max(0, (w.atkCd ?? 0) - dt);
  if (dp < WRAITH.radius + PLAYER.radius + 4 && w.atkCd <= 0 && hurt(g.player, WRAITH.contactDamage)) {
    w.atkCd = 1.4;
    audio.hurt();
    g.shake = Math.max(g.shake, 13);
    burst(g.entities, g.player.x, g.player.y, PALETTE.danger, 16, 200, 0.6);
    const kx = g.player.x - w.x; const ky = g.player.y - w.y; const kd = Math.hypot(kx, ky) || 1;
    const kn = PLAYER.knockback * 0.05;
    if (!solidAt(g.player.x + (kx / kd) * kn, g.player.y)) g.player.x += (kx / kd) * kn;
    if (!solidAt(g.player.x, g.player.y + (ky / kd) * kn)) g.player.y += (ky / kd) * kn;
    announce('The Emberwraith strikes!');
  }
}

// ---- crafting ------------------------------------------------------------

/** Open or close the Tab panel: time stops while it is open, so it is a real pause. */
function toggleCraft() {
  g.craftOpen = !g.craftOpen;
  g.craftMsg = '';
  announce(g.craftOpen ? 'Crafting: click a recipe or press 1-8.' : 'Back to the fire.');
}

/** Craft one recipe by index, with the reason shown when it is locked. */
function tryCraft(index) {
  const recipe = RECIPES[index];
  if (!recipe) return;
  const lock = recipeLock(g.inv, recipe);
  if (lock) { g.craftMsg = `${recipe.name}: ${lock}`; audio.build(); return; }
  craft(g.inv, recipe);
  g.craftFlash = index;
  g.craftMsg = `${recipe.name} crafted`;
  audio.craft();
  announce(`${recipe.name} crafted.`);
}

// ---- ember ---------------------------------------------------------------

function updateEmber(dt) {
  if (g.feedGlow > 0) g.feedGlow = Math.max(0, g.feedGlow - dt);
  if (!g.ember.alive) return;
  // Only the dark really burns it: the day smoulders at a fraction of the rate, so gathering time
  // is never a race against the altar, and the night is where the fuel actually matters.
  const rate = g.time.isNight ? EMBER.burnPerSecond : EMBER.dayBurn;
  const burned = g.ember.fuel - rate * dt;
  // An unattended altar settles at a dim floor instead of dying: only a shade or the wraith, whose
  // drain ignores the floor, can put it out. `emberDrained` carries the previous step's shade
  // contact, which is one frame of lag at most.
  g.ember.fuel = g.emberDrained
    ? Math.max(0, burned)
    : Math.max(EMBER.fuelFloor, burned);
}

// ---- win / lose ----------------------------------------------------------

function loseGame(cause) {
  if (g.over) return;
  g.over = true;
  g.cause = cause;
  audio.lose();
  audio.setNight(false);
  announce(`You fell. ${cause}`);
}
function winGame() {
  if (g.over) return;
  g.over = true;
  g.won = true;
  audio.win();
  audio.setNight(false);
  announce('Dawn breaks. You kept the ember for five nights!');
}

// ---- the simulation step -------------------------------------------------

let input = null;       // set in runGame / stageShot
let interactHeld = false;

function computeLights() {
  g.lights = lightSources(g.entities, g.ember);
}

function step(dt) {
  g.renderTime += dt;
  g.stats.time += dt;
  if (g.craftFlash >= 0) g.craftFlash = Math.max(-1, g.craftFlash - dt * 1.6);
  if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 26);
  // World-anchored reward labels rise and fade.
  for (let i = g.floats.length - 1; i >= 0; i -= 1) {
    g.floats[i].life -= dt;
    if (g.floats[i].life <= 0) g.floats.splice(i, 1);
  }

  if (g.over) { stepParticles(g.entities, dt); return; }

  advanceTime(dt);
  updateEmber(dt);
  if (g.over) return;

  // Aim from the mouse; move from the keys.
  let aim = g.player.facing;
  if (input) {
    const ptr = input.pointer();
    if (ptr.inside) aim = Math.atan2(ptr.y + g.camera.y - g.player.y, ptr.x + g.camera.x - g.player.x);
    interactHeld = input.isMouseDown() ? interactHeld : interactHeld; // mouse handled below
  }
  const mv = input ? input.move() : { x: 0, y: 0 };
  const ev = updatePlayer(g.player, g.world, dt, mv, aim, solidAt);
  if (ev & EV_DIED) loseGame('You starved in the dark.');

  // Camera follows for target selection.
  g.camera.x = g.camera.x; // renderer updates the real camera; mirror approx for aim
  g.target = findTarget();
  // Keyboard-only fallback: with a buildable in hand and nothing under the pointer, aim at the
  // tile the player faces, so a build is never impossible without a mouse.
  if (!g.target && BUILDABLE.has(selectedId(g.inv))) {
    const fx = g.player.x + Math.cos(g.player.facing) * WORLD.tile;
    const fy = g.player.y + Math.sin(g.player.facing) * WORLD.tile;
    g.target = { tx: Math.floor(fx / WORLD.tile), ty: Math.floor(fy / WORLD.tile) };
  }
  if (g.target) {
    const tx = g.target.tx; const ty = g.target.ty;
    g.target.ok = !!(tileGatherKind(g.world.at(tx, ty)) || BUILDABLE.has(selectedId(g.inv)));
  }

  handleInteract(dt);
  if (input && input.isMouseDown() && selectedId(g.inv) === 'spear') doAttack();

  updateShades(dt);
  updateWraith(dt);
  // Shade blows can take the last heart; starvation has its own path in updatePlayer.
  if (g.player.health <= 0) loseGame('The dark took you.');
  stepBuildings(g.entities, dt);
  stepShadesTimers(g.entities, dt);
  stepParticles(g.entities, dt);
  computeLights();
}

// ---- screens & loop ------------------------------------------------------

function readBest() {
  try { return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0; }
  catch { return 0; }
}
function saveBest(v) {
  try { window.localStorage.setItem(BEST_KEY, String(v)); } catch { /* private window */ }
}

function announce(msg) { if (status) status.textContent = msg; }

function runShot(name) {
  input = null;
  const scene = stageShot(name, g);
  let painted = 0;
  function paint() {
    renderer.draw(g, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let acc = 0;
  let last = performance.now();

  function startGame() {
    resetGame();
    input = input; // keep listeners
    acc = 0;
    screen = SCREEN_PLAY;
    g.snapCamera = true;
    g.craftOpen = false;
    g.craftMsg = '';
    audio.unlock();
    announce('Keep the ember burning for five nights.');
  }

  function handleActions() {
    const a = input.takeActions();
    // Number keys pick a hotbar slot, or a recipe while the crafting panel is open. Pausing the
    // panel keeps a stray digit from re-slotting the bar underneath it.
    const slot = input.takeSlot();
    if (slot >= 0) {
      if (screen === SCREEN_PLAY && g.craftOpen) tryCraft(slot);
      else selectSlot(g.inv, slot);
    }
    const wheel = input.takeWheel();
    if (wheel && !g.craftOpen) cycleSelection(g.inv, wheel);
    // E key is edge-triggered for one-shot place; held state read separately.
    if (a & ACT_MUTE) audio.toggleMute();
    if (a & ACT_RESTART) { startGame(); return; }
    if (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_WIN) {
      if (a & (ACT_CONFIRM | ACT_ATTACK)) startGame();
    } else if (screen === SCREEN_PLAY) {
      if (a & ACT_CRAFT) toggleCraft();
      else if (a & ACT_PAUSE) {
        if (g.craftOpen) toggleCraft();
        else { screen = SCREEN_PAUSED; announce('Paused.'); }
      }
    } else if (screen === SCREEN_PAUSED) {
      if (a & (ACT_PAUSE | ACT_CONFIRM)) { screen = SCREEN_PLAY; announce('Resumed.'); }
    }
  }

  // Track E held via a keydown/keyup pair layered on top of input. A release between two frames
  // still counts for one frame (`grace`), so a tap is never lost on a slow display.
  const eHeld = { value: false, grace: false };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyE') { eHeld.value = true; eHeld.grace = true; interactHeld = true; }
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyE') eHeld.value = false; });

  // Testing shortcuts (?debug=1, or automatically with ?nights=N): K jumps to the next dawn,
  // L to the next nightfall, H refills health and hunger. They only move the clock, so every rule
  // above still runs and the win / lose screens are reached the slow way, just sooner.
  if (DEBUG) {
    window.addEventListener('keydown', (e) => {
      const total = CYCLE.day + CYCLE.night;
      const inc = g.time.clock % total;
      if (e.code === 'KeyK') {
        if (g.time.isNight) g.time.clock += (total - inc) + 0.05;
        else g.time.clock += (CYCLE.day - inc) + CYCLE.night + 0.05;
      } else if (e.code === 'KeyL') {
        if (!g.time.isNight) g.time.clock += (CYCLE.day - inc) + 0.05;
      } else if (e.code === 'KeyH') {
        g.player.health = PLAYER.maxHealth;
        g.player.hunger = PLAYER.maxHunger;
      } else if (e.code === 'KeyG') {
        // A handful of every resource, so a single rule can be exercised without gathering first.
        for (const [id, n] of [['wood', 6], ['stone', 4], ['berry', 3], ['ember', 3]]) add(g.inv, id, n);
        announce('Debug: resources granted.');
      }
    });
  }

  // A read-only snapshot for the smoke test (tools/playtest.mjs) and for debugging in devtools:
  // window.__emberfall() reports the state the HUD is drawn from.
  window.__emberfall = () => ({
    screen,
    screenName: ['TITLE', 'PLAY', 'PAUSED', 'OVER', 'WIN'][screen] ?? String(screen),
    health: Math.round(g.player.health * 10) / 10,
    hunger: Math.round(g.player.hunger * 10) / 10,
    counts: { ...g.inv.counts },
    tools: { ...g.inv.tools },
    selected: g.inv.selected,
    craftOpen: g.craftOpen,
    wraith: !!g.entities.wraith,
    wraithHealth: g.entities.wraith ? g.entities.wraith.health : 0,
    shades: g.entities.shades.length,
    buildings: g.entities.buildings.map((b) => b.type),
    emberFuel: Math.round(g.ember.fuel * 10) / 10,
    emberAlive: g.ember.alive,
    isNight: g.time.isNight,
    darkness: Math.round(g.time.darkness * 100) / 100,
    nightNum: g.time.nightNum,
    nightsSurvived: g.stats.nights,
    winNights: g.winNights,
    over: g.over,
    won: g.won,
    hint: g.hint,
    px: Math.round(g.player.x),
    py: Math.round(g.player.y),
    tile: { x: Math.floor(g.player.x / WORLD.tile), y: Math.floor(g.player.y / WORLD.tile) },
    target: g.target ? { tx: g.target.tx, ty: g.target.ty } : null,
    pointerInside: input ? input.pointer().inside : false,
    gathering: g.gather ? Math.round(g.gather.progress * 100) / 100 : null,
    emberTile: { x: Math.floor(g.ember.x / WORLD.tile), y: Math.floor(g.ember.y / WORLD.tile) },
    stats: { ...g.stats },
  });

  // Dev-only map query: the nearest tile of a kind, in tiles from the player. Used by the smoke
  // test to walk toward a tree or a rock the way a player would, never to teleport.
  if (DEBUG) {
    const KINDS = { forest: T.FOREST, rock: T.ROCK, berry: T.BERRY, water: T.WATER, grass: T.GRASS };
    window.__findTile = (kindName) => {
      const want = KINDS[kindName];
      const ptx = Math.floor(g.player.x / WORLD.tile);
      const pty = Math.floor(g.player.y / WORLD.tile);
      for (let r = 1; r <= 16; r += 1) {
        for (let dy = -r; dy <= r; dy += 1) {
          for (let dx = -r; dx <= r; dx += 1) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            if (g.world.at(ptx + dx, pty + dy) === want) return { dx, dy, tx: ptx + dx, ty: pty + dy };
          }
        }
      }
      return null;
    };
    window.__nearestShade = () => {
      let best = null;
      for (const sh of g.entities.shades) {
        const d = Math.hypot(sh.x - g.player.x, sh.y - g.player.y);
        if (best === null || d < best.d) best = { d, dx: Math.round(sh.x - g.player.x), dy: Math.round(sh.y - g.player.y) };
      }
      return best;
    };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    acc += Math.min((now - last) / 1000, MAX_FRAME) * TIME_SCALE;
    last = now;
    handleActions();
    // A click is a recipe button while the panel is open, never an attack underneath it.
    const click = input.takeClick();
    if (click && screen === SCREEN_PLAY && g.craftOpen) {
      const hit = craftHitTest(click.x, click.y);
      if (hit >= 0) tryCraft(hit);
    }
    if (screen === SCREEN_PLAY && g.craftOpen) {
      acc = 0;
      g.renderTime += STEP;
    } else if (screen === SCREEN_PLAY) {
      // Mouse held also drives interact for gather/build/feed.
      if (input.isMouseDown()) interactHeld = true;
      else if (eHeld.value) interactHeld = true;
      else if (eHeld.grace) { interactHeld = true; eHeld.grace = false; }
      else interactHeld = false;
      let steps = 0;
      while (acc >= STEP && screen === SCREEN_PLAY && steps < 600) {
        step(STEP);
        steps += 1;
        if (g.over) {
          if (g.won) screen = SCREEN_WIN; else screen = SCREEN_OVER;
          if (g.stats.nights > best) { best = g.stats.nights; saveBest(best); }
        }
        acc -= STEP;
      }
      if (acc > STEP * 600) acc = 0; // drop a backlog rather than freeze catching up
    } else if (screen === SCREEN_TITLE) {
      g.renderTime += STEP;
      acc = 0;
    } else {
      acc = 0;
    }
    renderer.draw(g, screen, best);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) { screen = SCREEN_PAUSED; announce('Paused.'); }
  });

  announce('Emberfall. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
