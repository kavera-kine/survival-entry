// Keyboard and pointer input. Held keys give a movement vector; one-shot presses (pause, mute,
// restart, slot select, attack) are queued as bit flags and taken once by the loop, so a press
// between two frames is never lost and never counted twice. The mouse gives an aim angle and a
// world target tile; the wheel and number keys move the hotbar selection.

export const ACT_PAUSE = 1;
export const ACT_MUTE = 2;
export const ACT_RESTART = 4;
export const ACT_ATTACK = 8;
export const ACT_CONFIRM = 16; // start / resume / restart from a screen
export const ACT_CRAFT = 32; // open / close the Tab crafting panel

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['Escape', 'KeyP']);
const MUTE = new Set(['KeyM']);
const RESTART = new Set(['KeyR']);
const CRAFT = new Set(['Tab']);

export function createInput(canvas) {
  const held = new Set();
  // A key released between two frames is still held for the next read, so a quick tap is never
  // swallowed on a machine drawing only a couple of frames a second.
  const grace = new Set();
  let actions = 0;
  let mouseDown = false;
  // Pointer in canvas pixels; main.js converts to world coordinates each frame.
  let pointer = { x: 0, y: 0, inside: false };
  let wheelDelta = 0;
  let slotRequest = -1;
  // The last pointerdown position, so a panel can hit-test a click without stealing the aim.
  let click = null;

  window.addEventListener('keydown', (event) => {
    const c = event.code;
    if (UP.has(c) || DOWN.has(c) || LEFT.has(c) || RIGHT.has(c)) {
      held.add(c);
      grace.delete(c);
      event.preventDefault();
      return;
    }
    if (c.startsWith('Digit')) {
      const n = Number(c.slice(5));
      if (n >= 1 && n <= 8) { slotRequest = n - 1; event.preventDefault(); }
      return;
    }
    if (CRAFT.has(c)) { actions |= ACT_CRAFT; event.preventDefault(); return; }
    if (event.repeat) return;
    if (CONFIRM.has(c)) { actions |= ACT_CONFIRM | ACT_ATTACK; event.preventDefault(); }
    else if (PAUSE.has(c)) { actions |= ACT_PAUSE; event.preventDefault(); }
    else if (MUTE.has(c)) { actions |= ACT_MUTE; event.preventDefault(); }
    else if (RESTART.has(c)) { actions |= ACT_RESTART; event.preventDefault(); }
  });

  window.addEventListener('keyup', (event) => {
    if (held.delete(event.code)) grace.add(event.code);
  });
  window.addEventListener('blur', () => {
    held.clear();
    grace.clear();
    mouseDown = false;
  });

  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = (event.clientX - rect.left) * (canvas.width / rect.width);
    pointer.y = (event.clientY - rect.top) * (canvas.height / rect.height);
    pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button === 0) {
      mouseDown = true;
      actions |= ACT_ATTACK | ACT_CONFIRM;
      const rect = canvas.getBoundingClientRect();
      click = {
        x: (event.clientX - rect.left) * (canvas.width / rect.width),
        y: (event.clientY - rect.top) * (canvas.height / rect.height),
      };
    }
    event.preventDefault();
  });
  window.addEventListener('pointerup', () => { mouseDown = false; });
  canvas.addEventListener('wheel', (event) => {
    wheelDelta += Math.sign(event.deltaY);
    event.preventDefault();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    /** Movement vector in [-1,1] from the held keys (and keys released since the last read). */
    move() {
      const on = (k) => held.has(k) || grace.has(k);
      const v = {
        x: (on('KeyD') || on('ArrowRight') ? 1 : 0) - (on('KeyA') || on('ArrowLeft') ? 1 : 0),
        y: (on('KeyS') || on('ArrowDown') ? 1 : 0) - (on('KeyW') || on('ArrowUp') ? 1 : 0),
      };
      grace.clear();
      return v;
    },
    pointer() { return pointer; },
    isMouseDown() { return mouseDown; },
    /** The queued one-shot actions since the last call, as ACT_* flags. */
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
    /** Accumulated wheel steps since the last call (positive = scroll down). */
    takeWheel() {
      const w = wheelDelta;
      wheelDelta = 0;
      return w;
    },
    /** A number-key slot request (0-7) since the last call, or -1. */
    takeSlot() {
      const s = slotRequest;
      slotRequest = -1;
      return s;
    },
    /** The last canvas click position (logical pixels) since the last call, or null. */
    takeClick() {
      const c = click;
      click = null;
      return c;
    },
  };
}