// The renderer: draws a camera window of the tile world, the player-built structures, the ember
// altar, shades, particles and the player, then a night lighting pass and a vignette, and finally
// the HUD or a full-screen card. It owns the canvas sizing and the smooth camera; it reads the
// game object and never mutates it. All art is drawn with plain 2D primitives — no assets.
//
// Legibility is the design constraint: every ground tile gets a lit top lip, a shadow line and an
// outline so neighbouring kinds separate at a glance; every character gets a near-black rim so its
// silhouette survives either ground tone; the night pass lifts its ambient far enough that a still
// frame still shows shades, walls and firelight.
import { EMBER, FONT, LIGHT, PALETTE, PLAYER, T, WORLD } from './config.js';
import { drawHUD, drawTitle, drawPaused, drawGameOver, drawWin } from './ui.js';

export const SCREEN_TITLE = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_OVER = 3;
export const SCREEN_WIN = 4;

/** Deterministic 0..1 from a tile coordinate, so texture never crawls between frames. */
function hash2(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function rrFill(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { w: 1280, h: 720 };
  const cam = { x: 0, y: 0, init: false };

  function resize() {
    // Fixed logical resolution; CSS scales the canvas to the window.
    if (canvas.width !== view.w || canvas.height !== view.h) {
      canvas.width = view.w;
      canvas.height = view.h;
    }
  }

  /** Snap or ease the camera toward the player (world pixels, centred). */
  function updateCamera(g, snap) {
    const tx = g.player.x - view.w / 2;
    const ty = g.player.y - view.h / 2;
    const maxX = WORLD.cols * WORLD.tile - view.w;
    const maxY = WORLD.rows * WORLD.tile - view.h;
    const cx = Math.max(0, Math.min(maxX, tx));
    const cy = Math.max(0, Math.min(maxY, ty));
    if (snap || !cam.init) { cam.x = cx; cam.y = cy; cam.init = true; }
    else { cam.x += (cx - cam.x) * 0.12; cam.y += (cy - cam.y) * 0.12; }
    // Mirror back so main.js can aim and pick target tiles in world space.
    g.camera.x = cam.x;
    g.camera.y = cam.y;
  }

  // ---- tiles ---------------------------------------------------------------

  function drawTiles(g, time) {
    const t = WORLD.tile;
    const x0 = Math.max(0, Math.floor(cam.x / t) - 1);
    const y0 = Math.max(0, Math.floor(cam.y / t) - 1);
    const x1 = Math.min(g.world.cols - 1, Math.ceil((cam.x + view.w) / t) + 1);
    const y1 = Math.min(g.world.rows - 1, Math.ceil((cam.y + view.h) / t) + 1);
    for (let ty = y0; ty <= y1; ty += 1) {
      for (let tx = x0; tx <= x1; tx += 1) {
        const kind = g.world.at(tx, ty);
        const sx = tx * t - cam.x;
        const sy = ty * t - cam.y;
        drawTile(kind, sx, sy, t, tx, ty, time);
        // A rock still holding a shard glows faintly: the light loop is findable, not a guess.
        if (kind === T.ROCK && g.world.shardTiles && g.world.shardTiles.has(`${tx},${ty}`)) {
          const pulse = 0.55 + 0.45 * Math.sin(time * 2.4 + tx * 1.7 + ty * 0.9);
          const gx = sx + t * 0.5; const gy = sy + t * 0.4;
          const glow = ctx.createRadialGradient(gx, gy, 1, gx, gy, 17);
          glow.addColorStop(0, `rgba(255,200,120,${0.85 * pulse})`);
          glow.addColorStop(0.4, `rgba(255,140,50,${0.42 * pulse})`);
          glow.addColorStop(1, 'rgba(255,120,30,0)');
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(gx, gy, 17, 0, 6.28); ctx.fill();
          ctx.fillStyle = `rgba(255,236,180,${pulse})`;
          ctx.beginPath(); ctx.arc(gx, gy, 3, 0, 6.28); ctx.fill();
        }
      }
    }
  }

  /** Grass / soil ground: bright top lip, shadowed bottom lip, outline, a little texture. */
  function ground(sx, sy, t, tx, ty, time, base, alt, hi, lip, forest) {
    const h = hash2(tx, ty);
    ctx.fillStyle = (tx + ty) % 2 === 0 ? base : alt;
    ctx.fillRect(sx, sy, t, t);
    // Sun-caught top lip and shadowed bottom lip: the tile reads as raised, not painted.
    ctx.fillStyle = hi;
    ctx.globalAlpha = forest ? 0.16 : 0.30;
    ctx.fillRect(sx, sy, t, 3);
    ctx.fillStyle = lip;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(sx, sy + t - 5, t, 5);
    ctx.globalAlpha = 1;
    // Sparse texture: blades on grass, specks on soil.
    if (h > 0.55) {
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      const sway = Math.sin(time * 1.6 + tx * 0.7 + ty * 0.5) * 1.5;
      const bx = sx + t * (0.24 + h * 0.5);
      const by = sy + t * 0.74;
      ctx.beginPath();
      ctx.moveTo(bx + sway, by);
      ctx.lineTo(bx + sway, by - t * 0.18);
      ctx.moveTo(bx + 7 + sway, by - 2);
      ctx.lineTo(bx + 7 + sway, by - t * 0.11);
      ctx.stroke();
    }
    // Tile outline: one dark hairline keeps the grid legible without looking like graph paper.
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, t - 1, t - 1);
  }

  function drawTile(kind, sx, sy, t, tx, ty, time) {
    const h = hash2(tx, ty);
    if (kind === T.WATER) {
      ctx.fillStyle = h > 0.5 ? PALETTE.water : '#2f7fce';
      ctx.fillRect(sx, sy, t, t);
      // Animated shimmer bands drifting across the tile.
      const off = (time * 16 + (tx * 13 + ty * 7)) % t;
      ctx.fillStyle = PALETTE.waterHi;
      ctx.globalAlpha = 0.30;
      ctx.fillRect(sx, sy + off, t, 3);
      ctx.fillRect(sx, sy + ((off + t / 2) % t), t, 2);
      ctx.globalAlpha = 1;
      // Dark shoreline edge + a bright crest so water is unmistakable next to grass.
      ctx.strokeStyle = PALETTE.waterEdge;
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 1, sy + 1, t - 2, t - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(sx + t * 0.3, sy + t * 0.34, 6, 2);
      return;
    }

    if (kind === T.ROCK) {
      // Stone ground: darker than grass, with a bright faceted boulder on top.
      ctx.fillStyle = PALETTE.rockShade;
      ctx.fillRect(sx, sy, t, t);
      ctx.fillStyle = PALETTE.rock;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(sx + 2, sy + 2, t - 4, t - 6);
      ctx.globalAlpha = 1;
      drawRock(sx + t / 2, sy + t / 2, t);
      ctx.strokeStyle = 'rgba(0,0,0,0.34)';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 1, sy + 1, t - 2, t - 2);
      return;
    }

    if (kind === T.FOREST) {
      ground(sx, sy, t, tx, ty, time, PALETTE.forestFloor, PALETTE.forestFloorAlt, PALETTE.grassHi, PALETTE.grassLip, true);
      drawTree(sx + t / 2, sy + t / 2, t);
      return;
    }
    if (kind === T.BERRY) {
      ground(sx, sy, t, tx, ty, time, PALETTE.grass, PALETTE.grassAlt, PALETTE.grassHi, PALETTE.grassLip, false);
      drawBerry(sx + t / 2, sy + t / 2, t);
      return;
    }
    // Open ground: a soil patch here and there so the meadow is not one flat green.
    if (h > 0.88) {
      ground(sx, sy, t, tx, ty, time, PALETTE.soil, PALETTE.soilAlt, PALETTE.soilHi, PALETTE.soilLip, false);
      ctx.fillStyle = 'rgba(255,255,255,0.24)';
      for (let i = 0; i < 3; i += 1) {
        const rx = sx + 8 + hash2(tx + i, ty * 3 + i) * (t - 16);
        const ry = sy + 8 + hash2(tx * 5, ty + i) * (t - 16);
        ctx.fillRect(rx, ry, 3, 3);
      }
    } else {
      ground(sx, sy, t, tx, ty, time, PALETTE.grass, PALETTE.grassAlt, PALETTE.grassHi, PALETTE.grassLip, false);
    }
  }

  function drawTree(cx, cy, t) {
    // Ground shadow, offset down-right, so the canopy sits above the tile.
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath(); ctx.ellipse(cx + 4, cy + t * 0.3, t * 0.34, t * 0.13, 0, 0, 6.28); ctx.fill();
    // Trunk with a dark rim.
    ctx.fillStyle = PALETTE.trunk;
    ctx.strokeStyle = PALETTE.treeRim; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.rect(cx - t * 0.07, cy, t * 0.14, t * 0.3); ctx.fill(); ctx.stroke();
    // Canopy: dark base blob with a rim, then two lit lobes.
    ctx.fillStyle = PALETTE.tree;
    ctx.strokeStyle = PALETTE.treeRim; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy - t * 0.04, t * 0.36, 0, 6.28); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.treeTop;
    ctx.beginPath(); ctx.arc(cx - t * 0.10, cy - t * 0.16, t * 0.22, 0, 6.28); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + t * 0.12, cy - t * 0.08, t * 0.15, 0, 6.28); ctx.fill();
    // Highlight crescent so the crown catches light.
    ctx.strokeStyle = 'rgba(180,255,150,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx - t * 0.05, cy - t * 0.1, t * 0.28, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
  }

  function drawRock(cx, cy, t) {
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath(); ctx.ellipse(cx + 3, cy + t * 0.26, t * 0.33, t * 0.12, 0, 0, 6.28); ctx.fill();
    ctx.fillStyle = PALETTE.rock;
    ctx.strokeStyle = PALETTE.rockEdge; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - t * 0.34, cy + t * 0.2);
    ctx.lineTo(cx - t * 0.17, cy - t * 0.28);
    ctx.lineTo(cx + t * 0.21, cy - t * 0.24);
    ctx.lineTo(cx + t * 0.34, cy + t * 0.18);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Lit facet on top, shaded facet below.
    ctx.fillStyle = PALETTE.rockTop;
    ctx.beginPath();
    ctx.moveTo(cx - t * 0.17, cy - t * 0.28);
    ctx.lineTo(cx + t * 0.21, cy - t * 0.24);
    ctx.lineTo(cx + t * 0.06, cy - t * 0.02);
    ctx.lineTo(cx - t * 0.11, cy - t * 0.04);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(30,36,44,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - t * 0.11, cy - t * 0.04);
    ctx.lineTo(cx + 2, cy + t * 0.14);
    ctx.lineTo(cx + t * 0.14, cy + t * 0.02);
    ctx.stroke();
  }

  function drawBerry(cx, cy, t) {
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.2, t * 0.26, t * 0.09, 0, 0, 6.28); ctx.fill();
    ctx.fillStyle = PALETTE.berryLeaf;
    ctx.strokeStyle = PALETTE.berryRim; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, t * 0.28, 0, 6.28); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.berry;
    ctx.strokeStyle = PALETTE.berryRim; ctx.lineWidth = 2;
    const pts = [[-0.11, -0.03], [0.11, -0.01], [0.01, 0.13], [-0.02, -0.13]];
    for (const [dx, dy] of pts) {
      ctx.beginPath(); ctx.arc(cx + dx * t, cy + dy * t, t * 0.075, 0, 6.28); ctx.fill(); ctx.stroke();
    }
  }

  // ---- entities ------------------------------------------------------------

  function drawBuildings(g, time) {
    for (const b of g.entities.buildings) {
      const sx = b.x - cam.x;
      const sy = b.y - cam.y;
      if (sx < -80 || sy < -80 || sx > view.w + 80 || sy > view.h + 80) continue;
      const hs = WORLD.tile * 0.46;
      if (b.type === 'wall') {
        // Drop shadow, timber face, plank lines and a heavy rim: a wall must read as an object.
        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.fillRect(sx - hs + 5, sy - hs + 6, hs * 2, hs * 2);
        ctx.fillStyle = b.hit > 0 ? '#c98a4e' : PALETTE.wall;
        rrFill(ctx, sx - hs, sy - hs, hs * 2, hs * 2, 5);
        ctx.strokeStyle = PALETTE.wallDark; ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.rect(sx - hs + 1, sy - hs + 1, hs * 2 - 2, hs * 2 - 2);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx - hs + 4, sy); ctx.lineTo(sx + hs - 4, sy);
        ctx.moveTo(sx - hs + 4, sy + hs * 0.55); ctx.lineTo(sx + hs - 4, sy + hs * 0.55);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,220,160,0.28)';
        ctx.fillRect(sx - hs + 4, sy - hs + 4, hs * 2 - 8, 4);
      } else if (b.type === 'torch') {
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.beginPath(); ctx.ellipse(sx, sy + 14, 10, 4, 0, 0, 6.28); ctx.fill();
        ctx.fillStyle = PALETTE.wood; ctx.fillRect(sx - 4, sy - 4, 8, 20);
        ctx.strokeStyle = '#3d2410'; ctx.lineWidth = 2; ctx.strokeRect(sx - 4, sy - 4, 8, 20);
        drawFlame(sx, sy - 14, 13, time + b.flick);
      } else if (b.type === 'campfire') {
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.beginPath(); ctx.ellipse(sx, sy + 12, 22, 8, 0, 0, 6.28); ctx.fill();
        ctx.strokeStyle = PALETTE.wood; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(sx - 16, sy + 10); ctx.lineTo(sx + 16, sy - 2); ctx.moveTo(sx - 16, sy - 2); ctx.lineTo(sx + 16, sy + 10); ctx.stroke();
        ctx.lineCap = 'butt';
        drawFlame(sx, sy - 8, 19, time + b.flick);
      }
    }
  }

  function drawFlame(cx, cy, r, t) {
    const f = 0.86 + 0.14 * Math.sin(t * 9);
    // Soft halo first, so fire is visible from far off in the dark.
    const halo = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 3.1);
    halo.addColorStop(0, 'rgba(255,160,60,0.30)');
    halo.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, r * 3.1, 0, 6.28); ctx.fill();
    ctx.fillStyle = PALETTE.ember;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 1.5 * f);
    ctx.quadraticCurveTo(cx + r, cy - r * 0.1, cx, cy + r * 0.6);
    ctx.quadraticCurveTo(cx - r, cy - r * 0.1, cx, cy - r * 1.5 * f);
    ctx.fill();
    ctx.fillStyle = PALETTE.emberCore;
    ctx.beginPath(); ctx.arc(cx, cy - r * 0.15, r * 0.52 * f, 0, 6.28); ctx.fill();
  }

  function drawEmber(g, time) {
    const sx = g.ember.x - cam.x;
    const sy = g.ember.y - cam.y;
    // Altar: stone plinth with a rim, so the objective is a place, not a dot.
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath(); ctx.ellipse(sx + 4, sy + 26, 44, 14, 0, 0, 6.28); ctx.fill();
    ctx.fillStyle = PALETTE.rock;
    rrFill(ctx, sx - 34, sy + 4, 68, 26, 6);
    ctx.strokeStyle = PALETTE.rockEdge; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sx - 31, sy + 7);
    ctx.lineTo(sx + 31, sy + 7); ctx.lineTo(sx + 31, sy + 27); ctx.lineTo(sx - 31, sy + 27); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = PALETTE.rockTop;
    rrFill(ctx, sx - 27, sy - 1, 54, 10, 4);
    if (g.ember.alive) {
      const scale = 0.6 + 0.4 * (g.ember.fuel / EMBER.maxFuel);
      drawFlame(sx, sy - 8, 26 * scale, time);
      // Floating shards sparkle above the flame.
      ctx.fillStyle = PALETTE.emberCore;
      for (let i = 0; i < 4; i += 1) {
        const a = time * 1.5 + i * 1.7;
        ctx.globalAlpha = 0.55 + 0.3 * Math.sin(a * 3);
        ctx.beginPath();
        ctx.arc(sx + Math.cos(a) * 26, sy - 34 + Math.sin(a) * 10, 2.8, 0, 6.28);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#2b211b';
      ctx.beginPath(); ctx.arc(sx, sy + 2, 10, 0, 6.28); ctx.fill();
      ctx.strokeStyle = '#4a3a30'; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  function drawShades(g, time) {
    for (const s of g.entities.shades) {
      const sx = s.x - cam.x;
      const sy = s.y - cam.y;
      if (sx < -60 || sy < -60 || sx > view.w + 60 || sy > view.h + 60) continue;
      const wob = Math.sin(s.wob) * 3;
      // Shadow on the ground.
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath(); ctx.ellipse(sx, sy + 14, 15, 5, 0, 0, 6.28); ctx.fill();
      // Body: a hooded smear with a bright rim so it stays visible against dark ground.
      ctx.fillStyle = s.hurt > 0 ? '#6a4cff' : PALETTE.shade;
      ctx.strokeStyle = PALETTE.shadeRim; ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 22 + wob);
      ctx.quadraticCurveTo(sx + 19, sy - 6, sx + 14, sy + 15);
      ctx.quadraticCurveTo(sx, sy + 8, sx - 14, sy + 15);
      ctx.quadraticCurveTo(sx - 19, sy - 6, sx, sy - 22 + wob);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Eyes glow, with a halo behind them.
      const glow = ctx.createRadialGradient(sx, sy - 5 + wob, 1, sx, sy - 5 + wob, 14);
      glow.addColorStop(0, 'rgba(255,90,120,0.55)');
      glow.addColorStop(1, 'rgba(255,90,120,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(sx, sy - 5 + wob, 14, 0, 6.28); ctx.fill();
      ctx.fillStyle = PALETTE.shadeEye;
      ctx.beginPath();
      ctx.arc(sx - 5, sy - 5 + wob, 2.6, 0, 6.28);
      ctx.arc(sx + 5, sy - 5 + wob, 2.6, 0, 6.28);
      ctx.fill();
    }
  }

  /** The night-five boss: twice the bulk of a shade, a violet halo, and its health above it. */
  function drawWraith(g, time) {
    const w = g.entities.wraith;
    if (!w) return;
    const sx = w.x - cam.x;
    const sy = w.y - cam.y;
    if (sx < -120 || sy < -120 || sx > view.w + 120 || sy > view.h + 120) return;
    const wob = Math.sin(w.wob) * 4;
    const rise = w.spawn > 0 ? (1 - w.spawn / 1.2) : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0.25, rise);
    // A broad, cold aura so the boss reads at a glance inside the firelight.
    const aura = ctx.createRadialGradient(sx, sy - 10, 8, sx, sy - 10, 74);
    aura.addColorStop(0, 'rgba(160,100,255,0.45)');
    aura.addColorStop(0.6, 'rgba(120,60,220,0.16)');
    aura.addColorStop(1, 'rgba(100,40,200,0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(sx, sy - 10, 74, 0, 6.28); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.36)';
    ctx.beginPath(); ctx.ellipse(sx, sy + 24, 28, 9, 0, 0, 6.28); ctx.fill();
    // Ragged cloak with a torn hem: bigger, darker and more solid than a shade.
    ctx.fillStyle = w.hurt > 0 ? '#9b7bff' : '#1a1029';
    ctx.strokeStyle = '#b48cff'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy - 40 + wob);
    ctx.quadraticCurveTo(sx + 34, sy - 12, sx + 30, sy + 26);
    ctx.lineTo(sx + 20, sy + 16);
    ctx.lineTo(sx + 10, sy + 30);
    ctx.lineTo(sx, sy + 18);
    ctx.lineTo(sx - 10, sy + 31);
    ctx.lineTo(sx - 20, sy + 17);
    ctx.lineTo(sx - 30, sy + 26);
    ctx.quadraticCurveTo(sx - 34, sy - 12, sx, sy - 40 + wob);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Two horn-like wisps and three hot eyes.
    ctx.strokeStyle = '#c9a6ff'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - 22, sy - 30 + wob); ctx.quadraticCurveTo(sx - 34, sy - 46, sx - 24, sy - 56);
    ctx.moveTo(sx + 22, sy - 30 + wob); ctx.quadraticCurveTo(sx + 34, sy - 46, sx + 24, sy - 56);
    ctx.stroke();
    ctx.lineCap = 'butt';
    const glow = ctx.createRadialGradient(sx, sy - 14 + wob, 2, sx, sy - 14 + wob, 26);
    glow.addColorStop(0, 'rgba(255,110,120,0.75)');
    glow.addColorStop(1, 'rgba(255,80,100,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy - 14 + wob, 26, 0, 6.28); ctx.fill();
    ctx.fillStyle = '#ff6a72';
    for (const dx of [-10, 0, 10]) {
      ctx.beginPath(); ctx.arc(sx + dx, sy - 15 + wob - Math.abs(dx) * 0.15, dx === 0 ? 4 : 3, 0, 6.28); ctx.fill();
    }
    // Health pips, so the spear tier's value is visible: 8 hits at tier 1, 4 at tier 2.
    const max = w.maxHealth ?? 8;
    const bw = 7; const gap = 3;
    const total = max * bw + (max - 1) * gap;
    const hx = sx - total / 2; const hy = sy - 70 + wob;
    ctx.fillStyle = 'rgba(6,4,12,0.85)';
    rrFill(ctx, hx - 5, hy - 4, total + 10, 15, 6);
    for (let i = 0; i < max; i += 1) {
      ctx.fillStyle = i < w.health ? '#ff8f6a' : 'rgba(255,143,106,0.18)';
      ctx.fillRect(hx + i * (bw + gap), hy, bw, 7);
    }
    ctx.restore();
  }

  function drawPlayer(g, time) {
    const p = g.player;
    const sx = p.x - cam.x;
    const sy = p.y - cam.y;
    if (p.invulnerable > 0 && Math.floor(time * 20) % 2 === 0) ctx.globalAlpha = 0.55;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath(); ctx.ellipse(sx, sy + 16, 16, 7, 0, 0, 6.28); ctx.fill();
    const bob = p.moving ? Math.sin(p.step) * 2 : 0;
    // Cloak with a heavy outline: the silhouette is the thing the eye finds first.
    ctx.beginPath();
    ctx.moveTo(sx - 13, sy - 4 + bob);
    ctx.quadraticCurveTo(sx - 14, sy + 12 + bob, sx - 10, sy + 18 + bob);
    ctx.quadraticCurveTo(sx, sy + 23 + bob, sx + 10, sy + 18 + bob);
    ctx.quadraticCurveTo(sx + 14, sy + 12 + bob, sx + 13, sy - 4 + bob);
    ctx.quadraticCurveTo(sx + 12, sy - 9 + bob, sx, sy - 9 + bob);
    ctx.quadraticCurveTo(sx - 12, sy - 9 + bob, sx - 13, sy - 4 + bob);
    ctx.closePath();
    ctx.fillStyle = PALETTE.playerCloak;
    ctx.fill();
    ctx.strokeStyle = PALETTE.playerOutline; ctx.lineWidth = 3.5; ctx.stroke();
    // Head, outlined, with a lit face edge.
    ctx.fillStyle = PALETTE.player;
    ctx.beginPath(); ctx.arc(sx, sy - 12 + bob, 10, 0, 6.28); ctx.fill();
    ctx.strokeStyle = PALETTE.playerOutline; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(sx - 3, sy - 15 + bob, 3, 0, 6.28); ctx.fill();
    // Spear, aimed at facing.
    const swing = p.swing > 0 ? (1 - p.swing / PLAYER.attackCooldown) : 0;
    const aim = p.facing + (p.swing > 0 ? (-0.6 + swing * 1.2) : 0);
    const hx = sx + Math.cos(aim) * 10;
    const hy = sy + bob + Math.sin(aim) * 10;
    const tx = sx + Math.cos(aim) * 44;
    const ty = sy + bob + Math.sin(aim) * 44;
    ctx.strokeStyle = '#3b2410'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = PALETTE.wood; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.fillStyle = PALETTE.spear;
    ctx.strokeStyle = '#2a2f38'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx + Math.cos(aim) * 6, ty + Math.sin(aim) * 6);
    ctx.lineTo(tx - Math.cos(aim - 0.4) * 10, ty - Math.sin(aim - 0.4) * 10);
    ctx.lineTo(tx - Math.cos(aim + 0.4) * 10, ty - Math.sin(aim + 0.4) * 10);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Swing arc, drawn only while the spear is moving.
    if (p.swing > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(sx, sy + bob, PLAYER.attackRange * 0.85, aim - 0.9, aim + 0.9);
      ctx.stroke();
    }
    // The white hit flash: the clearest "that landed" read, even at thumbnail size.
    if (p.flash > 0) {
      ctx.globalAlpha = Math.min(0.7, p.flash * 2.6);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 4 + bob, 17, 26, 0, 0, 6.28);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Target tile bracket + the gather progress bar that fills while E is held. */
  function drawTarget(g) {
    if (!g.target) return;
    const x = g.target.tx * WORLD.tile - cam.x;
    const y = g.target.ty * WORLD.tile - cam.y;
    ctx.strokeStyle = g.target.ok ? 'rgba(255,255,255,0.85)' : 'rgba(255,90,90,0.85)';
    ctx.lineWidth = 3;
    const c = 14;
    const x2 = x + WORLD.tile - 4; const y2 = y + WORLD.tile - 4;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + 2 + c); ctx.lineTo(x + 2, y + 2); ctx.lineTo(x + 2 + c, y + 2);
    ctx.moveTo(x2 - c, y + 2); ctx.lineTo(x2, y + 2); ctx.lineTo(x2, y + 2 + c);
    ctx.moveTo(x2, y2 - c); ctx.lineTo(x2, y2); ctx.lineTo(x2 - c, y2);
    ctx.moveTo(x + 2 + c, y2); ctx.lineTo(x + 2, y2); ctx.lineTo(x + 2, y2 - c);
    ctx.stroke();
    if (g.gather && g.gather.progress > 0) {
      const frac = Math.min(1, g.gather.progress / 0.55);
      const bw = WORLD.tile - 12;
      ctx.fillStyle = 'rgba(8,10,16,0.85)';
      ctx.fillRect(x + 6, y - 14, bw, 8);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(x + 6, y - 14, bw * frac, 8);
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 6, y - 14, bw, 8);
    }
  }

  function drawParticles(g) {
    for (const pt of g.entities.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - cam.x - pt.size / 2, pt.y - cam.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }

  /** Short rising "+1 wood" style labels, world anchored, so a still frame shows the reward. */
  function drawFloats(g) {
    if (!g.floats) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 22px ${FONT}`;
    for (const f of g.floats) {
      const a = Math.max(0, Math.min(1, f.life / f.max));
      ctx.globalAlpha = a;
      const x = f.x - cam.x;
      const y = f.y - cam.y - (1 - a) * 34;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  // ---- lighting ------------------------------------------------------------

  // A reusable offscreen canvas for the darkness mask.
  const mask = (typeof OffscreenCanvas !== 'undefined')
    ? new OffscreenCanvas(view.w, view.h)
    : Object.assign(document.createElement('canvas'), { width: view.w, height: view.h });
  const mctx = mask.getContext('2d');

  function drawSkyTint(g) {
    // A soft colour wash that shifts from day blue to dusk orange to night blue.
    const d = g.time.darkness;
    if (d < 0.02) return;
    ctx.globalAlpha = 0.14 * d;
    ctx.fillStyle = g.time.isNight ? '#101a34' : PALETTE.skyDusk;
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.globalAlpha = 1;
  }

  function drawLighting(g) {
    const dark = g.time.darkness; // 0 (full day) .. 1 (deep night)
    if (dark <= 0.02) return;
    // Fill the mask with night, then punch holes for each fire. The ambient stops well short of
    // black so an unlit corner is still readable in a still.
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, view.w, view.h);
    mctx.fillStyle = `rgba(10,13,26,${LIGHT.ambient * dark})`;
    mctx.fillRect(0, 0, view.w, view.h);
    mctx.globalCompositeOperation = 'destination-out';
    const lights = g.lights;
    for (const L of lights) {
      const sx = L.x - cam.x;
      const sy = L.y - cam.y;
      const r = L.radius;
      const grd = mctx.createRadialGradient(sx, sy, r * 0.15, sx, sy, r);
      grd.addColorStop(0, 'rgba(0,0,0,1)');
      grd.addColorStop(0.55, 'rgba(0,0,0,0.82)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      mctx.fillStyle = grd;
      mctx.beginPath(); mctx.arc(sx, sy, r, 0, 6.28); mctx.fill();
    }
    // A small always-on glow around the player so you are never fully blind.
    const px = g.player.x - cam.x; const py = g.player.y - cam.y;
    const pg = mctx.createRadialGradient(px, py, 24, px, py, 150);
    pg.addColorStop(0, 'rgba(0,0,0,0.92)'); pg.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = pg; mctx.beginPath(); mctx.arc(px, py, 150, 0, 6.28); mctx.fill();
    mctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(mask, 0, 0);
    // Pour warmth back into the scene around each fire (additive, never darkening).
    ctx.globalCompositeOperation = 'lighter';
    for (const L of lights) {
      const sx = L.x - cam.x;
      const sy = L.y - cam.y;
      const r = L.radius * 0.95;
      const warm = ctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, r);
      warm.addColorStop(0, `rgba(255,160,70,${LIGHT.warm * dark})`);
      warm.addColorStop(0.5, `rgba(255,120,40,${LIGHT.warm * 0.45 * dark})`);
      warm.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = warm;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.28); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawVignette(g) {
    const a = 0.16 + LIGHT.vignette * g.time.darkness;
    const grd = ctx.createRadialGradient(view.w / 2, view.h / 2, view.h * 0.42, view.w / 2, view.h / 2, view.h * 0.8);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, `rgba(0,0,0,${a})`);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, view.w, view.h);
  }

  // ---- frame ---------------------------------------------------------------

  function draw(g, screen, best) {
    resize();
    const time = g.renderTime;
    // Screen shake offset.
    let ox = 0; let oy = 0;
    if (g.shake > 0) {
      ox = (Math.random() - 0.5) * g.shake;
      oy = (Math.random() - 0.5) * g.shake;
    }
    ctx.save();
    ctx.translate(ox, oy);
    updateCamera(g, g.snapCamera);
    g.snapCamera = false;

    // Sky backdrop (behind everything, in case of gaps).
    ctx.fillStyle = g.time.isNight ? PALETTE.skyNight : PALETTE.skyDay;
    ctx.fillRect(-ox, -oy, view.w, view.h);

    drawTiles(g, time);
    drawBuildings(g, time);
    drawEmber(g, time);
    drawShades(g, time);
    drawWraith(g, time);
    drawPlayer(g, time);
    drawTarget(g);
    drawParticles(g);
    drawFloats(g);
    drawSkyTint(g);
    drawLighting(g);
    drawVignette(g);
    ctx.restore();

    if (screen === SCREEN_PLAY) drawHUD(ctx, g);
    else if (screen === SCREEN_TITLE) { drawHUD(ctx, g); drawTitle(ctx, g, best); }
    else if (screen === SCREEN_PAUSED) { drawHUD(ctx, g); drawPaused(ctx); }
    else if (screen === SCREEN_OVER) drawGameOver(ctx, g);
    else if (screen === SCREEN_WIN) drawWin(ctx, g);
  }

  return { draw, resize };
}
