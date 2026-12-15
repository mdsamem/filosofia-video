// SAM VOICE STUDIO — motor de narración.
// Las voces son ESTILOS ORIGINALES: se parte de una voz del navegador (p. ej. “Google español”)
// y se le da carácter con procesamiento de audio (tono, ecualización, compresión, reverberación,
// pausas, énfasis y respiraciones). No copia ni imita la voz de ninguna persona real.

import { decode } from "./audio.js";
import { renderMusic } from "./music.js";
import { loudness, trimSilence } from "./browservoice.js";

export const OUT_RATE = 44100;

/**
 * rate/pitch: velocidad y tono que se piden a la voz del navegador.
 * shift: cambio de tono por re-muestreo (<1 = más grave y con más “cuerpo”).
 * low/warm/presence/air: ecualización en dB (150 Hz, 280 Hz, 3 kHz, 9 kHz).
 * lowpass: corte de agudos (Hz). comp: compresión 0–1. reverb: mezcla 0–1. room: tamaño (s).
 * pause: multiplicador de las pausas.
 */
export const VOICE_PRESETS = [
  { id: "documental", name: "🎙️ SAM — Voz documental", desc: "Clara, firme y cercana, como un buen documental.", rate: 0.95, pitch: 0.92, shift: 0.94, low: 3, warm: 1, presence: 2.5, air: 1, lowpass: 12000, comp: 0.55, reverb: 0.1, room: 1.2, pause: 1 },
  { id: "filosofica", name: "Voz filosófica profunda", desc: "Grave, pausada y cálida, para ideas que hay que pensar.", rate: 0.88, pitch: 0.88, shift: 0.9, low: 4, warm: 2, presence: 1.5, air: 0, lowpass: 10000, comp: 0.5, reverb: 0.16, room: 1.8, pause: 1.3 },
  { id: "profunda", name: "Voz profunda", desc: "Muy grave y con mucho cuerpo.", rate: 0.9, pitch: 0.8, shift: 0.84, low: 5, warm: 2, presence: 1, air: -2, lowpass: 7500, comp: 0.6, reverb: 0.12, room: 1.5, pause: 1.15 },
  { id: "calida", name: "Voz cálida", desc: "Suave y amable, sin agudos ásperos.", rate: 0.94, pitch: 0.95, shift: 0.96, low: 2, warm: 3, presence: 0.5, air: -2, lowpass: 9000, comp: 0.45, reverb: 0.1, room: 1.3, pause: 1.1 },
  { id: "juvenil", name: "Voz juvenil", desc: "Ágil y luminosa, para shorts y reels.", rate: 1.05, pitch: 1.05, shift: 1.06, low: 0, warm: 0, presence: 2, air: 2, lowpass: 14000, comp: 0.5, reverb: 0.06, room: 0.9, pause: 0.85 },
  { id: "cinematografica", name: "Voz tipo documental cinematográfico", desc: "Grave, épica y con sala grande.", rate: 0.9, pitch: 0.84, shift: 0.86, low: 5, warm: 1, presence: 2.5, air: 0, lowpass: 9500, comp: 0.8, reverb: 0.24, room: 2.6, pause: 1.25 },
  { id: "reflexiva", name: "Voz reflexiva", desc: "Lenta, íntima, con silencios largos.", rate: 0.85, pitch: 0.9, shift: 0.93, low: 3, warm: 2, presence: 1, air: -1, lowpass: 10000, comp: 0.45, reverb: 0.14, room: 1.6, pause: 1.45 },
  { id: "militar", name: "💪 Voz intensa motivacional (estilo militar)", desc: "Firme, enérgica y directa, con frases cortantes y pausas breves: para motivar.", rate: 1.04, pitch: 0.9, shift: 0.92, low: 2, warm: 0, presence: 4.5, air: 1, lowpass: 11000, comp: 0.95, reverb: 0.05, room: 0.8, pause: 0.75 },
  { id: "sabio", name: "🕯️ Voz del sabio sereno (grave y pausada)", desc: "Grave, cálida, lenta y serena, como un viejo narrador que invita a reflexionar. Voz original: no imita a nadie.", rate: 0.84, pitch: 0.86, shift: 0.87, low: 5, warm: 3, presence: 1.5, air: -1.5, lowpass: 9000, comp: 0.6, reverb: 0.11, room: 1.4, pause: 1.45 },
];

