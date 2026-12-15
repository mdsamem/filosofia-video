// Voces del propio navegador (Web Speech API). En Microsoft Edge incluyen voces neuronales
// gratuitas de alta calidad ("Microsoft Jorge/Dalia Online (Natural)", etc.).
// El navegador no entrega el audio de estas voces a la página, así que se graba compartiendo
// el audio (pantalla completa + "Compartir audio del sistema") mientras la voz lee cada escena.

/** Chrome y Edge solo comparten el audio del sistema en Windows y ChromeOS. */
export const systemAudioPossible = () => !/Mac|iPhone|iPad|Linux|Android/i.test(navigator.userAgentData?.platform || navigator.platform || "") || /CrOS/.test(navigator.userAgent);

export const supported = () => typeof speechSynthesis !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

/** Voces en español, primero las neuronales ("Natural"/"Online") y las de México. */
export async function spanishBrowserVoices() {
  if (typeof speechSynthesis === "undefined") return [];
  let list = speechSynthesis.getVoices();
  if (!list.length) {
    await new Promise((r) => {
      const done = () => r();
      speechSynthesis.addEventListener("voiceschanged", done, { once: true });
      setTimeout(done, 2500);
    });
    list = speechSynthesis.getVoices();
  }
  // Primero “Google español” (la predeterminada), luego otras de Google, luego las naturales de Edge.
  const score = (v) =>
    /^google español$/i.test(v.name.trim()) ? 0
    : /google/i.test(v.name) ? 10 + (/MX|US|419/i.test(v.lang) ? 0 : 1)
    : /natural/i.test(v.name) ? 20 + (/MX|US|419/i.test(v.lang) ? 0 : 1)
    : /online|neural/i.test(v.name) ? 30
    : 40;
  return list
    .filter((v) => /^es([-_]|$)/i.test(v.lang))
    .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name))
    .map((v) => ({ id: v.voiceURI || v.name, name: v.name, lang: v.lang, natural: /natural/i.test(v.name), voice: v }));
}

/** `deep` (0.8–1) baja el tono y la velocidad, como en la voz gratis. */
const params = (deep) => ({ rate: Math.max(0.6, 0.55 + deep * 0.45), pitch: Math.max(0.5, 1 - (1 - deep) * 2.5) });

/**
 * Trozos cortos para la voz: Chrome corta las voces de Google (en línea) cuando un solo
 * enunciado dura más de ~15 s — por eso se perdía el final de las frases largas (muy comunes en
 * guiones hechos con otra IA). Cada trozo tiene como máximo ~150 caracteres (≈ 10 s): se corta
 * entre frases, luego en comas/punto y coma/dos puntos, y si no queda otra, entre palabras.
 */
