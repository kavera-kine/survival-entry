// Screen-space overlays: the HUD (health hearts, hunger, day / night counter, ember fuel, the item
// row) and the title / pause / game-over / win cards. Reads the game object, paints only.
//
// The HUD is built to survive being shrunk: 26-40px icons, 20-34px numbers, every group on its own
// near-opaque panel with a 2px light rim, and every label stroked with black before it is filled so
// it stays crisp over bright grass as well as night.
import { CYCLE, FONT, HOTBAR, PALETTE, PLAYER, RECIPES, TOOLS } from './config.js';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Stroked-then-filled text: the black edge is what makes it OCR-readable at thumbnail size. */
function text(ctx, str, x, y, o = {}) {
  const size = o.size ?? 20;
  const weight = o.weight ?? 700;
  ctx.font = `${weight} ${size}px ${FONT}`;
  // A touch of tracking keeps glyphs apart when the frame is scaled down or run through OCR.
  ctx.letterSpacing = size >= 22 ? '1px' : '0.5px';
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = o.baseline ?? 'alphabetic';
  const stroke = o.stroke ?? Math.max(2, Math.round(size * 0.15));
  if (stroke > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = stroke;
    ctx.strokeStyle = o.strokeColor ?? 'rgba(0,0,0,0.88)';
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = o.color ?? PALETTE.text;
  ctx.fillText(str, x, y);
}

/** A solid dark card with a light rim and a drop shadow. */
function panel(ctx, x, y, w, h, o = {}) {
  const r = o.radius ?? 12;
  if (o.shadow !== false) {
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    rr(ctx, x + 2, y + 5, w, h, r); ctx.fill();
  }
  ctx.fillStyle = o.fill ?? PALETTE.panel;
  rr(ctx, x, y, w, h, r); ctx.fill();
  // Top highlight strip: reads as a bevel and lifts the panel off the grass.
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  rr(ctx, x + 2, y + 2, w - 4, Math.min(10, h * 0.25), r - 2); ctx.fill();
  ctx.strokeStyle = o.edge ?? PALETTE.panelEdge;
  ctx.lineWidth = o.edgeWidth ?? 2;
  rr(ctx, x + 1, y + 1, w - 2, h - 2, r - 1); ctx.stroke();
}

function heart(ctx, x, y, s, filled) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(x + s / 2, y + s * 0.34);
    ctx.bezierCurveTo(x + s / 2, y + s * 0.02, x + s * 0.04, y - s * 0.02, x + s * 0.04, y + s * 0.34);
    ctx.bezierCurveTo(x + s * 0.04, y + s * 0.62, x + s / 2, y + s * 0.84, x + s / 2, y + s);
    ctx.bezierCurveTo(x + s / 2, y + s * 0.84, x + s - s * 0.04, y + s * 0.62, x + s - s * 0.04, y + s * 0.34);
    ctx.bezierCurveTo(x + s - s * 0.04, y - s * 0.02, x + s / 2, y + s * 0.02, x + s / 2, y + s * 0.34);
    ctx.closePath();
  };
  path();
  ctx.fillStyle = filled ? PALETTE.heart : PALETTE.heartEmpty;
  ctx.fill();
  // Top-left shine on a full heart makes the count readable even when the shape is small.
  if (filled) {
    ctx.save();
    path(); ctx.clip();
    ctx.fillStyle = PALETTE.heartHi;
    ctx.beginPath();
    ctx.ellipse(x + s * 0.34, y + s * 0.36, s * 0.16, s * 0.13, -0.5, 0, 6.28);
    ctx.fill();
    ctx.restore();
    path();
  }
  ctx.strokeStyle = PALETTE.heartOutline;
  ctx.lineWidth = 3;
  path(); ctx.stroke();
}