/** La emoción ajusta ligeramente velocidad, tono, brillo, sala y pausas. */
export const EMOTIONS = [
  { id: "reflexiva", name: "Reflexiva", rate: 0.96, pitch: 1, presence: 0, reverb: 0.02, pause: 1.15 },
  { id: "serena", name: "Serena", rate: 0.94, pitch: 0.99, presence: -1, reverb: 0.04, pause: 1.2 },
  { id: "intensa", name: "Intensa", rate: 1.05, pitch: 1.01, presence: 2, reverb: -0.02, pause: 0.85 },
  { id: "misteriosa", name: "Misteriosa", rate: 0.92, pitch: 0.97, presence: -1, reverb: 0.08, pause: 1.3 },
  { id: "esperanzadora", name: "Esperanzadora", rate: 1.02, pitch: 1.03, presence: 1, reverb: 0.02, pause: 1 },
  { id: "motivadora", name: "Motivadora", rate: 1.06, pitch: 1.02, presence: 2, reverb: -0.03, pause: 0.8 },
  { id: "neutral", name: "Neutral", rate: 1, pitch: 1, presence: 0, reverb: 0, pause: 1 },
];

export const presetById = (id) => VOICE_PRESETS.find((p) => p.id === id) ?? VOICE_PRESETS[0];
export const emotionById = (id) => EMOTIONS.find((e) => e.id === id) ?? EMOTIONS[0];

/** Ajustes finales de voz: preset × emoción × velocidad. */
export function voiceSettings(presetId, emotionId = "neutral", speed = 1) {
  const p = presetById(presetId), e = emotionById(emotionId);
  return {
    ...p,
    // Tono final (se aplica a una grabación natural ya hecha): parte del preset y la emoción.
    toneShift: p.shift * (1 - (1 - p.pitch * e.pitch) * 0.35),
    rate: p.rate * e.rate * speed,
    pitch: p.pitch * e.pitch,
    presence: p.presence + e.presence,
    reverb: Math.max(0, p.reverb + e.reverb),
    pause: p.pause * e.pause,
  };
}

/** Velocidad y tono que se piden a la voz del navegador para la frase.
 *  Se graba un poco más rápido (rate / shift) porque luego se baja el tono re-muestreando,
 *  lo que también la vuelve a su velocidad final. */
export function speechOpts(settings, mul = 1) {
  const rate = Math.min(2, Math.max(0.5, (settings.rate * mul) / settings.shift));
  return { rate, pitch: Math.min(2, Math.max(0, settings.pitch)) };
}

// ── Guion → segmentos (frases, pausas, respiraciones) ──────────────

/**
 * Convierte el guion en una lista de segmentos:
 *   { type: "speech", text, mul, gain }  frase a grabar (mul = velocidad relativa)
 *   { type: "pause", sec }               silencio
 *   { type: "breath" }                   respiración suave
 * Marcas que entiende: *palabra* (énfasis), [pausa], [pausa 2] (segundos), línea en blanco (párrafo).
 */
