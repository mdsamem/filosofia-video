// Música de fondo tranquila, generada en el navegador (Web Audio). Es original y gratuita:
// no se descarga de ningún lado, así que no hay derechos de autor ni reclamos en YouTube.
// Cada estilo usa una semilla fija: suena igual cada vez que se genera.

const SR = 48000;

export const MUSIC_PRESETS = [
  { id: "contemplativa", name: "Contemplativa", desc: "Acordes suaves y lentos, como un amanecer." },
  { id: "piano", name: "Piano en la niebla", desc: "Notas de piano sueltas sobre un fondo cálido." },
  { id: "cosmos", name: "Cosmos", desc: "Ambiente espacial, profundo y misterioso." },
  { id: "melancolia", name: "Melancolía", desc: "Cuerdas en tono menor, reflexivas." },
  { id: "monasterio", name: "Monasterio", desc: "Bordón grave y coro lejano, meditativo." },
];

const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Reverberación sintética: ruido con caída exponencial. */
function reverb(ctx, seconds = 3.2, decay = 2.6) {
  const len = Math.floor(seconds * ctx.sampleRate);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  const r = rng(7);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * (1 - i / len) ** decay;
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  return conv;
}

/** Nota de "pad": varias ondas desafinadas, filtro y envolvente lenta. */
function pad(ctx, out, freq, t, dur, { type = "sawtooth", gain = 0.05, cutoff = 900, attack = 2.5, release = 3, detune = 9 } = {}) {
  const g = ctx.createGain();
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = cutoff;
  f.Q.value = 0.4;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.setValueAtTime(gain, t + Math.max(attack, dur - release));
  g.gain.linearRampToValueAtTime(0, t + dur);
  f.connect(g).connect(out);
  for (const d of [-detune, 0, detune]) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = d;
    o.connect(f);
    o.start(t);
    o.stop(t + dur + 0.1);
  }
}

/** Nota tipo piano: armónicos con caída exponencial. */
function pluck(ctx, out, freq, t, { gain = 0.08, decay = 3.2 } = {}) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  g.connect(out);
  [[1, 1], [2, 0.35], [3, 0.12], [4, 0.05]].forEach(([h, a]) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = freq * h;
    const og = ctx.createGain();
    og.gain.value = a;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + decay + 0.1);
  });
}

function drone(ctx, out, freq, t0, t1, { type = "sine", gain = 0.05, lfo = 0.05 } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 4);
  g.gain.setValueAtTime(gain, Math.max(t0 + 4, t1 - 4));
  g.gain.linearRampToValueAtTime(0, t1);
  const l = ctx.createOscillator();
  l.frequency.value = lfo;
  const lg = ctx.createGain();
  lg.gain.value = gain * 0.4;
  l.connect(lg).connect(g.gain);
  o.connect(g).connect(out);
  o.start(t0);
  l.start(t0);
  o.stop(t1);
  l.stop(t1);
}

const PROGRESSIONS = {
  contemplativa: [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67]], // Am F C G
  melancolia: [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]], // Dm Bb F C
  piano: [[45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 52, 55, 59]], // Am F G Em
};