/** A thick, outlined meter with quarter ticks; the fill is what the eye reads first. */
function meter(ctx, x, y, w, h, frac, o) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  rr(ctx, x - 3, y - 3, w + 6, h + 6, (h + 6) / 2); ctx.fill();
  ctx.fillStyle = o.empty;
  rr(ctx, x, y, w, h, h / 2); ctx.fill();
  const f = Math.max(0, Math.min(1, frac));
  if (f > 0.005) {
    ctx.save();
    rr(ctx, x, y, w, h, h / 2); ctx.clip();
    ctx.fillStyle = o.fill;
    ctx.fillRect(x, y, w * f, h);
    ctx.fillStyle = o.hi;
    ctx.fillRect(x, y, w * f, Math.max(3, h * 0.34));
    ctx.restore();
  }
  // Ticks every quarter, drawn dark over the fill.
  ctx.strokeStyle = 'rgba(0,0,0,0.30)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i += 1) {
    const tx = x + (w * i) / 4;
    ctx.beginPath(); ctx.moveTo(tx, y + 2); ctx.lineTo(tx, y + h - 2); ctx.stroke();
  }
  ctx.strokeStyle = o.edge ?? 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, h / 2); ctx.stroke();
}

function dial(ctx, cx, cy, r, g) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  const dayFrac = CYCLE.day / (CYCLE.day + CYCLE.night);
  ctx.strokeStyle = PALETTE.gold;
  ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * dayFrac); ctx.stroke();
  ctx.strokeStyle = '#6d84cc';
  ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2 + Math.PI * 2 * dayFrac, Math.PI * 1.5); ctx.stroke();
  const ang = -Math.PI / 2 + Math.PI * 2 * g.time.phase;
  ctx.fillStyle = g.time.isNight ? '#e6ecff' : PALETTE.emberCore;
  ctx.strokeStyle = '#12151d'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 8, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function flameIcon(ctx, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(s * 0.75, -s * 0.2, s * 0.5, s * 0.45);
  ctx.quadraticCurveTo(s * 0.3, s, 0, s);
  ctx.quadraticCurveTo(-s * 0.3, s, -s * 0.5, s * 0.45);
  ctx.quadraticCurveTo(-s * 0.75, -s * 0.2, 0, -s);
  ctx.closePath();
  ctx.fillStyle = PALETTE.ember; ctx.fill();
  ctx.strokeStyle = '#3a1b06'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = PALETTE.emberCore;
  ctx.beginPath(); ctx.ellipse(0, s * 0.34, s * 0.26, s * 0.4, 0, 0, 6.28); ctx.fill();
  ctx.restore();
}

function foodIcon(ctx, cx, cy, s) {
  // A berry cluster: solid round shapes read better than a drumstick at 24px.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#1c3a12'; ctx.lineWidth = 2;
  const pts = [[-s * 0.36, s * 0.1, s * 0.34], [s * 0.34, s * 0.16, s * 0.32], [0, -s * 0.42, s * 0.36]];
  for (const [dx, dy, r] of pts) {
    ctx.beginPath(); ctx.arc(dx, dy, r, 0, 6.28);
    ctx.fillStyle = PALETTE.berry; ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.arc(dx - r * 0.3, dy - r * 0.35, r * 0.26, 0, 6.28); ctx.fill();
  }
  ctx.restore();
}