export function planScript(text, { pauses = 1, autoPauses = true, emphasis = true, breaths = true, variable = true, pauseMul = 1 } = {}) {
  const k = pauses * pauseMul;
  const out = [];
  const paragraphs = String(text).replace(/\r/g, "").split(/\n\s*\n+/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  let n = 0;
  paragraphs.forEach((para, pi) => {
    if (pi > 0) {
      out.push({ type: "pause", sec: (autoPauses ? 1.1 : 0.6) * k });
      if (breaths) out.push({ type: "breath" });
    }
    // Separa las marcas [pausa] y luego las frases.
    for (const piece of para.split(/(\[pausa(?:\s+[\d.,]+)?\])/i).filter((x) => x.trim())) {
      const m = piece.match(/^\[pausa(?:\s+([\d.,]+))?\]$/i);
      if (m) {
        out.push({ type: "pause", sec: Math.min(10, Number((m[1] ?? "1").replace(",", ".")) || 1) });
        continue;
      }
      const sentences = piece.match(/[^.!?…;:]+(?:[.!?…;:]+|$)["”»)]*\s*/g) ?? [];
      for (const raw of sentences) {
        const s = raw.trim();
        if (!s) continue;
        const mul = variable ? 1 + 0.04 * Math.sin(n * 2.3 + 0.7) : 1;
        n++;
        // Énfasis: *así* → pausa breve, frase enfatizada más lenta y un poco más fuerte.
        const parts = emphasis ? s.split(/(\*[^*]+\*)/).filter((x) => x.trim()) : [s.replace(/\*/g, "")];
        parts.forEach((part, i) => {
          const strong = /^\*[^*]+\*$/.test(part);
          const clean = part.replace(/\*/g, "").trim();
          if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return;
          if (strong && i > 0) out.push({ type: "pause", sec: 0.22 * k });
          out.push({ type: "speech", text: clean, mul: strong ? mul * 0.88 : mul, gain: strong ? 1.2 : 1 });
          if (strong && i < parts.length - 1) out.push({ type: "pause", sec: 0.15 * k });
        });
        const end = s.replace(/["”»)\s*]+$/, "").slice(-1);
        const base = !autoPauses ? 0.25 : end === "…" ? 0.8 : end === "?" || end === "!" ? 0.55 : end === "." ? 0.45 : end === ";" || end === ":" ? 0.3 : 0.2;
        out.push({ type: "pause", sec: base * k });
      }
    }
  });
  while (out.length && out.at(-1).type !== "speech") out.pop();
  return out;
}

export const speechCount = (plan) => plan.filter((s) => s.type === "speech").length;

// ── Procesamiento ──────────────────────────────────────────────────

/** Grabación del navegador → AudioBuffer recortado (lanza error si quedó en silencio). */
export async function cleanTake(blob, silentMsg) {
  let buf;
  try {
    buf = await decode(blob);
  } catch {
    throw new Error(silentMsg);
  }
  const [a, b] = trimSilence(buf);
  if (b - a < buf.sampleRate * 0.15 || loudness(buf) < 0.0015) throw new Error(silentMsg);
  const out = new AudioBuffer({ numberOfChannels: 1, length: b - a, sampleRate: buf.sampleRate });
  out.copyToChannel(buf.getChannelData(0).subarray(a, b), 0);
  return out;
}

/** Respuesta al impulso de una sala (ruido que se apaga), generada aquí mismo. */
function roomImpulse(ctx, seconds) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const ir = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = ir.getChannelData(0);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const pre = Math.floor(ctx.sampleRate * 0.012);
  for (let i = pre; i < len; i++) d[i] = rnd() * Math.pow(1 - (i - pre) / (len - pre), 3.2);
  return ir;
}

/** Cadena de efectos del estilo. Devuelve el nodo de entrada (y uno para respiraciones). */
function buildChain(ctx, s, dest = ctx.destination) {
  const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 70, Q: 0.7 });
  const low = new BiquadFilterNode(ctx, { type: "lowshelf", frequency: 150, gain: s.low });
  const warm = new BiquadFilterNode(ctx, { type: "peaking", frequency: 280, Q: 0.9, gain: s.warm });
  const mud = new BiquadFilterNode(ctx, { type: "peaking", frequency: 550, Q: 1.2, gain: -1.5 });
  const pres = new BiquadFilterNode(ctx, { type: "peaking", frequency: 3000, Q: 0.8, gain: s.presence });
  const air = new BiquadFilterNode(ctx, { type: "highshelf", frequency: 9000, gain: s.air });
  const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: Math.min(s.lowpass, ctx.sampleRate / 2 - 100), Q: 0.5 });
  const comp = new DynamicsCompressorNode(ctx, { threshold: -14 - 16 * s.comp, knee: 10, ratio: 2 + 4 * s.comp, attack: 0.006, release: 0.18 });
  const makeup = new GainNode(ctx, { gain: 1 + s.comp * 0.9 });
  const dry = new GainNode(ctx, { gain: 1 });
  const wet = new GainNode(ctx, { gain: s.reverb });
  const verb = new ConvolverNode(ctx, { buffer: roomImpulse(ctx, s.room), disableNormalization: false });
  const verbHp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 250 });
  hp.connect(low).connect(warm).connect(mud).connect(pres).connect(air).connect(lp).connect(comp).connect(makeup);
  makeup.connect(dry).connect(dest);
  makeup.connect(verbHp).connect(verb).connect(wet).connect(dest);
  // Las respiraciones no pasan por el compresor (si no, las subiría demasiado).
  const breathIn = new GainNode(ctx, { gain: 1 });
  breathIn.connect(dry);
  breathIn.connect(verbHp);
  return { input: hp, breathIn };
}

