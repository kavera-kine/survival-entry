// The seeded tile world: a 96x96 grid of grass, forest, rock, water and berry bushes, generated
// deterministically from the seed, plus the queries the rest of the game asks of it (what tile is
// under a point, is a circle clear of water and rock). It holds only generation and lookup; the
// simulation and rules live in the other modules.
import { T, WORLD } from './config.js';

/** Smooth value noise in [0,1] from a seeded random source, sampled on an integer lattice. */
function makeNoise(random) {
  const size = 256;
  const table = new Float32Array(size * size);
  for (let i = 0; i < table.length; i += 1) table[i] = random();
  const at = (x, y) => table[((y & (size - 1)) * size) + (x & (size - 1))];
  const smooth = (t) => t * t * (3 - 2 * t);
  return function noise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return (a * (1 - xf) + b * xf) * (1 - yf) + (c * (1 - xf) + d * xf) * yf;
  };
}

export function createWorld(random) {
  const { cols, rows } = WORLD;
  const tiles = new Uint8Array(cols * rows);
  const noise = makeNoise(random);
  const idx = (x, y) => y * cols + x;

  // Layered noise: a low-frequency field for water, a mid one for rock, a high one for forest/berry.
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const wet = noise(x * 0.06 + 11, y * 0.06 + 7);
      const stone = noise(x * 0.11 + 53, y * 0.11 + 29);
      const green = noise(x * 0.2 + 91, y * 0.2 + 17);
      let t = T.GRASS;
      if (wet < 0.3) t = T.WATER;
      else if (stone > 0.74) t = T.ROCK;
      else if (green > 0.62) t = T.FOREST;
      else if (green < 0.34) t = T.BERRY;
      tiles[idx(x, y)] = t;
    }
  }

  // A clear meadow in the middle so the player and the ember altar always have open ground.
  const cx = Math.floor(cols / 2);
  const cy = Math.floor(rows / 2);
  for (let y = cy - 5; y <= cy + 5; y += 1) {
    for (let x = cx - 5; x <= cx + 5; x += 1) {
      if (x >= 0 && y >= 0 && x < cols && y < rows) tiles[idx(x, y)] = T.GRASS;
    }
  }

  // A guaranteed starter ring, inside 12 tiles of spawn for every seed: berry bushes so the first
  // player never starves, and rocks so ember shards are always reachable. These are placed after
  // the meadow so noise never buries them in water. Every starter rock is shard-bearing (below),
  // so the light loop never depends on a lucky roll.
  const starter = [
    [6, 0, T.BERRY], [-6, 0, T.BERRY], [0, 6, T.BERRY], [0, -6, T.BERRY],
    [5, -4, T.BERRY], [-5, 4, T.BERRY], [4, 5, T.BERRY], [-4, -5, T.BERRY],
    [7, 3, T.ROCK], [-7, -3, T.ROCK], [3, -7, T.ROCK], [-3, 7, T.ROCK],
    [8, -5, T.ROCK], [-8, 5, T.ROCK], [10, 4, T.ROCK], [-10, -4, T.ROCK],
    [4, -10, T.ROCK], [-4, 10, T.ROCK],
  ];
  for (const [dx, dy, kind] of starter) {
    const x = cx + Math.round(dx);
    const y = cy + Math.round(dy);
    if (x >= 0 && y >= 0 && x < cols && y < rows) tiles[idx(x, y)] = kind;
  }

  // Which rock tiles hide an ember shard. Every starter rock is a source (there are enough for the
  // five nights, but never so many that mining is free); rock elsewhere has a seeded chance.
  const shardTiles = new Set();
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (tiles[idx(x, y)] !== T.ROCK) continue;
      if (random() < 0.45) shardTiles.add(`${x},${y}`);
    }
  }
  for (const [dx, dy, kind] of starter) {
    if (kind !== T.ROCK) continue;
    const x = cx + Math.round(dx);
    const y = cy + Math.round(dy);
    if (x >= 0 && y >= 0 && x < cols && y < rows) shardTiles.add(`${x},${y}`);
  }

  return {
    shardTiles,
    cols,
    rows,
    tiles,
    center: { x: cx + 0.5, y: cy + 0.5 },
    at(x, y) {
      if (x < 0 || y < 0 || x >= cols || y >= rows) return T.ROCK; // out of bounds reads as solid
      return tiles[idx(x, y)];
    },
    set(x, y, t) {
      if (x >= 0 && y >= 0 && x < cols && y < rows) tiles[idx(x, y)] = t;
    },
    /** Take the shard hidden in this rock, if it has one; the rock is spent either way. */
    takeShard(x, y) {
      const key = `${x},${y}`;
      if (!shardTiles.has(key)) return false;
      shardTiles.delete(key);
      return true;
    },
    /** The tile kind under a world-pixel point. */
    atPixel(wx, wy) {
      return this.at(Math.floor(wx / WORLD.tile), Math.floor(wy / WORLD.tile));
    },
    /** True when a circle of `radius` at world pixel (wx,wy) is clear of water and rock. */
    circleClear(wx, wy, radius) {
      const minX = Math.floor((wx - radius) / WORLD.tile);
      const maxX = Math.floor((wx + radius) / WORLD.tile);
      const minY = Math.floor((wy - radius) / WORLD.tile);
      const maxY = Math.floor((wy + radius) / WORLD.tile);
      for (let ty = minY; ty <= maxY; ty += 1) {
        for (let tx = minX; tx <= maxX; tx += 1) {
          const t = this.at(tx, ty);
          if (t === T.WATER || t === T.ROCK) {
            const left = tx * WORLD.tile;
            const top = ty * WORLD.tile;
            const nx = Math.max(left, Math.min(wx, left + WORLD.tile));
            const ny = Math.max(top, Math.min(wy, top + WORLD.tile));
            const dx = wx - nx;
            const dy = wy - ny;
            if (dx * dx + dy * dy < radius * radius) return false;
          }
        }
      }
      return true;
    },
  };
}