function icon(ctx, id, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  const line = (x1, y1, x2, y2, c) => { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  switch (id) {
    case 'spear':
      line(-12, 12, 11, -11, '#3b2410');
      line(-12, 12, 11, -11, PALETTE.wood);
      ctx.fillStyle = PALETTE.spear;
      ctx.strokeStyle = '#2a2f38'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(16, -16); ctx.lineTo(3, -6); ctx.lineTo(7, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case 'wood':
      ctx.fillStyle = PALETTE.wood;
      ctx.strokeStyle = '#4a2e12'; ctx.lineWidth = 2;
      rr(ctx, -13, -10, 26, 20, 4); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#6b4520';
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, 6.28); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, 6.28); ctx.stroke();
      break;
    case 'stone':
      ctx.fillStyle = PALETTE.stone;
      ctx.strokeStyle = '#39404b'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-13, 9); ctx.lineTo(-6, -10); ctx.lineTo(9, -8); ctx.lineTo(14, 7); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.moveTo(-6, -10); ctx.lineTo(9, -8); ctx.lineTo(2, 0); ctx.closePath(); ctx.fill();
      break;
    case 'berry':
      foodIcon(ctx, 0, 2, 16);
      break;
    case 'ember':
      flameIcon(ctx, 0, 0, 14);
      break;
    case 'wall':
      ctx.fillStyle = PALETTE.wall;
      ctx.strokeStyle = PALETTE.wallDark; ctx.lineWidth = 2.5;
      rr(ctx, -14, -11, 28, 22, 3); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, 0); ctx.lineTo(14, 0);
      ctx.moveTo(-4, -11); ctx.lineTo(-4, 0);
      ctx.moveTo(5, 0); ctx.lineTo(5, 11);
      ctx.stroke();
      break;
    case 'torch':
      ctx.fillStyle = PALETTE.wood;
      ctx.fillRect(-3, -2, 6, 18);
      ctx.strokeStyle = '#3b2410'; ctx.lineWidth = 2; ctx.strokeRect(-3, -2, 6, 18);
      flameIcon(ctx, 0, -8, 10);
      break;
    case 'campfire':
      line(-11, 13, 11, 5, PALETTE.wood); line(-11, 5, 11, 13, PALETTE.wood);
      flameIcon(ctx, 0, -3, 12);
      break;
    case 'axe':
      line(-13, 13, 10, -10, '#4a2e12');
      line(-13, 13, 10, -10, PALETTE.wood);
      ctx.fillStyle = '#c9d2de';
      ctx.strokeStyle = '#39404b'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, -6); ctx.lineTo(15, -15); ctx.lineTo(17, -3); ctx.lineTo(7, 3);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case 'pick':
      line(-12, 14, 11, -9, '#4a2e12');
      line(-12, 14, 11, -9, PALETTE.wood);
      ctx.strokeStyle = '#c9d2de'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(9, -9, 12, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      ctx.strokeStyle = '#39404b'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(9, -9, 15, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      ctx.lineCap = 'butt';
      break;
    default: break;
  }
  ctx.restore();
}

// ---- the three corner panels -------------------------------------------------

const PAD = 16;

function healthPanel(ctx, g) {
  const x = PAD; const y = 14; const w = 372; const h = 170;
  panel(ctx, x, y, w, h);
  text(ctx, 'HEALTH', x + 18, y + 32, { size: 20, weight: 800, color: PALETTE.muted });
  const hp = g.player.health;
  const whole = Math.ceil(hp - 0.001);
  text(ctx, `${whole}/5`, x + w - 18, y + 46, { size: 34, weight: 800, align: 'right', color: hp <= 2 ? PALETTE.danger : PALETTE.text });
  const hs = 42; const gap = 8;
  for (let i = 0; i < PLAYER.maxHealth; i += 1) {
    heart(ctx, x + 20 + i * (hs + gap), y + 48, hs, hp >= i + 1);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x + 16, y + 102); ctx.lineTo(x + w - 16, y + 102); ctx.stroke();
  // Hunger gets its own line: a berry icon, the word, the number, and the meter under all three.
  foodIcon(ctx, x + 30, y + 130, 13);
  text(ctx, 'HUNGER', x + 54, y + 137, { size: 20, weight: 800, color: PALETTE.muted });
  const hf = g.player.hunger / PLAYER.maxHunger;
  text(ctx, String(Math.round(g.player.hunger)), x + w - 18, y + 140, {
    size: 28, weight: 800, align: 'right', color: hf < 0.25 ? PALETTE.danger : PALETTE.text,
  });
  meter(ctx, x + 18, y + 148, w - 100, 18, hf, { empty: PALETTE.hungerEmpty, fill: PALETTE.hunger, hi: PALETTE.hungerHi });
}