/** Respiración sintética: ruido filtrado con envolvente suave (~0.45 s). */
function scheduleBreath(ctx, dest, at, level) {
  const len = Math.floor(ctx.sampleRate * 0.5);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  let seed = 777 + Math.floor(at * 10);
  for (let i = 0; i < len; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const t = i / len;
    const env = t < 0.35 ? Math.sin((t / 0.35) * Math.PI / 2) : Math.cos(((t - 0.35) / 0.65) * Math.PI / 2) ** 2;
    d[i] = ((seed / 0x7fffffff) * 2 - 1) * env;
  }
  const src = new AudioBufferSourceNode(ctx, { buffer: b });
  const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 1600, Q: 0.7 });
  const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 4500 });
  const g = new GainNode(ctx, { gain: level });
  src.connect(bp).connect(lp).connect(g).connect(dest);
  src.start(at);
}

/**
 * Une las tomas con sus pausas y aplica el estilo. Devuelve un AudioBuffer mono a 44.1 kHz.
 * @param {Array} plan  segmentos de planScript; los de voz deben traer `take` (AudioBuffer)
 */
export async function renderNarration(plan, settings) {
  // Si se detuvo a la mitad, se corta después de la última frase grabada.
  const last = plan.findLastIndex((s) => s.type === "speech" && s.take);
  const items = plan.slice(0, last + 1).filter((s) => s.type !== "speech" || s.take);
  let t = 0.35; // pequeño respiro al inicio
  const timeline = [];
  for (const s of items) {
    if (s.type === "speech") {
      timeline.push({ s, at: t });
      t += s.take.duration / settings.shift;
    } else if (s.type === "pause") t += s.sec;
    else if (s.type === "breath") timeline.push({ s, at: Math.max(0, t - 0.62) });
  }
  const total = t + 0.6 + settings.room * 0.5;
  const ctx = new OfflineAudioContext(1, Math.ceil(total * OUT_RATE), OUT_RATE);
  const { input, breathIn } = buildChain(ctx, settings);
  for (const { s, at } of timeline) {
    if (s.type === "breath") { scheduleBreath(ctx, breathIn, at, 0.018); continue; }
    const src = new AudioBufferSourceNode(ctx, { buffer: s.take, playbackRate: settings.shift });
    const g = new GainNode(ctx, { gain: s.gain ?? 1 });
    src.connect(g).connect(input);
    src.start(at);
  }
  return normalizeVoice(await ctx.startRendering());
}

