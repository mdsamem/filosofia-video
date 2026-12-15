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

function sentences(text) {
  const parts = String(text).replace(/[*_#>`]/g, "").replace(/\s+/g, " ").trim().match(/[^.!?…]+[.!?…]*\s*/g) ?? [];
  // Agrupa en trozos de hasta ~220 caracteres (algunas voces se cortan con textos muy largos).
  const out = [];
  for (const p of parts) {
    if (out.length && (out.at(-1) + p).length < 220) out[out.length - 1] += p;
    else out.push(p);
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Lee el texto en voz alta y espera a que termine.
 *  `opts` ({rate, pitch}) reemplaza el tono del deslizador (lo usa SAM Voice Studio). */
export function say(text, voice, deep = 0.9, opts = null) {
  speechSynthesis.cancel();
  const chunks = sentences(text);
  const { rate, pitch } = opts?.rate ? { rate: opts.rate, pitch: opts.pitch ?? 1 } : params(deep);
  return new Promise((resolve, reject) => {
    if (!chunks.length) return resolve();
    chunks.forEach((c, i) => {
      const u = new SpeechSynthesisUtterance(c);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = "es-MX";
      u.rate = rate;
      u.pitch = pitch;
      if (i === chunks.length - 1) u.onend = () => resolve();
      u.onerror = (e) => (e.error === "interrupted" || e.error === "canceled" ? resolve() : reject(new Error(`La voz del navegador falló (${e.error}).`)));
      speechSynthesis.speak(u);
    });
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
  const stop = () => display.getTracks().forEach((t) => t.stop());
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
    } finally {
      await new Promise((r) => setTimeout(r, 350));
      mr.stop();
      await stopped;
    }
    return new Blob(chunks, { type: mr.mimeType || "audio/webm" });
  }
  return { record, stop, active: () => audio[0].readyState === "live" };
}

/** Recorta silencio al inicio y al final (el audio grabado trae márgenes). */
export function trimSilence(buf, threshold = 0.004) {
  const ch = buf.getChannelData(0);
  let a = 0, b = ch.length - 1;
  while (a < b && Math.abs(ch[a]) < threshold) a++;
  while (b > a && Math.abs(ch[b]) < threshold) b--;
  const pad = Math.floor(buf.sampleRate * 0.08);
  return [Math.max(0, a - pad), Math.min(ch.length, b + pad)];
}

/** Nivel medio de la grabación (para saber si de verdad se oyó algo). */
export function loudness(buf) {
  const d = buf.getChannelData(0);
  let sum = 0;
  for (let i = 0; i < d.length; i += 8) sum += d[i] * d[i];
  return Math.sqrt(sum / Math.max(1, d.length / 8));
}
