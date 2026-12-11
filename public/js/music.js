// Música de fondo tranquila, generada en el navegador (Web Audio). Es original y gratuita:
// no se descarga de ningún lado, así que no hay derechos de autor ni reclamos en YouTube.
// Cada estilo usa una semilla fija: suena igual cada vez que se genera.

const SR = 48000;

export const MUSIC_PRESETS = [
  { id: "piano", name: "Piano en la niebla", desc: "Notas sueltas sobre un fondo cálido." },
  { id: "piano-nocturno", name: "Piano nocturno", desc: "Arpegios lentos en tono menor, de noche." },
  { id: "piano-lluvia", name: "Piano y lluvia", desc: "Piano suave con lluvia de fondo." },
  { id: "piano-vals", name: "Vals lento", desc: "Piano solo a tres tiempos, sereno y elegante." },
  { id: "piano-melancolico", name: "Piano melancólico", desc: "Melodía sencilla y reflexiva, en menor." },
];
/** Estilos de versiones anteriores → su equivalente de piano. */
export const LEGACY_MUSIC = { contemplativa: "piano-vals", cosmos: "piano-nocturno", melancolia: "piano-melancolico", monasterio: "piano-lluvia" };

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

/** Nota de piano: parciales con caída propia (los agudos se apagan antes), leve desafinación y golpe del martillo. */
function pluck(ctx, out, freq, t, { gain = 0.08, decay = 3.2 } = {}) {
  const g = ctx.createGain();
  g.gain.value = gain;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.setValueAtTime(Math.min(9000, freq * 9), t);
  tone.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 2.2), t + decay * 0.6);
  tone.connect(g).connect(out);
  [[1, 1, 1], [2, 0.42, 0.75], [3, 0.2, 0.5], [4, 0.1, 0.38], [5, 0.05, 0.3]].forEach(([h, a, k]) => {
    for (const det of h === 1 ? [-1.5, 1.5] : [0]) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq * h * (1 + 0.0004 * h * h); // inarmonicidad de la cuerda
      o.detune.value = det;
      const og = ctx.createGain();
      const d = decay * k;
      og.gain.setValueAtTime(0, t);
      og.gain.linearRampToValueAtTime(a / (h === 1 ? 2 : 1), t + 0.006);
      og.gain.exponentialRampToValueAtTime(a * 0.25, t + Math.min(0.35, d * 0.2));
      og.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(og).connect(tone);
      o.start(t);
      o.stop(t + d + 0.05);
    }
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

/** El piano original de "Piano en la niebla" (se conserva tal cual porque te gustó). */
function softPluck(ctx, out, freq, t, { gain = 0.08, decay = 3.2 } = {}) {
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

const PIANO_FOG = [[45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 52, 55, 59]]; // Am F G Em

/** Lluvia suave: ruido filtrado, sin cortes al repetirse. */
function rain(ctx, out, total, level = 0.035) {
  const len = Math.ceil(total * ctx.sampleRate);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  const r = rng(99);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = last * 0.6 + (r() * 2 - 1) * 0.4;
      d[i] = last + (r() < 0.0004 ? (r() * 2 - 1) * 2.5 : 0); // gotas sueltas
    }
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 500;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 5000;
  const g = ctx.createGain();
  g.gain.value = level;
  src.connect(hp).connect(lp).connect(g).connect(out);
  src.start(0);
}

/** Piano en la niebla (el original): notas sueltas sobre un fondo cálido. */
function fog(ctx, out, total, seed = 11) {
  const r = rng(seed);
  const len = 8;
  for (let t = 0, i = 0; t < total; t += len, i++) {
    const chord = PIANO_FOG[i % 4];
    pad(ctx, out, midi(chord[0]), t, len + 2, { type: "triangle", gain: 0.05, cutoff: 600, detune: 4 });
    const notes = [...chord.slice(1).map((n) => n + 12), chord[1] + 24];
    for (let k = 0; k < 4; k++) if (r() < 0.8) softPluck(ctx, out, midi(notes[Math.floor(r() * notes.length)]), t + k * 2 + r() * 0.6, { gain: 0.05 + r() * 0.03 });
  }
}

const BUILDERS = {
  piano: (ctx, out, total) => fog(ctx, out, total),
  "piano-nocturno"(ctx, out, total) {
    // Am – Em – F – C, arpegio ascendente y descendente cada 8 s.
    const prog = [[45, 52, 57, 60, 64], [40, 47, 52, 55, 59], [41, 48, 53, 57, 60], [36, 43, 48, 52, 55]];
    const r = rng(5);
    for (let t = 0, i = 0; t < total; t += 8, i++) {
      const ch = prog[i % 4];
      pluck(ctx, out, midi(ch[0] - 12), t, { gain: 0.09, decay: 7 });
      const arp = [...ch.slice(1), ch[1] + 12, ...ch.slice(1).reverse()];
      arp.forEach((n, k) => pluck(ctx, out, midi(n + 12), t + 0.5 + k * 0.95 + r() * 0.04, { gain: 0.035 + r() * 0.015, decay: 4.5 }));
    }
  },
  "piano-lluvia"(ctx, out, total) {
    rain(ctx, out, total);
    fog(ctx, out, total, 31);
  },
  "piano-vals"(ctx, out, total) {
    // Vals lento: bajo en el 1, acorde en el 2 y 3; melodía larga y escasa.
    const beat = 0.8, bar = beat * 3;
    const bars = [[43, [59, 62, 66]], [43, [59, 62, 66]], [38, [57, 61, 66]], [38, [57, 61, 66]]]; // Gmaj7 / Dmaj7 alternados
    const melody = [78, null, 76, null, 74, 73, null, 71, 69, null, 71, 73, 74, null, 76, null];
    const r = rng(17);
    for (let t = 0, i = 0; t < total; t += bar, i++) {
      const [bass, chord] = bars[i % 4];
      pluck(ctx, out, midi(bass), t, { gain: 0.08, decay: 5 });
      for (const b of [1, 2]) chord.forEach((n) => pluck(ctx, out, midi(n), t + b * beat + r() * 0.02, { gain: 0.022, decay: 2.6 }));
      const m = melody[i % melody.length];
      if (m) pluck(ctx, out, midi(m), t + r() * 0.03, { gain: 0.05, decay: 5.5 });
    }
  },
  "piano-melancolico"(ctx, out, total) {
    // Dm – Bb – Gm – A, acordes quebrados y una melodía de notas largas.
    const prog = [[38, 50, 53, 57], [34, 46, 50, 53], [31, 43, 46, 50], [33, 45, 49, 52]];
    const tune = [[69, 0], [67, 2.5], [65, 5], [62, 0], [65, 3], [64, 0], [62, 2.5], [61, 5]];
    for (let t = 0, i = 0; t < total; t += 8, i++) {
      const ch = prog[i % 4];
      pluck(ctx, out, midi(ch[0]), t, { gain: 0.08, decay: 7 });
      ch.slice(1).forEach((n, k) => pluck(ctx, out, midi(n), t + 0.35 + k * 0.3, { gain: 0.028, decay: 4 }));
      ch.slice(1).forEach((n, k) => pluck(ctx, out, midi(n), t + 4.35 + k * 0.3, { gain: 0.022, decay: 3.5 }));
      const notes = tune.slice((i % 4) * 2, (i % 4) * 2 + 2);
      notes.forEach(([n, off]) => pluck(ctx, out, midi(n + 12), t + 1 + off, { gain: 0.05, decay: 5 }));
    }
  },
};

/** Duración del bucle de cada estilo (múltiplo de su ciclo de acordes). */
const LOOP = { piano: 96, "piano-nocturno": 96, "piano-lluvia": 96, "piano-vals": 96, "piano-melancolico": 96 };
const TAIL = 8;

/**
 * Genera un bucle sin cortes (estéreo, 48 kHz) que la mezcla repite durante todo el video.
 * La cola del bucle se suma a su inicio, así la reverberación y los acordes enlazan al repetirse.
 * `seconds` solo se usa si es más corto que el bucle (muestras para escuchar).
 */
export async function renderMusic(presetId, seconds = Infinity) {
  presetId = LEGACY_MUSIC[presetId] ?? presetId;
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