/** Aplica el estilo a un audio ya grabado (p. ej. tu propia voz), sin cambiar pausas. */
export async function styleRecording(buf, settings) {
  const plan = [{ type: "speech", take: buf, gain: 1 }];
  return renderNarration(plan, settings);
}

/** Lleva la voz a ≈ −18 dBFS RMS sin pasar de −1 dB de pico. */
export function normalizeVoice(buf, target = 0.125) {
  const d = buf.getChannelData(0);
  let sum = 0, n = 0, peak = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    if (a > 0.003) { sum += d[i] * d[i]; n++; } // solo donde hay voz
  }
  if (!n) return buf;
  // Volumen por el promedio (no por el pico): así las palabras enfatizadas, más fuertes,
  // no hacen que baje todo lo demás. Los picos se redondean con un limitador suave.
  const g = Math.min(target / Math.sqrt(sum / n), 1.8 / Math.max(peak, 1e-6));
  const K = 0.72, R = 1 - K;
  for (let i = 0; i < d.length; i++) {
    const x = d[i] * g, a = Math.abs(x);
    d[i] = a <= K ? x : Math.sign(x) * (K + R * Math.tanh((a - K) / R));
  }
  return buf;
}

// ── Música y exportación ───────────────────────────────────────────

/** Prepara la pista de música (se repite) para mezclarla con la voz. */
export async function prepareMusic(presetId, seconds) {
  if (!presetId || presetId === "none") return null;
  return renderMusic(presetId, seconds);
}

/** Muestra estéreo en la posición i (voz al centro + música repetida, con entrada y salida suaves). */
function mixer(voice, music, volume) {
  const v = voice.getChannelData(0);
  const n = v.length, rate = voice.sampleRate;
  if (!music) return { n, at: (i) => { const x = v[i]; return [x, x]; } };
  const ratio = music.sampleRate / rate;
  const mL = music.getChannelData(0), mR = music.getChannelData(music.numberOfChannels > 1 ? 1 : 0);
  const mLen = mL.length, fadeIn = 2 * rate, fadeOut = 4 * rate;
  return {
    n,
    at(i) {
      const j = Math.floor(i * ratio) % mLen;
      const f = Math.min(1, i / fadeIn, (n - i) / fadeOut) * volume;
      return [v[i] + mL[j] * f, v[i] + mR[j] * f];
    },
  };
}

const clip16 = (x) => (x > 1 ? 32767 : x < -1 ? -32768 : Math.round(x * 32767));

/** WAV estéreo de 16 bits. */
export function encodeStereoWav(voice, music = null, volume = 0.15) {
  const m = mixer(voice, music, volume);
  const bytes = m.n * 4;
  const buf = new ArrayBuffer(44 + bytes);
  const v = new DataView(buf);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + bytes, true); s(8, "WAVE"); s(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, voice.sampleRate, true); v.setUint32(28, voice.sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  s(36, "data"); v.setUint32(40, bytes, true);
  const pcm = new Int16Array(buf, 44);
  for (let i = 0; i < m.n; i++) {
    const [l, r] = m.at(i);
    pcm[i * 2] = clip16(l);
    pcm[i * 2 + 1] = clip16(r);
  }
  return new Blob([buf], { type: "audio/wav" });
}

// El codificador MP3 (lamejs, libre, LGPL) se descarga solo la primera vez que pides un MP3.
const LAME_URL = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";
let lameLoading = null;
function loadLame() {
  if (window.lamejs?.Mp3Encoder) return Promise.resolve(window.lamejs);
  return (lameLoading ??= new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = LAME_URL;
    el.onload = () => (window.lamejs?.Mp3Encoder ? resolve(window.lamejs) : reject(new Error("No se pudo cargar el codificador MP3.")));
    el.onerror = () => { lameLoading = null; reject(new Error("No se pudo descargar el codificador MP3 (revisa tu conexión). Puedes descargar el WAV.")); };
    document.head.append(el);
  }));
}

