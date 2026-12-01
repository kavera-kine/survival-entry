// Every tuning number and colour for Emberfall in one place. The world is a tile grid; the
// renderer draws a camera window of it scaled to the canvas, so no rule below depends on the
// screen size. Original art and names only.
//
// The palette is tuned to be read at thumbnail size: ground tones are bright enough to separate
// grass from soil from stone, every creature carries a near-black outline, and the HUD sits on
// near-opaque panels so white text keeps its contrast over any patch of world.

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed.
 *  Half a second, so a machine that only manages 2-3 frames a second still runs the rules in real
 *  time instead of in slow motion. */
export const MAX_FRAME = 0.5;

export const WORLD = {
  cols: 96,
  rows: 96,
  tile: 48, // world pixels per tile
};

// Tile kinds stored in the world grid.
export const T = {
  GRASS: 0,
  FOREST: 1, // grass with a tree on it
  ROCK: 2,
  WATER: 3,
  BERRY: 4, // grass with a berry bush on it
};

export const PLAYER = {
  radius: 15,
  speed: 230,
  maxHealth: 5, // hearts
  maxHunger: 100,
  hungerDrain: 0.62, // per second: a full belly lasts ~2.7 minutes, so one day costs ~2 berries
  starveDamage: 0.7, // health per second while starving
  berryFood: 34,
  invulnerable: 0.9, // seconds of mercy after a hit
  attackCooldown: 0.45,
  attackRange: 62,
  attackArc: Math.PI * 0.7,
  knockback: 260,
};

export const CYCLE = {
  day: 120, // seconds
  night: 70,
  nightsToWin: 5,
};

export const SHADE = {
  radius: 14,
  speed: 96,
  nightSpeed: 118,
  health: 2,
  contactDamage: 1,
  spawnInterval: 2.55, // seconds between spawns at night, scaled down by night number
  maxPerNight: 34,
};

// The night-five boss: one slow, heavy shade that ignores the player and walks straight for the
// altar, draining the ember fast enough that it has to be met and killed. Its drain is what makes
// the last night a fight rather than a wait.
export const WRAITH = {
  radius: 24,
  speed: 66,
  health: 8,
  contactDamage: 2,
  drainPerSecond: 30,
  knockback: 16,
};

export const EMBER = {
  radius: 26,
  maxFuel: 100,
  // Only the dark really burns it: a full ember lasts two nights (70s night, ~140s of fuel), so a
  // whole day of walking costs almost nothing and the altar is never in a race with the player.
  burnPerSecond: 100 / 140,
  dayBurn: 0.05, // a slow smoulder while the sun is up
  // Natural burn settles here and never snuffs the altar out; only a shade or the wraith drain can
  // take it below the floor and put it out.
  fuelFloor: 15,
  shardFuel: 50,
  lightRadius: 320,
};

export const BUILD = {
  wall: { health: 4, cost: { wood: 3 } },
  // A torch is the cheap early light: one wood and one stone, so the first night is never a shard
  // lottery. The campfire is the upgrade: it takes a shard, but throws light twice as far and cooks.
  torch: { cost: { wood: 1, stone: 1 }, light: 210 },
  campfire: { cost: { wood: 2, stone: 2, ember: 1 }, light: 350 },
  altar: { cost: { stone: 6, ember: 3 } }, // the ember altar is the objective (pre-placed)
};

// Tools never change the cost of a gather action, only how much one swing brings home. Tier 1 is
// what the player starts with; the crafting recipes below raise it. `yield` is indexed by tier.
export const TOOLS = {
  axe: { names: ['', 'Axe I', 'Axe II', 'Axe III'], yield: [1, 1, 2, 3] },
  pick: { names: ['', 'Pick I', 'Pick II', 'Pick III'], yield: [1, 1, 2, 3] },
  spear: { names: ['', 'Spear I', 'Spear II'], damage: [1, 1, 2] },
};

/** Foods: a berry eaten by a campfire is roasted, and fills more of the belly. */
export const FOOD = {
  berry: 34,
  roasted: 58,
  cookRadius: 2.2, // tiles from a campfire
};

