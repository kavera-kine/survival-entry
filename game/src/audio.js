// Procedural sound with the Web Audio API: every effect is synthesised, there are no audio files.
// The context is created lazily on the first user gesture (browsers block autoplay), M toggles a
// master mute, and a low night drone fades in after dusk. All calls are no-ops until unlocked.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let drone = null; // { osc, gain } for the night drone

  function unlock() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);
  }

  function now() { return ctx ? ctx.currentTime : 0; }

  /** A short pitched blip with an exponential decay envelope. */
  function blip(freq, dur, type = 'square', vol = 0.3, slideTo = null) {
    if (!ctx || muted) return;
    const t = now();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** A burst of filtered noise for chopping, mining and hits. */
  function noise(dur, vol = 0.3, freq = 1200, q = 0.8) {
    if (!ctx || muted) return;
    const t = now();
    const n = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = freq;
    filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(filt).connect(g).connect(master);
    src.start(t);
  }

  const api = {
    unlock,
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    isMuted() { return muted; },
    chop() { noise(0.16, 0.35, 700, 1.2); blip(180, 0.1, 'sawtooth', 0.12, 90); },
    mine() { noise(0.14, 0.3, 2200, 2.0); blip(320, 0.08, 'square', 0.1, 200); },
    pick() { blip(660, 0.1, 'triangle', 0.22, 990); },
    build() { blip(240, 0.12, 'square', 0.2, 360); noise(0.1, 0.18, 500, 1.0); },
    /** Crafting: a tidy rising arpeggio with a wooden tap, unlike any gather sound. */
    craft() {
      blip(392, 0.1, 'triangle', 0.18);
      setTimeout(() => blip(523, 0.1, 'triangle', 0.18), 70);
      setTimeout(() => blip(784, 0.16, 'triangle', 0.2), 140);
      noise(0.08, 0.12, 900, 1.4);
    },
    /** The Emberwraith: a long descending growl under a breath of noise. */
    wraith() {
      blip(110, 1.25, 'sawtooth', 0.28, 42);
      blip(165, 1.1, 'sine', 0.16, 55);
      noise(0.9, 0.2, 240, 0.7);
    },
    hit() { noise(0.12, 0.4, 1600, 1.4); blip(140, 0.12, 'sawtooth', 0.18, 70); },
    hurt() { blip(200, 0.28, 'sawtooth', 0.3, 80); },
    eat() { blip(520, 0.09, 'triangle', 0.2, 700); },
    feed() { blip(300, 0.2, 'sine', 0.25, 600); },
    win() { blip(523, 0.5, 'triangle', 0.3, 784); setTimeout(() => blip(784, 0.6, 'triangle', 0.3, 1046), 160); },
    lose() { blip(300, 0.7, 'sawtooth', 0.3, 70); },
    /** Fade the night drone in (night=true) or out (night=false). */
    setNight(night) {
      if (!ctx) return;
      if (night && !drone) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 58;
        g.gain.value = 0.0001;
        osc.connect(g).connect(master);
        osc.start();
        drone = { osc, gain: g };
      }
      if (drone) {
        const t = now();
        drone.gain.gain.cancelScheduledValues(t);
        drone.gain.gain.setValueAtTime(drone.gain.gain.value, t);
        drone.gain.gain.linearRampToValueAtTime(night ? 0.16 : 0.0001, t + 2.0);
      }
    },
  };
  return api;
}