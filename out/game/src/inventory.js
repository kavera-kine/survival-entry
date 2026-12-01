// The 8-slot hotbar and the resource counts behind it. Slots line up with config.HOTBAR: slot 0
// is the spear (a tool, always ready), the rest hold resource or buildable counts. The simulation
// asks it to add, count, consume and select; the HUD reads it to draw the bar.
import { HOTBAR } from './config.js';

export function createInventory() {
  const counts = { wood: 0, stone: 0, berry: 0, ember: 0, wall: 0, torch: 0, campfire: 0 };
  // Tool tiers: the player starts with the basic axe, pick and spear and crafts them upward.
  const tools = { axe: 1, pick: 1, spear: 1 };
  return { counts, tools, selected: 0 };
}

/** The id of the slot the player is holding. */
export function selectedId(inv) {
  return HOTBAR[inv.selected].id;
}

export function countOf(inv, id) {
  if (id === 'spear') return 1; // the tool is always available
  return inv.counts[id] ?? 0;
}

export function add(inv, id, n = 1) {
  if (id === 'spear' || !(id in inv.counts)) return;
  inv.counts[id] += n;
}

export function consume(inv, id, n = 1) {
  if (id === 'spear' || !(id in inv.counts)) return false;
  if (inv.counts[id] < n) return false;
  inv.counts[id] -= n;
  return true;
}

/** True when every resource in `cost` is in the pack. */
export function affordable(inv, cost) {
  for (const key in cost) if ((inv.counts[key] ?? 0) < cost[key]) return false;
  return true;
}

/** Move the selection by `delta` slots, wrapping around the 8-slot bar. */
export function cycleSelection(inv, delta) {
  inv.selected = (inv.selected + delta + HOTBAR.length) % HOTBAR.length;
}

export function selectSlot(inv, index) {
  if (index >= 0 && index < HOTBAR.length) inv.selected = index;
}