// Voz gratuita que corre en el navegador: Piper (código abierto, ONNX/WebAssembly).
// No usa claves ni servidor: el modelo de voz (~60–110 MB) se descarga una sola vez
// desde Hugging Face y queda guardado en el navegador.
// Versión fija: 1.0.3 usa onnxruntime-web 1.18.0, que coincide con sus rutas de WebAssembly
// (con "@1" se resolvía otra combinación y fallaba: "no available backend found").
const LIB = "https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web@1.0.3/+esm";
export const DEFAULT_VOICE = "es_MX-claude-high";
/** Voces en español conocidas, por si la lista remota no carga. */
const FALLBACK = ["es_MX-claude-high", "es_MX-ald-medium", "es_ES-davefx-medium", "es_ES-sharvard-medium", "es_ES-carlfm-x_low", "es_ES-mls_10246-low", "es_ES-mls_9972-low"];

let lib;
async function piper() {
  if (!lib) {
    try {
      lib = await import(LIB);
    } catch {
      throw new Error("No se pudo cargar el generador de voz. Revisa tu conexión a internet y usa Chrome o Edge en computadora.");
    }
  }
  return lib;
}

/** Voces en español: [{ id, label, stored }]. */
export async function spanishVoices() {
  let ids = FALLBACK;
  let stored = [];
  try {
    const t = await piper();
    const all = await t.voices();
    const keys = (Array.isArray(all) ? all.map((v) => v.key ?? v.id ?? v) : Object.keys(all ?? {})).filter((k) => typeof k === "string" && k.startsWith("es_"));
    if (keys.length) ids = keys;
    stored = (await t.stored().catch(() => [])) ?? [];
  } catch {
    /* se usa la lista conocida */
  }
  const region = { es_MX: "México", es_ES: "España", es_AR: "Argentina" };
  const q = { high: 0, medium: 1, low: 2, x_low: 3 };
  const order = (id) => (id === DEFAULT_VOICE ? -1 : q[id.split("-")[2]] ?? 4);
  return [...new Set(ids)].sort((a, b) => order(a) - order(b) || a.localeCompare(b)).map((id) => {
    const [loc, name, qual] = id.split("-");
    const nice = name.startsWith("mls_") ? `Voz ${name.slice(4)}` : `${name[0].toUpperCase()}${name.slice(1)}`;
    return { id, stored: stored.includes(id), label: `${nice} · ${region[loc] ?? loc} · ${qual === "high" ? "alta calidad" : qual === "medium" ? "calidad media" : "básica"}` };
  });
}

/**
 * Narra un texto. `deep` < 1 hace la voz más grave y pausada (efecto de narrador mayor):
 * 0.88 ≈ dos semitonos abajo y 12 % más lenta.
 */
let currentVoice = null;
export async function speak(text, voiceId, deep = 0.9, onProgress) {
  const t = await piper();
  // La biblioteca guarda una sola sesión y NO recarga el modelo al cambiar de voz:
  // al cambiar, se descarta la sesión para que cargue la voz nueva (queda guardada, es rápido).
  if (currentVoice !== voiceId && t.TtsSession) t.TtsSession._instance = null;
  currentVoice = voiceId;
  let wav;
  try {
    wav = await t.predict({ text: cleanForSpeech(text), voiceId }, (p) => p?.total && onProgress?.(p.loaded / p.total));
  } catch (e) {
    throw new Error(`No se pudo generar la voz (${e?.message ?? "error"}). Prueba otra voz o recarga la página.`);
  }
  if (!(wav instanceof Blob)) wav = new Blob([wav], { type: "audio/wav" });
  return deep >= 0.995 ? wav : await deepen(wav, deep);
}

/** Pausas y lectura más natural: quita marcas y deja respirar entre oraciones. */
export function cleanForSpeech(text) {
  return String(text)
    .replace(/[*_#>`]/g, "")
    .replace(/([.,;:!?…])\s*—\s*/g, "$1 ")
    .replace(/\s*—\s*/g, ", ")
    .replace(/\.\.\./g, "…")
    .replace(/\s+/g, " ")
    .trim();
}

async function deepen(blob, rate) {
  const ctx = new AudioContext();
  const src = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil((src.duration / rate) * src.sampleRate), src.sampleRate);
  const node = off.createBufferSource();
  node.buffer = src;
  node.playbackRate.value = rate;
  // Un poco más de cuerpo en graves, como voz de narrador.
  const low = off.createBiquadFilter();
  low.type = "lowshelf";
  low.frequency.value = 220;
  low.gain.value = 3;
  node.connect(low).connect(off.destination);
  node.start();
  return encodeWav(await off.startRendering());
}

export function encodeWav(buf) {
  const ch = buf.getChannelData(0), n = ch.length, bytes = n * 2;
  const v = new DataView(new ArrayBuffer(44 + bytes));
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + bytes, true); s(8, "WAVE"); s(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, "data"); v.setUint32(40, bytes, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, ch[i])) * 0x7fff, true);
  return new Blob([v.buffer], { type: "audio/wav" });
}