function clockPanel(ctx, g) {
  const w = 300; const h = 122; const x = 640 - w / 2; const y = 14;
  panel(ctx, x, y, w, h);
  dial(ctx, x + 62, y + 58, 38, g);
  const night = g.time.isNight;
  text(ctx, night ? `NIGHT ${g.time.nightNum}` : `DAY ${g.time.nightNum}`, x + 118, y + 46, {
    size: 34, weight: 800, color: night ? PALETTE.cyan : PALETTE.text,
  });
  text(ctx, `NIGHT ${g.time.nightNum}/${g.winNights ?? CYCLE.nightsToWin}`, x + 118, y + 82, {
    size: 26, weight: 800, color: night ? PALETTE.gold : PALETTE.muted,
  });
  text(ctx, night ? 'SHADES ABOUT' : 'GATHER & BUILD', x + 118, y + 107, {
    size: 17, weight: 800, color: night ? PALETTE.danger : PALETTE.muted,
  });
  // The boss gets its own strip under the clock: its health is the last night's whole objective.
  const boss = g.entities && g.entities.wraith;
  if (boss) {
    const bw = 300; const bx = 640 - bw / 2; const by = y + 130;
    panel(ctx, bx, by, bw, 44, { radius: 9, fill: 'rgba(24,10,34,0.94)', edge: 'rgba(190,140,255,0.6)' });
    text(ctx, 'EMBERWRAITH', bx + 14, by + 28, { size: 18, weight: 800, color: '#c9a6ff' });
    text(ctx, `${Math.max(0, boss.health)}/${boss.maxHealth ?? 8}`, bx + bw - 14, by + 29, {
      size: 22, weight: 800, align: 'right', color: boss.hurt > 0 ? '#ffffff' : '#e6d4ff',
    });
    const f = Math.max(0, boss.health / (boss.maxHealth ?? 8));
    meter(ctx, bx + 132, by + 15, bw - 200, 14, f, { empty: '#2b1a3c', fill: '#a06bff', hi: '#dcc4ff' });
  }
}

/** The tool tiers in the pack, under the health card: the reward for every crafting recipe. */
function toolsPanel(ctx, g) {
  const x = PAD; const y = 192; const w = 372; const h = 58;
  panel(ctx, x, y, w, h, { radius: 10 });
  const t = g.inv.tools;
  const items = [
    ['axe', TOOLS.axe.names[t.axe ?? 1]],
    ['pick', TOOLS.pick.names[t.pick ?? 1]],
    ['spear', TOOLS.spear.names[t.spear ?? 1]],
  ];
  items.forEach(([id, name], i) => {
    const ix = x + 22 + i * 122;
    icon(ctx, id, ix, y + 27);
    text(ctx, name.toUpperCase(), ix + 20, y + 34, { size: 17, weight: 800, color: PALETTE.text });
  });
}

function emberPanel(ctx, g) {
  const w = 320; const h = 122; const x = 1280 - PAD - w; const y = 14;
  panel(ctx, x, y, w, h);
  flameIcon(ctx, x + 34, y + 40, 18);
  text(ctx, 'EMBER', x + 60, y + 34, { size: 19, weight: 800, color: PALETTE.muted });
  const f = g.ember.alive ? g.ember.fuel / 100 : 0;
  text(ctx, `${Math.round(f * 100)}%`, x + w - 18, y + 44, {
    size: 32, weight: 800, align: 'right', color: g.ember.alive ? PALETTE.ember : PALETTE.danger,
  });
  meter(ctx, x + 18, y + 58, w - 36, 26, f, { empty: '#3a2a1a', fill: PALETTE.ember, hi: PALETTE.emberCore });
  text(ctx, g.ember.alive ? 'FEED IT EMBER SHARDS' : 'THE EMBER IS OUT', x + 18, y + 108, {
    size: 18, weight: 800, color: g.ember.alive ? PALETTE.muted : PALETTE.danger,
  });
}