export function sentences(text, max = 150) {
  const clean = String(text).replace(/[*_#>`]/g, "").replace(/\s+/g, " ").trim();
  const parts = clean.match(/[^.!?…]+[.!?…]*["”»)]*\s*/g) ?? [];
  const pieces = [];
  for (const p of parts) {
    if (p.length <= max) { pieces.push(p); continue; }
    // frase larga: por comas, punto y coma, dos puntos o rayas
    let cur = "";
    for (const c of p.match(/[^,;:—–]+[,;:—–]*\s*/g) ?? [p]) {
      if (cur && (cur + c).length > max) { pieces.push(cur); cur = ""; }
      if (c.length > max) {
        for (const w of c.split(/(\s+)/)) {
          if (cur && (cur + w).length > max) { pieces.push(cur); cur = ""; }
          cur += w;
        }
      } else cur += c;
    }
    if (cur.trim()) pieces.push(cur);
  }
  // Une trozos cortos seguidos sin pasar del máximo.
  const out = [];
  for (const p of pieces) {
    if (out.length && (out.at(-1) + p).length <= max) out[out.length - 1] += p;
    else out.push(p);
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Lee el texto en voz alta y espera a que termine.
 *  Los trozos se dicen UNO POR UNO (no todos en cola): así Chrome no los corta ni se “atora”.
 *  `opts` ({rate, pitch}) reemplaza el tono del deslizador (lo usa SAM Voice Studio). */
export function say(text, voice, deep = 0.9, opts = null) {
  speechSynthesis.cancel();
  const chunks = sentences(text);
  const { rate, pitch } = opts?.rate ? { rate: opts.rate, pitch: opts.pitch ?? 1 } : params(deep);
  return new Promise((resolve, reject) => {
    let i = 0, done = false;
    const finish = (fn) => { if (!done) { done = true; fn(); } };
    const next = () => {
      if (done) return;
      if (i >= chunks.length) return finish(resolve);
      const c = chunks[i++];
      const u = new SpeechSynthesisUtterance(c);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = "es-MX";
      u.rate = rate;
      u.pitch = pitch;
      // Vigilante: si la voz nunca avisa que terminó, se sigue (con margen amplio).
      const guard = setTimeout(() => { if (!done) next(); }, 8000 + (c.length / Math.max(0.5, rate)) * 110);
      u.onend = () => { clearTimeout(guard); setTimeout(next, 60); };
      u.onerror = (e) => {
        clearTimeout(guard);
        if (e.error === "interrupted" || e.error === "canceled") return finish(resolve);
        finish(() => reject(new Error(`La voz del navegador falló (${e.error}).`)));
      };
      speechSynthesis.speak(u);
    };
    if (!chunks.length) return resolve();
    next();
  });
}

/** Pide compartir el audio del sistema. Devuelve un objeto para grabar escenas y `stop()`. */
export async function startCapture() {
  let display;
  try {
    display = await navigator.mediaDevices.getDisplayMedia({
      // Sugiere "Toda la pantalla", que es la única opción que trae el audio de las voces.
      video: { displaySurface: "monitor" },
      monitorTypeSurfaces: "include",
      preferCurrentTab: false,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: "include",
      selfBrowserSurface: "include",
    });
  } catch {
    throw new Error("No se dio permiso para compartir. Vuelve a intentarlo y elige “Pantalla completa” con “Compartir audio del sistema”.");
  }
  const audio = display.getAudioTracks();
  const surface = display.getVideoTracks()[0]?.getSettings?.().displaySurface;
  if (surface === "browser" || surface === "window") {
    display.getTracks().forEach((t) => t.stop());
    throw new Error(surface === "browser"
      ? "Compartiste solo una pestaña: el audio de las voces del navegador no pasa por ahí. Vuelve a intentarlo, elige la opción “Toda la pantalla” y activa “Compartir también el audio del sistema”."
      : "Compartiste una ventana: así no se comparte el audio. Vuelve a intentarlo, elige “Toda la pantalla” y activa “Compartir también el audio del sistema”.");
  }
  if (!audio.length) {
    display.getTracks().forEach((t) => t.stop());
    throw new Error("No se compartió el audio. Al elegir “Toda la pantalla”, activa el interruptor “Compartir también el audio del sistema” (abajo a la izquierda del cuadro).");
  }
  const stream = new MediaStream(audio);
  // Medidor del audio compartido: sirve para no cortar la grabación antes de que la voz termine.
  let meterCtx = null, analyser = null;
  try {
    meterCtx = new AudioContext();
    analyser = meterCtx.createAnalyser();
    analyser.fftSize = 2048;
    meterCtx.createMediaStreamSource(stream).connect(analyser);
  } catch {}
  const level = () => {
    if (!analyser) return 0;
    const d = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(d);
    let s = 0;
    for (const x of d) s += x * x;
    return Math.sqrt(s / d.length);
  };
  /**
   * Espera a que la voz termine de verdad: Google español avisa “terminé” antes de que el
   * último sonido salga por las bocinas y llegue a la grabación (por eso se cortaba la última
   * letra). Espera ≥ 0.7 s y luego hasta 0.45 s seguidos de silencio (máximo 3 s).
   */
  async function waitTail() {
    const t0 = performance.now();
    let quietSince = null;
    while (performance.now() - t0 < 3000) {
      await new Promise((r) => setTimeout(r, 40));
      const now = performance.now();
      if (level() > 0.002) quietSince = null;
      else quietSince ??= now;
      if (now - t0 >= 700 && quietSince !== null && now - quietSince >= 450) return;
      if (!analyser && now - t0 >= 1000) return;
    }
  }
  const stop = () => {
    display.getTracks().forEach((t) => t.stop());
    try { meterCtx?.close(); } catch {}
  };
  /** Graba mientras la voz lee el texto. */
  async function record(text, voice, deep, opts = null) {
    const mr = new MediaRecorder(stream);
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => (mr.onstop = r));
    mr.start();
    await new Promise((r) => setTimeout(r, 150));
    try {
      await say(text, voice, deep, opts);
      await waitTail();
    } finally {
      await new Promise((r) => setTimeout(r, 120));
      mr.stop();
      await stopped;
    }
    return new Blob(chunks, { type: mr.mimeType || "audio/webm" });
  }
  return { record, stop, active: () => audio[0].readyState === "live" };
}

/** Recorta silencio al inicio y al final (el audio grabado trae márgenes).
 *  Mide por ventanas de 10 ms (no muestra por muestra) y deja margen amplio al final,
 *  para no comerse las consonantes suaves con que terminan las palabras (s, f, j…). */
export function trimSilence(buf, threshold = 0.004) {
  const ch = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.max(1, Math.round(sr * 0.01));
  const n = Math.floor(ch.length / hop);
  const rms = (f) => { let s = 0; for (let i = f * hop, e = i + hop; i < e; i++) s += ch[i] * ch[i]; return Math.sqrt(s / hop); };
  const thr = threshold * 0.35; // ≈ el mismo umbral, medido en promedio
  let a = 0, b = n - 1;
  while (a < b && rms(a) < thr) a++;
  while (b > a && rms(b) < thr) b--;
  return [Math.max(0, (a - 6) * hop), Math.min(ch.length, (b + 1) * hop + Math.floor(sr * 0.18))];
}

/** Nivel medio de la grabación (para saber si de verdad se oyó algo). */
export function loudness(buf) {
  const d = buf.getChannelData(0);
  let sum = 0;
  for (let i = 0; i < d.length; i += 8) sum += d[i] * d[i];
  return Math.sqrt(sum / Math.max(1, d.length / 8));
}
