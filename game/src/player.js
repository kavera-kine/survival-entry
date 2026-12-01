// The player: position on the tile world, health hearts and hunger, the spear swing and its
// cooldown, and the mercy window after a hit. update() advances one fixed step given a movement
// vector and returns event flags (hurt, died, swung) so the loop can react with sound and shake.
import { PLAYER, WORLD } from './config.js';

export const EV_HURT = 1;
export const EV_DIED = 2;
export const EV_SWING = 4;

export function createPlayer(world) {
  const cx = world.center.x * WORLD.tile;
  const cy = world.center.y * WORLD.tile;
  return {
    x: cx, y: cy,
    vx: 0, vy: 0,
    facing: 0, // radians, aim toward the mouse
    health: PLAYER.maxHealth,
    hunger: PLAYER.maxHunger,
    invulnerable: 0,
    flash: 0, // white hit flash, seconds
    attackCd: 0,
    swing: 0, // >0 while the swing animation plays
    moving: false,
    step: 0, // walk-cycle phase for animation
  };
}

/**
 * Advance the player one fixed step. `move` is {x,y} in [-1,1]; `aim` is the facing angle.
 * `solid(px,py)` reports whether a world-pixel point is blocked (walls/water/rock).
 */
export function updatePlayer(player, world, dt, move, aim, solid) {
  let events = 0;
  if (aim !== undefined && aim !== null) player.facing = aim;

  const len = Math.hypot(move.x, move.y);
  if (len > 0) {
    const nx = move.x / len;
    const ny = move.y / len;
    player.moving = true;
    player.step += dt * 10;
    const sp = PLAYER.speed * dt;
    // Axis-separated movement so sliding along a wall feels smooth.
    const tryX = player.x + nx * sp;
    if (!collides(tryX, player.y, solid)) player.x = tryX;
    const tryY = player.y + ny * sp;
    if (!collides(player.x, tryY, solid)) player.y = tryY;
  } else {
    player.moving = false;
  }

  if (player.invulnerable > 0) player.invulnerable = Math.max(0, player.invulnerable - dt);
  if (player.flash > 0) player.flash = Math.max(0, player.flash - dt);
  if (player.attackCd > 0) player.attackCd = Math.max(0, player.attackCd - dt);
  if (player.swing > 0) player.swing = Math.max(0, player.swing - dt);

  // Hunger drains; at zero it eats health.
  player.hunger = Math.max(0, player.hunger - PLAYER.hungerDrain * dt);
  if (player.hunger <= 0) {
    hurt(player, PLAYER.starveDamage * dt, true);
    if (player.health <= 0) events |= EV_DIED;
  }
  return events;
}

function collides(x, y, solid) {
  const r = PLAYER.radius;
  return solid(x - r, y - r) || solid(x + r, y - r) || solid(x - r, y + r) || solid(x + r, y + r);
}

/** Apply damage with the mercy window; `continuous` (starvation) ignores the window. */
export function hurt(player, amount, continuous = false) {
  if (!continuous && player.invulnerable > 0) return false;
  player.health = Math.max(0, player.health - amount);
  if (!continuous) {
    player.invulnerable = PLAYER.invulnerable;
    // A short white flash is the clearest "that landed" cue, and it survives being muted.
    player.flash = 0.24;
  }
  return true;
}

export function eat(player, food) {
  player.hunger = Math.min(PLAYER.maxHunger, player.hunger + food);
}

/** True when the player can swing the spear right now. */
export function canSwing(player) {
  return player.attackCd <= 0;
}

export function startSwing(player) {
  player.attackCd = PLAYER.attackCooldown;
  player.swing = PLAYER.attackCooldown;
}

/** Is world-pixel point (tx,ty) inside the current spear arc? */
export function inSwingArc(player, tx, ty) {
  const dx = tx - player.x;
  const dy = ty - player.y;
  const dist = Math.hypot(dx, dy);
  if (dist > PLAYER.attackRange) return false;
  let diff = Math.atan2(dy, dx) - player.facing;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= PLAYER.attackArc / 2;
}