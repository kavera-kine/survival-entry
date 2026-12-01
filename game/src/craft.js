// Crafting and building. The Tab panel turns resources into tool tiers (axe/pick/spear) or into a
// placeable kit stocked in the hotbar; placing a wall, torch or campfire spends a stocked kit if
// there is one and otherwise pays the same cost on the spot, so the panel is a convenience and
// never a gate. canPlace() checks the target tile and cost, place() spends and places.
import { BUILD, RECIPES, T, WORLD } from './config.js';
import { addBuilding, buildingAtTile } from './entities.js';
import { affordable, add, consume } from './inventory.js';

/** The buildable types the player can place from the hotbar. */
export const BUILDABLE = new Set(['wall', 'torch', 'campfire']);

/** Does the pack already hold a ready-made kit of this buildable? */
export function hasKit(inv, type) {
  return (inv.counts[type] ?? 0) > 0;
}

/**
 * Can the player place `type` at tile (tx,ty)? Returns { ok, reason }. A stocked kit covers the
 * cost; otherwise the raw cost is paid from the pack.
 */
export function canPlace(inv, entities, world, type, tx, ty, player) {
  if (!BUILDABLE.has(type)) return { ok: false, reason: 'not a building' };
  const def = BUILD[type];
  if (!hasKit(inv, type) && !affordable(inv, def.cost)) return { ok: false, reason: 'need more resources' };
  if (tx < 0 || ty < 0 || tx >= world.cols || ty >= world.rows) return { ok: false, reason: 'out of bounds' };
  const t = world.at(tx, ty);
  if (t === T.WATER || t === T.ROCK) return { ok: false, reason: 'ground is blocked' };
  if (buildingAtTile(entities, tx, ty)) return { ok: false, reason: 'tile occupied' };
  const ptx = Math.floor(player.x / WORLD.tile);
  const pty = Math.floor(player.y / WORLD.tile);
  if (ptx === tx && pty === ty) return { ok: false, reason: 'step off the tile first' };
  return { ok: true, reason: '' };
}

/** Spend the cost (or use a stocked kit) and place the structure. Caller must have checked. */
export function place(inv, entities, world, type, tx, ty) {
  if (hasKit(inv, type)) {
    consume(inv, type, 1);
  } else {
    const def = BUILD[type];
    for (const key in def.cost) consume(inv, key, def.cost[key]);
  }
  return addBuilding(entities, type, tx, ty);
}

/**
 * Why a recipe cannot be crafted right now, or '' when it can. Tool recipes are once-only and
 * move a tier forward; item recipes stock a kit.
 */
export function recipeLock(inv, recipe) {
  if (recipe.kind === 'tool') {
    const current = inv.tools[recipe.tool] ?? 1;
    if (current >= recipe.tier) return 'already owned';
    if (current + 1 < recipe.tier) return `needs ${recipe.tool} tier ${recipe.tier - 1}`;
  }
  if (!affordable(inv, recipe.cost)) return 'need more resources';
  return '';
}

/** Craft one recipe: spend its cost and raise a tier or stock a kit. Returns the recipe or null. */
export function craft(inv, recipe) {
  if (recipeLock(inv, recipe) !== '') return null;
  for (const key in recipe.cost) consume(inv, key, recipe.cost[key]);
  if (recipe.kind === 'tool') inv.tools[recipe.tool] = recipe.tier;
  else add(inv, recipe.item, 1);
  return recipe;
}

/** The recipe at a panel index (0-based), if any. */
export function recipeAt(index) {
  return RECIPES[index] ?? null;
}

/** Remove a building (a wall the shades broke, say) and burst its pieces. */
export function destroyBuilding(entities, building, burst) {
  const i = entities.buildings.indexOf(building);
  if (i >= 0) entities.buildings.splice(i, 1);
  if (burst) burst(building.x, building.y, '#7a5230', 10, 150, 0.5);
}