/** MP3 estéreo a 192 kbps. `onProgress(0..1)`; `signal` permite detenerlo. */
export async function encodeMp3(voice, music = null, volume = 0.15, { onProgress, signal } = {}) {
  const lame = await loadLame();
  const enc = new lame.Mp3Encoder(2, voice.sampleRate, 192);
  const m = mixer(voice, music, volume);
  const FRAME = 1152, BLOCK = FRAME * 64;
  const parts = [];
  const L = new Int16Array(BLOCK), R = new Int16Array(BLOCK);
  for (let pos = 0; pos < m.n; pos += BLOCK) {
    if (signal?.aborted) throw new DOMException("Detenido", "AbortError");
    const len = Math.min(BLOCK, m.n - pos);
    for (let i = 0; i < len; i++) { const [l, r] = m.at(pos + i); L[i] = clip16(l); R[i] = clip16(r); }
    for (let f = 0; f < len; f += FRAME) {
      const end = Math.min(f + FRAME, len);
      const out = enc.encodeBuffer(L.subarray(f, end), R.subarray(f, end));
      if (out.length) parts.push(new Uint8Array(out));
    }
    onProgress?.(Math.min(1, (pos + len) / m.n));
    await new Promise((r) => setTimeout(r, 0)); // deja respirar a la página
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  return new Blob(parts, { type: "audio/mpeg" });
}

// ══ Estilo a partir de UNA grabación natural (Google español) ══════
// La voz se graba una sola vez, natural. Los estilos se aplican después aquí mismo, al instante:
// cambiar de voz, emoción, velocidad o pausas no obliga a grabar otra vez.

export const RAW_OPTS = { rate: 1, pitch: 1 }; // así se graba siempre la voz base
export const EMPH_OPTS = { rate: 0.86, pitch: 1.2 }; // palabras con *énfasis*

/** Partes del texto que se graban por separado: énfasis *así* y [pausa N]. */
export function rawParts(text, emphasis = true) {
  const out = [];
  for (const piece of String(text).split(/(\[pausa(?:\s+[\d.,]+)?\])/i)) {
    const m = piece.match(/^\[pausa(?:\s+([\d.,]+))?\]$/i);
    if (m) { out.push({ pause: Math.min(10, Number((m[1] ?? "1").replace(",", ".")) || 1) }); continue; }
    const parts = emphasis ? piece.split(/(\*[^*]+\*)/) : [piece.replace(/\*/g, "")];
    for (const part of parts) {
      const strong = /^\*[^*]+\*$/.test(part);
      const clean = part.replace(/\*/g, "").replace(/\s+/g, " ").trim();
      if (clean && /[\p{L}\p{N}]/u.test(clean)) out.push({ text: clean, strong });
    }
  }
  return out;
}

/**
 * Graba el texto con la voz natural (una toma por escena; aparte solo los énfasis y las pausas)
 * y devuelve un AudioBuffer mono con las tomas unidas.
 */
export async function recordRaw(cap, text, voice, { emphasis = true, silentMsg, check } = {}) {
  const parts = rawParts(text, emphasis);
  if (!parts.some((x) => x.text)) throw new Error("No hay texto para narrar.");
  const pieces = [];
  for (const part of parts) {
    if (part.pause) { pieces.push({ pause: part.pause }); continue; }
    check?.();
    // Énfasis: más lento y con el tono más alto (se oye la subida); el volumen se sube al aplicar el estilo.
    const rec = await cap.record(part.text, voice, 1, part.strong ? EMPH_OPTS : RAW_OPTS);
    check?.();
    pieces.push({ take: await cleanTake(rec, silentMsg), gain: 1, strong: part.strong });
  }
  const sr = pieces.find((x) => x.take).take.sampleRate;
  const gap = Math.round(sr * 0.3);
  let len = 0;
  pieces.forEach((x, i) => (len += (x.take ? x.take.length : Math.round(x.pause * sr)) + (i ? gap : 0)));
  const out = new AudioBuffer({ numberOfChannels: 1, length: len, sampleRate: sr });
  const d = out.getChannelData(0);
  let pos = 0;
  const emph = [];
  pieces.forEach((x, i) => {
    if (i) pos += gap;
    if (x.take) {
      const t = x.take.getChannelData(0);
      for (let k = 0; k < t.length; k++) d[pos + k] = t[k] * x.gain;
      if (x.strong) emph.push([pos / sr, (pos + t.length) / sr]);
      pos += t.length;
    } else pos += Math.round(x.pause * sr);
  });
  out.emph = emph; // dónde están las palabras enfatizadas (segundos)
  return out;
}

/** Divide la grabación en tramos de voz y silencios (pausas entre frases). */
export function splitVoice(buf) {
  const d = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr * 0.01);
  const n = Math.floor(d.length / hop);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = f * hop, e = i + hop; i < e; i++) s += d[i] * d[i];
    rms[f] = Math.sqrt(s / hop);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const loud = sorted[Math.floor(n * 0.9)] || 0;
  const thr = Math.max(0.0025, loud * 0.035);
  const MIN_GAP = 15; // 150 ms de silencio = pausa
  const chunks = [];
  let start = -1, silent = 0;
  for (let f = 0; f < n; f++) {
    if (rms[f] > thr) {
      if (start < 0) start = f;
      silent = 0;
    } else if (start >= 0 && ++silent >= MIN_GAP) {
      chunks.push([start, f - silent + 1]);
      start = -1;
      silent = 0;
    }
  }
  if (start >= 0) chunks.push([start, n - silent]);
  // Margen: 50 ms antes y 150 ms después, para no cortar el inicio ni la última letra.
  return chunks.map(([a, b], i) => ({
    start: Math.max(0, (a - 5) * hop),
    end: Math.min(d.length, (b + 15) * hop),
    gapAfter: i < chunks.length - 1 ? (chunks[i + 1][0] - b) * 0.01 : 0,
  }));
}