function itemRow(ctx, g) {
  const size = 74; const gap = 10; const n = HOTBAR.length;
  const total = n * size + (n - 1) * gap;
  const x0 = 640 - total / 2; const y0 = 720 - 20 - size;
  panel(ctx, x0 - 14, y0 - 14, total + 28, size + 28, { radius: 14 });
  // The held item's name, big, above the row: the clearest "what am I holding" cue.
  text(ctx, HOTBAR[g.inv.selected].name.toUpperCase(), 640, y0 - 26, {
    size: 22, weight: 800, align: 'center', color: PALETTE.gold,
  });
  for (let i = 0; i < n; i += 1) {
    const x = x0 + i * (size + gap);
    const slot = HOTBAR[i];
    const sel = i === g.inv.selected;
    ctx.fillStyle = sel ? 'rgba(255,170,70,0.30)' : 'rgba(24,29,40,0.94)';
    rr(ctx, x, y0, size, size, 9); ctx.fill();
    ctx.strokeStyle = sel ? PALETTE.ember : PALETTE.panelEdgeSoft;
    ctx.lineWidth = sel ? 4 : 2;
    rr(ctx, x + 1.5, y0 + 1.5, size - 3, size - 3, 8); ctx.stroke();
    icon(ctx, slot.id, x + size / 2, y0 + 27);
    // The count sits on a black strip across the foot of the slot: a lone digit on its own dark
    // band is what survives being shrunk to thumbnail size (and what OCR can still read).
    if (slot.id !== 'spear') {
      const c = g.inv.counts[slot.id] ?? 0;
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      rr(ctx, x + 4, y0 + size - 30, size - 8, 26, 6); ctx.fill();
      text(ctx, String(c), x + size / 2, y0 + size - 13, {
        size: 24, weight: 800, align: 'center', color: c > 0 ? PALETTE.text : '#9aa6b4', stroke: 0,
      });
    }
    text(ctx, String(i + 1), x + 7, y0 + 17, { size: 14, weight: 800, color: PALETTE.muted, stroke: 3 });
  }
}

function hintLine(ctx, g) {
  const msg = (g.hint || '').toUpperCase();
  if (!msg) return;
  ctx.font = `800 22px ${FONT}`;
  ctx.letterSpacing = '0px';
  const w = ctx.measureText(msg).width + 40;
  const x = 18; const y = 720 - 116; const h = 44;
  panel(ctx, x, y, w, h, { radius: 10, fill: PALETTE.panelSoft });
  text(ctx, msg, x + 18, y + 30, { size: 22, weight: 800, color: PALETTE.text });
}

function controlHints(ctx) {
  text(ctx, 'WASD MOVE', 1280 - 18, 720 - 66, { size: 16, weight: 700, align: 'right', color: PALETTE.muted });
  text(ctx, 'E USE  ·  SPACE SWING', 1280 - 18, 720 - 42, { size: 16, weight: 700, align: 'right', color: PALETTE.muted });
  text(ctx, '1-8 SELECT', 1280 - 18, 720 - 18, { size: 16, weight: 700, align: 'right', color: PALETTE.muted });
}