const BUILDERS = {
  contemplativa(ctx, out, total) {
    const len = 8;
    for (let t = 0, i = 0; t < total; t += len, i++) {
      for (const n of PROGRESSIONS.contemplativa[i % 4]) pad(ctx, out, midi(n), t, len + 2.5, { gain: 0.028, cutoff: 1100 });
      pad(ctx, out, midi(PROGRESSIONS.contemplativa[i % 4][0] - 12), t, len + 2.5, { type: "sine", gain: 0.08, cutoff: 400, detune: 0 });
    }
  },
  piano(ctx, out, total) {
    const r = rng(11);
    const len = 8;
    for (let t = 0, i = 0; t < total; t += len, i++) {
      const chord = PROGRESSIONS.piano[i % 4];
      pad(ctx, out, midi(chord[0]), t, len + 2, { type: "triangle", gain: 0.05, cutoff: 600, detune: 4 });
      const notes = [...chord.slice(1).map((n) => n + 12), chord[1] + 24];
      for (let k = 0; k < 4; k++) if (r() < 0.8) pluck(ctx, out, midi(notes[Math.floor(r() * notes.length)]), t + k * 2 + r() * 0.6, { gain: 0.05 + r() * 0.03 });
    }
  },
  cosmos(ctx, out, total) {
    const r = rng(23);
    drone(ctx, out, midi(38), 0, total + 4, { gain: 0.07, lfo: 0.03 });
    drone(ctx, out, midi(45), 0, total + 4, { gain: 0.04, lfo: 0.045 });
    drone(ctx, out, midi(52), 0, total + 4, { type: "triangle", gain: 0.015, lfo: 0.07 });
    const scale = [74, 76, 79, 81, 83, 86, 88];
    for (let t = 2; t < total - 1; t += 2.5 + r() * 3) pluck(ctx, out, midi(scale[Math.floor(r() * scale.length)]), t, { gain: 0.025, decay: 5 });
  },
  melancolia(ctx, out, total) {
    const len = 9;
    for (let t = 0, i = 0; t < total; t += len, i++) {
      const ch = PROGRESSIONS.melancolia[i % 4];
      for (const n of ch) pad(ctx, out, midi(n), t, len + 3, { type: "triangle", gain: 0.045, cutoff: 1500, attack: 3, detune: 6 });
      pad(ctx, out, midi(ch[0] - 12), t, len + 3, { type: "sine", gain: 0.07, cutoff: 300, detune: 0 });
    }
  },
  monasterio(ctx, out, total) {
    drone(ctx, out, midi(38), 0, total + 4, { type: "sawtooth", gain: 0.02, lfo: 0.02 });
    drone(ctx, out, midi(45), 0, total + 4, { type: "sine", gain: 0.06, lfo: 0.03 });
    // "Coro": diente de sierra por filtros de vocal (a / o).
    const notes = [62, 64, 65, 62, 60, 62, 57, 62];
    for (let t = 0, i = 0; t < total; t += 10, i++) {
      const f = midi(notes[i % notes.length]);
      for (const formant of [700, 1150]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = formant;
        bp.Q.value = 6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.06, t + 3);
        g.gain.linearRampToValueAtTime(0, t + 11);
        o.connect(bp).connect(g).connect(out);
        o.start(t);
        o.stop(t + 11.2);
      }
    }
  },
};

/** Duración del bucle de cada estilo (múltiplo de su ciclo de acordes). */
const LOOP = { contemplativa: 96, piano: 96, cosmos: 90, melancolia: 108, monasterio: 80 };
const TAIL = 8;

/**
 * Genera un bucle sin cortes (estéreo, 48 kHz) que la mezcla repite durante todo el video.
 * La cola del bucle se suma a su inicio, así la reverberación y los acordes enlazan al repetirse.
 * `seconds` solo se usa si es más corto que el bucle (muestras para escuchar).
 */
export async function renderMusic(presetId, seconds = Infinity) {
  const build = BUILDERS[presetId];
  if (!build) throw new Error("Estilo de música desconocido.");
  const loop = LOOP[presetId];
  if (seconds < loop) return renderRaw(build, Math.max(5, Math.ceil(seconds)));
  // Las notas se programan solo hasta `loop`; los 8 s extra capturan su cola y reverberación.
  const raw = await renderRaw(build, loop + TAIL, loop);
  const n = loop * SR;
  const out = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: SR });
  for (let c = 0; c < 2; c++) {
    const src = raw.getChannelData(c), dst = out.getChannelData(c);
    dst.set(src.subarray(0, n));
    for (let i = 0; i < TAIL * SR; i++) dst[i] += src[n + i];
  }
  return normalize(out);
}

async function renderRaw(build, total, notesUntil = total) {
  const ctx = new OfflineAudioContext(2, total * SR, SR);
  const bus = ctx.createGain();
  bus.gain.value = 0.9;
  const dry = ctx.createGain();
  dry.gain.value = 0.55;
  const wet = ctx.createGain();
  wet.gain.value = 0.7;
  const verb = reverb(ctx);
  bus.connect(dry).connect(ctx.destination);
  bus.connect(verb).connect(wet).connect(ctx.destination);
  build(ctx, bus, notesUntil);
  return normalize(await ctx.startRendering());
}

/** Lleva la pista a un nivel estándar (≈ −14 dB RMS), como una canción comercial,
 *  para que el control de volumen funcione igual con música generada o propia. */
export function normalize(buf, targetRms = 0.2) {
  let sum = 0, peak = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i += 4) { sum += d[i] * d[i]; n++; }
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  if (!rms) return buf;
  const gain = Math.min(targetRms / rms, 0.98 / Math.max(peak, 1e-6));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= gain;
  }
  return buf;
}