/** Cambia la velocidad sin cambiar el tono (WSOLA: superposición de ventanas alineadas). */
export function timeStretch(x, sr, tempo) {
  if (Math.abs(tempo - 1) < 0.01 || x.length < sr * 0.1) return x;
  const N = 2 * Math.round(sr * 0.02), Hs = N / 2, Ha = Hs * tempo, tol = Math.round(sr * 0.008);
  // Se rellena con silencio al final: sin esto, las últimas ventanas (≈ 50 ms, la última letra)
  // nunca se procesaban y la frase quedaba cortada.
  const src = new Float32Array(x.length + 2 * (N + tol));
  src.set(x, N + tol);
  const wanted = Math.ceil(x.length / tempo);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const outLen = Math.ceil(src.length / tempo) + N;
  const y = new Float32Array(outLen), norm = new Float32Array(outLen);
  let prev = 0;
  for (let k = 0; ; k++) {
    const ideal = Math.round(k * Ha);
    if (ideal + N + tol >= src.length) break;
    let best = ideal;
    if (k > 0) {
      const target = prev + Hs;
      let bestC = -Infinity;
      for (let dlt = -tol; dlt <= tol; dlt += 2) {
        const p = ideal + dlt;
        if (p < 0 || p + N > src.length || target + N > src.length) continue;
        let c = 0;
        for (let i = 0; i < N; i += 8) c += src[target + i] * src[p + i];
        if (c > bestC) { bestC = c; best = p; }
      }
    }
    const o = k * Hs;
    for (let i = 0; i < N && o + i < outLen; i++) { y[o + i] += src[best + i] * win[i]; norm[o + i] += win[i]; }
    prev = best;
  }
  for (let i = 0; i < outLen; i++) if (norm[i] > 1e-3) y[i] /= norm[i];
  // Quita el relleno del inicio y conserva todo el final.
  const lead = Math.round((N + tol) / tempo);
  return y.subarray(Math.min(lead, outLen), Math.min(outLen, lead + wanted + Math.round(sr * 0.01)));
}

