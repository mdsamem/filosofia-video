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
  { id: "piano-minimal", name: "Piano minimalista", desc: "Pocas notas, mucho espacio. Para pensar despacio." },
  { id: "ambient-filosofico", name: "Ambient filosófico", desc: "Capas cálidas que respiran, con campanas lejanas." },
  { id: "cinematico-emotivo", name: "Cinemático emotivo", desc: "Cuerdas suaves y piano: emoción contenida." },
  { id: "inspirador", name: "Inspirador", desc: "Pulso luminoso en mayor que empuja hacia adelante." },
  { id: "epico", name: "Épico cinematográfico", desc: "Tambores graves, cuerdas y metales: momentos intensos." },
  { id: "chill-ambient", name: "Chill ambient", desc: "Teclado eléctrico suave y relajado." },
  { id: "documental", name: "Documental", desc: "Ostinato de piano neutro, para explicar con claridad." },
  { id: "ambient-oscuro", name: "Ambient oscuro", desc: "Graves profundos y viento: misterio, miedo, tensión." },
  { id: "amanecer", name: "Amanecer (esperanza)", desc: "Arpegios que suben y se abren: esperanza cinematográfica." },
];
/** Música automática: cada escena usa el estilo que eligió el director (Claude), con transiciones suaves. */
export const AUTO_MUSIC = { id: "auto", name: "🎬 Automática por escena", desc: "Cambia de estilo según la emoción de cada parte, con transiciones suaves." };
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
function pluck(ctx, out, freq, t, { gain = 0.08, decay = 3.2, lite = false } = {}) {
  const g = ctx.createGain();
  g.gain.value = gain;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.setValueAtTime(Math.min(9000, freq * 9), t);
  tone.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 2.2), t + decay * 0.6);
  tone.connect(g).connect(out);
  // "lite": 3 parciales y una sola cuerda, para estilos con muchas notas (se generan más rápido).
  (lite ? [[1, 1, 1], [2, 0.42, 0.75], [3, 0.2, 0.5]] : [[1, 1, 1], [2, 0.42, 0.75], [3, 0.2, 0.5], [4, 0.1, 0.38], [5, 0.05, 0.3]]).forEach(([h, a, k]) => {
    for (const det of h === 1 && !lite ? [-1.5, 1.5] : [0]) {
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

/** Golpe grave de tambor (timbal cinematográfico). */
function drum(ctx, out, t, { gain = 0.5, freq = 70 } = {}) {
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(freq * 1.8, t);
  o.frequency.exponentialRampToValueAtTime(freq, t + 0.12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 1.3);
  noiseHit(ctx, out, t, { gain: gain * 0.25, freq: 900, q: 0.8, decay: 0.25 });
}
/** Ruido filtrado corto (golpe, metal lejano, respiración del viento). */
function noiseHit(ctx, out, t, { gain = 0.1, freq = 2000, q = 1, decay = 0.5, seed = 3 } = {}) {
  const len = Math.ceil(ctx.sampleRate * (decay + 0.05));
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  const r = rng(seed + Math.floor(t * 100));
  for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.exp((-5 * i) / len);
  const src = ctx.createBufferSource();
  src.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(out);
  src.start(t);
}
/** Viento: ruido con filtro que se mueve lento. */
function wind(ctx, out, total, level = 0.05) {
  const len = Math.ceil(total * ctx.sampleRate);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  const r = rng(41);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let last = 0;
    for (let i = 0; i < len; i++) d[i] = last = last * 0.97 + (r() * 2 - 1) * 0.03;
  }
  const src = ctx.createBufferSource();
  src.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 0.7;
  f.frequency.value = 500;
  const l = ctx.createOscillator();
  l.frequency.value = 0.05;
  const lg = ctx.createGain();
  lg.gain.value = 300;
  l.connect(lg).connect(f.frequency);
  const g = ctx.createGain();
  g.gain.value = level * 8;
  src.connect(f).connect(g).connect(out);
  src.start(0);
  l.start(0);
}
/** Teclado eléctrico suave (tipo Rhodes): seno + armónico con trémolo. */
function keys(ctx, out, freq, t, { gain = 0.04, decay = 4 } = {}) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  const trem = ctx.createGain();
  trem.gain.value = 1;
  const l = ctx.createOscillator();
  l.frequency.value = 4.5;
  const lg = ctx.createGain();
  lg.gain.value = 0.25;
  l.connect(lg).connect(trem.gain);
  g.connect(trem).connect(out);
  [[1, 1], [2, 0.25], [3.01, 0.06]].forEach(([h, a]) => {
    const o = ctx.createOscillator();
    o.frequency.value = freq * h;
    const og = ctx.createGain();
    og.gain.value = a;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + decay + 0.1);
  });
  l.start(t);
  l.stop(t + decay + 0.1);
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
  "piano-minimal"(ctx, out, total) {
    // Notas sueltas de una escala pentatónica, con mucho silencio entre ellas.
    const notes = [60, 62, 64, 67, 69, 72, 74, 76];
    const r = rng(23);
    for (let t = 0, i = 0; t < total; t += 12, i++) pad(ctx, out, midi([36, 41, 43, 38][i % 4]), t, 14, { type: "sine", gain: 0.05, cutoff: 400, attack: 4, release: 5 });
    for (let t = 0.5; t < total - 2; t += 2.6 + r() * 2.2) pluck(ctx, out, midi(notes[Math.floor(r() * notes.length)]), t, { gain: 0.06 + r() * 0.02, decay: 6 });
  },
  "ambient-filosofico"(ctx, out, total) {
    // Dm9 – Bbmaj7 – Fmaj7 – C6/9, capas lentas y campanas lejanas.
    const prog = [[38, 50, 53, 57, 64], [34, 46, 50, 53, 57], [29, 41, 45, 48, 52], [36, 48, 52, 55, 62]];
    const r = rng(8);
    for (let t = 0, i = 0; t < total; t += 12, i++) {
      const ch = prog[i % 4];
      drone(ctx, out, midi(ch[0]), t, t + 14, { gain: 0.05, lfo: 0.07 });
      ch.slice(1).forEach((n, k) => pad(ctx, out, midi(n), t + k * 0.6, 14, { type: "triangle", gain: 0.022, cutoff: 700 + k * 150, attack: 4, release: 5, detune: 7 }));
      if (r() < 0.85) keys(ctx, out, midi(ch[2 + Math.floor(r() * 3)] + 24), t + 3 + r() * 5, { gain: 0.025, decay: 7 });
    }
  },
  "cinematico-emotivo"(ctx, out, total) {
    // Am – F – C – G: cuerdas que crecen y piano en arpegio.
    const prog = [[45, 57, 60, 64], [41, 53, 57, 60], [36, 48, 52, 55], [43, 55, 59, 62]];
    const r = rng(12);
    for (let t = 0, i = 0; t < total; t += 8, i++) {
      const ch = prog[i % 4];
      ch.forEach((n, k) => pad(ctx, out, midi(n), t, 9, { type: "sawtooth", gain: k ? 0.018 : 0.03, cutoff: 1100 + (i % 4) * 150, attack: 2.5, release: 2.5, detune: 12 }));
      const arp = [ch[1], ch[2], ch[3], ch[2] + 12, ch[3], ch[2]];
      for (let k = 0; k < 12; k++) pluck(ctx, out, midi(arp[k % arp.length] + 12), t + k * (8 / 12) + r() * 0.02, { gain: 0.028, decay: 2.8, lite: true });
    }
  },
  inspirador(ctx, out, total) {
    // C – G – Am – F en corcheas (pulso luminoso) con bajo y cuerdas.
    const prog = [[36, 60, 64, 67], [43, 59, 62, 67], [45, 60, 64, 69], [41, 60, 65, 69]];
    for (let t = 0, i = 0; t < total; t += 3.2, i++) {
      const ch = prog[i % 4];
      pluck(ctx, out, midi(ch[0]), t, { gain: 0.08, decay: 3, lite: true });
      pad(ctx, out, midi(ch[1] - 12), t, 3.6, { type: "sawtooth", gain: 0.02, cutoff: 1400, attack: 0.8, release: 1 });
      for (let k = 0; k < 8; k++) pluck(ctx, out, midi(ch[1 + (k % 3)] + (k >= 4 ? 12 : 0)), t + k * 0.4, { gain: k % 2 ? 0.022 : 0.032, decay: 1.6, lite: true });
    }
  },
  epico(ctx, out, total) {
    // Dm – Bb – F – C a 75 pulsos: timbales, cuerdas graves y metales largos.
    const prog = [[38, 50, 53, 57], [34, 46, 50, 53], [41, 53, 57, 60], [36, 48, 52, 55]];
    for (let t = 0, i = 0; t < total; t += 3.2, i++) {
      const ch = prog[i % 4];
      drum(ctx, out, t, { gain: 0.45, freq: 55 });
      drum(ctx, out, t + 1.6, { gain: 0.3, freq: 60 });
      if (i % 2) drum(ctx, out, t + 2.8, { gain: 0.2, freq: 65 });
      for (let k = 0; k < 8; k++) pluck(ctx, out, midi(ch[0] + (k % 2 ? 12 : 0)), t + k * 0.4, { gain: 0.035, decay: 0.8, lite: true }); // ostinato
      ch.slice(1).forEach((n) => pad(ctx, out, midi(n), t, 3.5, { type: "sawtooth", gain: 0.022, cutoff: 1800, attack: 0.6, release: 0.8, detune: 14 }));
    }
  },
  "chill-ambient"(ctx, out, total) {
    // Fmaj7 – Em7 – Dm7 – Cmaj7 en teclado eléctrico, relajado.
    const prog = [[41, 57, 60, 64, 65], [40, 55, 59, 62, 64], [38, 53, 57, 60, 62], [36, 52, 55, 59, 60]];
    const r = rng(19);
    for (let t = 0, i = 0; t < total; t += 6, i++) {
      const ch = prog[i % 4];
      keys(ctx, out, midi(ch[0]), t, { gain: 0.05, decay: 6 });
      ch.slice(1).forEach((n, k) => keys(ctx, out, midi(n), t + 0.05 * k + r() * 0.03, { gain: 0.022, decay: 5 }));
      if (r() < 0.7) keys(ctx, out, midi(ch[2 + Math.floor(r() * 3)] + 12), t + 3 + r(), { gain: 0.02, decay: 3 });
    }
  },
  documental(ctx, out, total) {
    // Ostinato de piano neutro (D – Bm – G – A) sobre un colchón suave.
    const prog = [[38, 62, 66, 69], [35, 62, 66, 71], [43, 62, 67, 71], [45, 61, 64, 69]];
    for (let t = 0, i = 0; t < total; t += 3.2, i++) {
      const ch = prog[i % 4];
      pad(ctx, out, midi(ch[0] + 12), t, 3.6, { type: "triangle", gain: 0.03, cutoff: 800, attack: 1, release: 1 });
      pluck(ctx, out, midi(ch[0]), t, { gain: 0.06, decay: 3, lite: true });
      [1, 2, 3, 2, 1, 2, 3, 2].forEach((k, j) => pluck(ctx, out, midi(ch[k]), t + j * 0.4, { gain: 0.026, decay: 1.4, lite: true }));
    }
  },
  "ambient-oscuro"(ctx, out, total) {
    // Graves profundos, un roce disonante y metales lejanos: misterio y tensión.
    wind(ctx, out, total, 0.04);
    const r = rng(29);
    for (let t = 0, i = 0; t < total; t += 12, i++) {
      const root = [26, 25, 26, 29][i % 4];
      drone(ctx, out, midi(root), t, t + 14, { type: "sawtooth", gain: 0.03, lfo: 0.04 });
      pad(ctx, out, midi(root + 24), t + 1, 12, { type: "triangle", gain: 0.02, cutoff: 500, attack: 5, release: 5 });
      pad(ctx, out, midi(root + 25), t + 5, 7, { type: "triangle", gain: 0.012, cutoff: 600, attack: 4, release: 4 });
      noiseHit(ctx, out, t + 3 + r() * 6, { gain: 0.05, freq: 3200, q: 12, decay: 3, seed: i });
      drum(ctx, out, t + 0.1, { gain: 0.2, freq: 40 });
    }
  },
  amanecer(ctx, out, total) {
    // G – D – Em – C: arpegios que suben y pads que se abren poco a poco.
    const prog = [[43, 55, 59, 62, 67], [38, 54, 57, 62, 66], [40, 55, 59, 64, 67], [36, 55, 60, 64, 67]];
    for (let t = 0, i = 0; t < total; t += 8, i++) {
      const ch = prog[i % 4];
      ch.slice(1).forEach((n) => pad(ctx, out, midi(n), t, 9, { type: "sawtooth", gain: 0.015, cutoff: 700 + (i % 4) * 350, attack: 3, release: 2.5, detune: 10 }));
      pluck(ctx, out, midi(ch[0]), t, { gain: 0.07, decay: 6, lite: true });
      const up = [...ch.slice(1), ch[1] + 12, ch[2] + 12, ch[3] + 12];
      up.forEach((n, k) => pluck(ctx, out, midi(n + 12), t + 0.6 + k * 0.5, { gain: 0.025 + k * 0.003, decay: 3.5, lite: true }));
    }
  },
};

/** Duración del bucle de cada estilo (múltiplo de su ciclo de acordes). */
const LOOP = Object.fromEntries(Object.keys(BUILDERS).map((k) => [k, 96]));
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