// The Tab panel, in order. `tool` recipes raise a tool tier; `item` recipes stock the hotbar with
// a placeable kit; building straight from the hotbar still works and pays the same cost on the
// spot, so the panel is never a gate. Costs are deliberately steep enough to compete with walls.
export const RECIPES = [
  { id: 'axe2', name: 'Axe II', kind: 'tool', cost: { wood: 4, stone: 2 }, tool: 'axe', tier: 2, note: '2 wood per tree' },
  { id: 'axe3', name: 'Axe III', kind: 'tool', cost: { wood: 7, stone: 5 }, tool: 'axe', tier: 3, note: '3 wood per tree' },
  { id: 'pick2', name: 'Pick II', kind: 'tool', cost: { wood: 3, stone: 4 }, tool: 'pick', tier: 2, note: '2 stone per rock' },
  { id: 'pick3', name: 'Pick III', kind: 'tool', cost: { wood: 5, stone: 8 }, tool: 'pick', tier: 3, note: '3 stone per rock' },
  { id: 'spear2', name: 'Spear II', kind: 'tool', cost: { wood: 3, stone: 3 }, tool: 'spear', tier: 2, note: 'Spear hits twice as hard' },
  { id: 'wall', name: 'Wall', kind: 'item', cost: { wood: 3 }, item: 'wall', note: 'Blocks the shades' },
  { id: 'torch', name: 'Torch', kind: 'item', cost: { wood: 1, stone: 1 }, item: 'torch', note: 'Cheap light for the first night' },
  { id: 'campfire', name: 'Campfire', kind: 'item', cost: { wood: 2, stone: 2, ember: 1 }, item: 'campfire', note: 'Cooks berries, big light' },
];

export const HOTBAR = [
  { id: 'spear', name: 'Spear', kind: 'tool' },
  { id: 'wood', name: 'Wood', kind: 'res' },
  { id: 'stone', name: 'Stone', kind: 'res' },
  { id: 'berry', name: 'Berries', kind: 'food' },
  { id: 'ember', name: 'Ember Shard', kind: 'res' },
  { id: 'wall', name: 'Wall', kind: 'build' },
  { id: 'torch', name: 'Torch', kind: 'build' },
  { id: 'campfire', name: 'Campfire', kind: 'build' },
];

export const PALETTE = {
  skyDay: '#7ec9e8',
  skyDusk: '#f0a066',
  skyNight: '#243052',

  // Ground: bright tops with a visible lip, so tiles read as raised ground, not flat paint.
  grass: '#5fae49',
  grassAlt: '#6cbb52',
  grassHi: '#8ed96c',
  grassLip: '#43823a',
  soil: '#b18c53',
  soilAlt: '#bd985d',
  soilHi: '#d3ad72',
  soilLip: '#7d5f34',
  pebble: 'rgba(255,255,255,0.20)',

  // Forest floor is a shade darker than open grass so tree clusters read as clumps.
  forestFloor: '#4f9a3f',
  forestFloorAlt: '#58a546',
  tree: '#175c2b',
  treeTop: '#2f8f3c',
  treeRim: '#08240f',
  trunk: '#6d4620',

  rock: '#8b939f',
  rockTop: '#c3cad6',
  rockShade: '#5c6472',
  rockEdge: '#2c323c',

  water: '#2b78c6',
  waterHi: '#7ac4fb',
  waterDeep: '#174a86',
  waterEdge: '#0e3763',

  berry: '#d92f5c',
  berryLeaf: '#2b7a2a',
  berryRim: '#143d14',

  player: '#fbf4e6',
  playerCloak: '#e8623f',
  playerOutline: '#241a14',

  shade: '#241a38',
  shadeRim: '#9a86ff',
  shadeEye: '#ff5570',

  ember: '#ff8a2a',
  emberCore: '#ffdc7a',
  emberHalo: 'rgba(255,150,60,0.55)',

  wood: '#9a6430',
  stone: '#a7aeb9',
  wall: '#a06f42',
  wallDark: '#5e3c1c',
  torch: '#ffb347',
  spear: '#eef2f8',

  // HUD: near-opaque panels and pure white text keep the numbers legible over bright grass.
  panel: 'rgba(10,13,20,0.90)',
  panelSoft: 'rgba(10,13,20,0.78)',
  panelEdge: 'rgba(255,255,255,0.34)',
  panelEdgeSoft: 'rgba(255,255,255,0.18)',
  tileEdge: 'rgba(0,0,0,0.22)',

  text: '#ffffff',
  muted: '#c3cddb',
  heart: '#f0413f',
  heartHi: '#ff7d72',
  heartEmpty: '#3a2830',
  heartOutline: '#170d12',
  hunger: '#f0ae2e',
  hungerHi: '#ffd166',
  hungerEmpty: '#3d3220',
  danger: '#ff5a5a',
  gold: '#ffd34e',
  cyan: '#7fe1ff',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best night count is kept between visits (this browser only). */
export const BEST_KEY = 'emberfall.best';

/** One dimming value for the whole night pass: high enough for mood, low enough to read. */
export const LIGHT = {
  ambient: 0.62, // alpha of the darkness mask at full night
  warm: 0.16, // additive warmth poured back around each fire
  vignette: 0.30, // corner darkening at full night
};