/**
 * Aplica el estilo a una grabación natural: tono, velocidad (sin cambiar el tono), pausas,
 * respiraciones, ecualización, compresión y sala. Devuelve un AudioBuffer mono a 44.1 kHz.
 * opts: { pauses (multiplicador), autoPauses, breaths, variable }
 */
export async function styleRaw(raw, settings, { pauses = 1, autoPauses = true, breaths = true, variable = true, emph = [] } = {}) {
  const sr = raw.sampleRate, d = raw.getChannelData(0);
  const shift = settings.toneShift ?? settings.shift;
  const chunks = splitVoice(raw);
  if (!chunks.length) throw new Error("La grabación no tiene voz.");
  const k = pauses * settings.pause;
  const timeline = [];
  let t = 0.3, sinceBreath = 9;
  chunks.forEach((c, i) => {
    const tempo = (settings.rate / shift) * (variable ? 1 + 0.04 * Math.sin(i * 2.3 + 0.7) : 1);
    const data = Float32Array.from(timeStretch(d.subarray(c.start, c.end), sr, tempo));
    // Entrada y salida suaves (8 ms y 25 ms) para que no truenen los cortes.
    const fi = Math.min(data.length, Math.round(sr * 0.008)), fo = Math.min(data.length, Math.round(sr * 0.025));
    for (let q = 0; q < fi; q++) data[q] *= q / fi;
    for (let q = 0; q < fo; q++) data[data.length - 1 - q] *= q / fo;
    const buf = new AudioBuffer({ numberOfChannels: 1, length: Math.max(1, data.length), sampleRate: sr });
    buf.copyToChannel(data, 0);
    // ¿Este tramo es una palabra enfatizada? (se grabó aparte, con su propio silencio alrededor)
    const a0 = c.start / sr, b0 = c.end / sr;
    const strong = emph.some(([a, b]) => Math.min(b, b0) - Math.max(a, a0) > 0.5 * Math.min(b - a, b0 - a0));
    timeline.push({ buf, at: t, strong });
    t += buf.duration / shift;
    if (i === chunks.length - 1) return;
    // Pausa: los silencios largos (p. ej. [pausa 2]) se respetan; los de frase se ajustan.
    const g = c.gapAfter;
    const pause = g > 1.2 ? g : autoPauses ? Math.min(2.5, Math.max(0.18, g * 1.15 * k)) : 0.25;
    if (breaths && pause >= 0.6 && sinceBreath >= 2) { timeline.push({ breath: true, at: t + pause - 0.55 }); sinceBreath = 0; }
    else sinceBreath++;
    t += pause;
  });
  const total = t + 0.6 + settings.room * 0.5;
  const ctx = new OfflineAudioContext(1, Math.ceil(total * OUT_RATE), OUT_RATE);
  const { input, breathIn } = buildChain(ctx, settings);
  // Cadena para el énfasis: más presencia y ≈ +6 dB al final (después del compresor, para que no
  // lo aplaste): se oye claramente más fuerte.
  let emphIn = null;
  if (timeline.some((x) => x.strong)) {
    const boost = new GainNode(ctx, { gain: 2.1 });
    boost.connect(ctx.destination);
    emphIn = buildChain(ctx, { ...settings, presence: settings.presence + 3.5, low: settings.low + 1 }, boost).input;
  }
  for (const x of timeline) {
    if (x.breath) { scheduleBreath(ctx, breathIn, Math.max(0, x.at), 0.018); continue; }
    const src = new AudioBufferSourceNode(ctx, { buffer: x.buf, playbackRate: shift });
    src.connect(x.strong && emphIn ? emphIn : input);
    src.start(x.at);
  }
  return normalizeVoice(await ctx.startRendering(), settings.level ?? 0.125);
}