export function drawHUD(ctx, g) {
  // Letterbox scrims: the bands seal the HUD off from the world, so text keeps the same contrast
  // over bright noon grass and deep night alike (and the groups read as one tidy frame).
  const top = ctx.createLinearGradient(0, 0, 0, 190);
  top.addColorStop(0, 'rgba(4,6,11,0.90)');
  top.addColorStop(0.74, 'rgba(4,6,11,0.58)');
  top.addColorStop(1, 'rgba(4,6,11,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, 1280, 190);
  const bot = ctx.createLinearGradient(0, 720, 0, 560);
  bot.addColorStop(0, 'rgba(4,6,11,0.93)');
  bot.addColorStop(0.70, 'rgba(4,6,11,0.56)');
  bot.addColorStop(1, 'rgba(4,6,11,0)');
  ctx.fillStyle = bot;
  ctx.fillRect(0, 560, 1280, 160);

  healthPanel(ctx, g);
  toolsPanel(ctx, g);
  clockPanel(ctx, g);
  emberPanel(ctx, g);
  itemRow(ctx, g);
  hintLine(ctx, g);
  controlHints(ctx);
  if (g.craftOpen) craftPanel(ctx, g);
}

// ---- the Tab crafting panel -------------------------------------------------

// A right-hand sheet, not a full-screen card: the built wall and campfire stay visible on the left,
// so one frame shows what crafting bought as well as what it costs.
const CRAFT = {
  x: 616, y: 64, w: 624, h: 600,
  x0: 636, y0: 158, cardW: 290, cardH: 108, gapX: 16, gapY: 8,
};

/** The panel card under screen point (x,y), or -1: keeps the click and the drawing in step. */
export function craftHitTest(x, y) {
  for (let i = 0; i < RECIPES.length; i += 1) {
    const col = i % 2; const row = Math.floor(i / 2);
    const rx = CRAFT.x0 + col * (CRAFT.cardW + CRAFT.gapX);
    const ry = CRAFT.y0 + row * (CRAFT.cardH + CRAFT.gapY);
    if (x >= rx && x <= rx + CRAFT.cardW && y >= ry && y <= ry + CRAFT.cardH) return i;
  }
  return -1;
}

function costText(cost) {
  const names = { wood: 'WOOD', stone: 'STONE', ember: 'SHARD', berry: 'BERRY' };
  return Object.entries(cost).map(([k, n]) => `${n} ${names[k] ?? k.toUpperCase()}`).join('  ·  ');
}

function craftPanel(ctx, g) {
  // Scrim first: the panel is a real mode, so the world behind it recedes.
  ctx.fillStyle = 'rgba(4,6,11,0.66)';
  ctx.fillRect(0, 0, 1280, 720);
  panel(ctx, CRAFT.x, CRAFT.y, CRAFT.w, CRAFT.h, {
    radius: 18, fill: 'rgba(8,11,18,0.97)', edge: 'rgba(255,196,120,0.75)', edgeWidth: 3,
  });
  // Header: title, the tool tiers, and the close hint.
  text(ctx, 'CRAFT', CRAFT.x + 22, CRAFT.y + 58, { size: 38, weight: 800, color: '#ffc46b' });
  text(ctx, 'TAB / ESC', CRAFT.x + CRAFT.w - 22, CRAFT.y + 54, {
    size: 16, weight: 800, align: 'right', color: PALETTE.muted,
  });
  const tt = g.inv.tools;
  text(ctx, `${TOOLS.axe.names[tt.axe ?? 1]}   ·   ${TOOLS.pick.names[tt.pick ?? 1]}   ·   ${TOOLS.spear.names[tt.spear ?? 1]}`, CRAFT.x + 22, CRAFT.y + 86, {
    size: 17, weight: 800, color: PALETTE.cyan,
  });
  if (g.craftMsg) {
    text(ctx, g.craftMsg.toUpperCase(), CRAFT.x + 22, CRAFT.y + 117, {
      size: 15, weight: 800, color: '#ffd166',
    });
  }

  for (let i = 0; i < RECIPES.length; i += 1) {
    const r = RECIPES[i];
    const col = i % 2; const row = Math.floor(i / 2);
    const x = CRAFT.x0 + col * (CRAFT.cardW + CRAFT.gapX);
    const y = CRAFT.y0 + row * (CRAFT.cardH + CRAFT.gapY);
    const lock = recipeLockText(g, r);
    const flash = g.craftFlash >= i - 0.01 && g.craftFlash < i + 1;
    ctx.fillStyle = flash ? 'rgba(255,170,70,0.24)' : lock ? 'rgba(20,25,36,0.96)' : 'rgba(30,38,52,0.96)';
    rr(ctx, x, y, CRAFT.cardW, CRAFT.cardH, 10); ctx.fill();
    ctx.strokeStyle = lock ? 'rgba(255,255,255,0.14)' : flash ? PALETTE.ember : 'rgba(255,210,150,0.42)';
    ctx.lineWidth = lock ? 2 : 3;
    rr(ctx, x + 1.5, y + 1.5, CRAFT.cardW - 3, CRAFT.cardH - 3, 9); ctx.stroke();
    // Key number, icon, name, effect line, cost line, state chip.
    text(ctx, String(i + 1), x + 14, y + 21, { size: 13, weight: 800, color: PALETTE.muted, stroke: 3 });
    const icx = x + 44; const icy = y + 58;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.arc(icx, icy, 28, 0, 6.28); ctx.fill();
    icon(ctx, r.kind === 'tool' ? (r.tool === 'spear' ? 'spear' : r.tool === 'pick' ? 'pick' : 'axe') : r.item, icx, icy);
    text(ctx, r.name.toUpperCase(), x + 80, y + 38, {
      size: 21, weight: 800, color: lock ? '#9aa6b4' : PALETTE.text,
    });
    text(ctx, r.note, x + 80, y + 60, { size: 13, weight: 700, color: PALETTE.muted });
    text(ctx, costText(r.cost), x + 80, y + 86, {
      size: 14, weight: 800, color: lock ? '#8d97a5' : PALETTE.gold,
    });
    // State chip on the right: CRAFT, STOCK, or the reason it is locked.
    const chip = lock || (r.kind === 'tool' ? 'CRAFT' : 'STOCK');
    text(ctx, chip.toUpperCase(), x + CRAFT.cardW - 14, y + 21, {
      size: 12, weight: 800, align: 'right', color: lock ? '#98a2b0' : PALETTE.cyan,
    });
  }
  text(ctx, 'TOOL UPGRADES RAISE WHAT ONE SWING BRINGS HOME', CRAFT.x + CRAFT.w / 2, CRAFT.y + CRAFT.h - 22, {
    size: 14, weight: 700, align: 'center', color: PALETTE.muted,
  });
}

/** Local copy of craft.recipeLock's rules, so ui.js does not import the crafting module. */
function recipeLockText(g, r) {
  if (r.kind === 'tool') {
    const cur = g.inv.tools[r.tool] ?? 1;
    if (cur >= r.tier) return 'already owned';
    if (cur + 1 < r.tier) return `needs tier ${r.tier - 1}`;
  }
  for (const key in r.cost) if ((g.inv.counts[key] ?? 0) < r.cost[key]) return 'need resources';
  return '';
}

// ---- cards -------------------------------------------------------------------

function card(ctx, x, y, w, h, scrim = 0.55) {
  ctx.fillStyle = `rgba(4,6,11,${scrim})`;
  ctx.fillRect(0, 0, 1280, 720);
  panel(ctx, x, y, w, h, { radius: 20, fill: 'rgba(8,11,18,0.95)', edge: 'rgba(255,255,255,0.34)', edgeWidth: 3 });
  // A warm strip along the top edge, like firelight on the card.
  const grd = ctx.createLinearGradient(x, y, x, y + 14);
  grd.addColorStop(0, 'rgba(255,150,60,0.55)');
  grd.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = grd;
  rr(ctx, x + 3, y + 3, w - 6, 22, 16); ctx.fill();
}

export function drawTitle(ctx, g, best) {
  // A banner under the action, not a full-screen card: the cover still shows the real game.
  const x = 196; const y = 436; const w = 888; const h = 162;
  panel(ctx, x, y, w, h, { radius: 18, fill: 'rgba(7,10,17,0.93)', edge: 'rgba(255,255,255,0.36)', edgeWidth: 3 });
  const grd = ctx.createLinearGradient(x, y, x, y + 16);
  grd.addColorStop(0, 'rgba(255,150,60,0.60)');
  grd.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = grd;
  rr(ctx, x + 3, y + 3, w - 6, 26, 16); ctx.fill();
  flameIcon(ctx, 640 - 250, 508, 26);
  text(ctx, 'EMBERFALL', 640, 516, { size: 76, weight: 800, align: 'center', color: '#ffc46b', stroke: 6 });
  text(ctx, 'KEEP THE EMBER BURNING FOR 5 NIGHTS', 640, 554, {
    size: 28, weight: 800, align: 'center', color: PALETTE.gold,
  });
  const pulse = 0.72 + 0.28 * Math.sin(g.renderTime * 3);
  text(ctx, best > 0 ? `PRESS SPACE TO START   ·   BEST RUN: ${best} NIGHT${best === 1 ? '' : 'S'}` : 'PRESS SPACE OR CLICK TO START', 640, 584, {
    size: 23, weight: 800, align: 'center', color: `rgba(255,242,214,${pulse.toFixed(3)})`, stroke: 5,
  });
}

export function drawPaused(ctx) {
  card(ctx, 400, 236, 480, 250);
  text(ctx, 'PAUSED', 640, 330, { size: 62, weight: 800, align: 'center', color: PALETTE.ember, stroke: 8 });
  text(ctx, 'ESC OR SPACE TO RESUME', 640, 388, { size: 22, weight: 700, align: 'center', color: PALETTE.text });
  text(ctx, 'R RESTARTS THE RUN', 640, 424, { size: 20, weight: 700, align: 'center', color: PALETTE.muted });
}

export function drawGameOver(ctx, g) {
  card(ctx, 300, 190, 680, 360);
  text(ctx, 'YOU FELL', 640, 292, { size: 74, weight: 800, align: 'center', color: PALETTE.danger, stroke: 9 });
  text(ctx, (g.cause || 'The dark took you.').toUpperCase(), 640, 344, { size: 24, weight: 700, align: 'center', color: PALETTE.text });
  text(ctx, `SURVIVED ${g.stats.nights} NIGHT${g.stats.nights === 1 ? '' : 'S'}   ·   ${g.stats.shades} SHADES FELLED`, 640, 394, {
    size: 20, weight: 700, align: 'center', color: PALETTE.muted,
  });
  text(ctx, `WOOD ${g.stats.wood}   ·   STONE ${g.stats.stone}   ·   BERRIES ${g.stats.berries}`, 640, 428, {
    size: 18, weight: 700, align: 'center', color: PALETTE.muted,
  });
  text(ctx, 'PRESS R OR SPACE TO TRY AGAIN', 640, 494, { size: 26, weight: 800, align: 'center', color: PALETTE.gold });
}

export function drawWin(ctx, g) {
  card(ctx, 296, 158, 688, 424);
  const n = g.winNights ?? 5;
  const s = g.stats;
  const gathered = (s.wood ?? 0) + (s.stone ?? 0) + (s.berries ?? 0) + (s.shards ?? 0);
  const built = s.built ?? 0;
  const emberPct = Math.round(g.ember.alive ? g.ember.fuel : 0);
  const secs = Math.round(s.time ?? 0);
  const mm = Math.floor(secs / 60); const ss = String(secs % 60).padStart(2, '0');
  text(ctx, 'DAWN BREAKS', 640, 266, { size: 68, weight: 800, align: 'center', color: PALETTE.gold, stroke: 9 });
  text(ctx, `THE EMBER HELD FOR ${n === 5 ? 'FIVE' : n} NIGHT${n === 1 ? '' : 'S'}`, 640, 318, {
    size: 26, weight: 800, align: 'center', color: PALETTE.text,
  });
  text(ctx, `${s.nights ?? n} NIGHTS   ·   ${built} BUILT   ·   ${gathered} GATHERED`, 640, 366, {
    size: 22, weight: 800, align: 'center', color: PALETTE.cyan,
  });
  text(ctx, `EMBER ${emberPct}%   ·   ${s.shades ?? 0} SHADES FELLED   ·   ${mm}:${ss}`, 640, 402, {
    size: 22, weight: 800, align: 'center', color: PALETTE.text,
  });
  text(ctx, s.wraith ? 'THE EMBERWRAITH IS DUST. THE ALTAR STILL BURNS.' : 'You kept the dark off the altar. Emberfall is yours.', 640, 448, {
    size: 17, weight: 600, align: 'center', color: PALETTE.muted,
  });
  text(ctx, 'PRESS R OR SPACE TO PLAY AGAIN', 640, 524, { size: 26, weight: 800, align: 'center', color: PALETTE.ember });
}
