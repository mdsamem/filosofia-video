// La última palabra no debe cortarse: la voz simulada avisa “terminé” (onend) 0.5 s ANTES de que
// su sonido acabe, como pasa con Google español. La grabación debe esperar al silencio real.
import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => {
  // Simula Chrome en Windows: voces de Google y de Microsoft, y audio del sistema compartido.
  Object.defineProperty(navigator, "platform", { get: () => "Win32" });
  Object.defineProperty(navigator, "userAgentData", { get: () => ({ platform: "Windows" }) });
  const ac = new AudioContext();
  let dest = ac.createMediaStreamDestination();
  const voices = [
    { name: "Microsoft Sabina - Spanish (Mexico)", lang: "es-MX", voiceURI: "sabina" },
    { name: "Google español de Estados Unidos", lang: "es-US", voiceURI: "g-us" },
    { name: "Google español", lang: "es-ES", voiceURI: "g-es" },
    { name: "Google US English", lang: "en-US", voiceURI: "g-en" },
  ];
  window.__spoken = [];
  let current = null;
  const synth = {
    getVoices: () => voices, addEventListener() {},
    cancel() { if (current) { clearTimeout(current.t); current.o.stop(); const u = current.u; current = null; u.onerror?.({ error: "canceled" }); } },
    speak(u) {
      window.__spoken.push({ text: u.text, voice: u.voice?.name, rate: u.rate, pitch: u.pitch });
      ac.resume();
      const o = ac.createOscillator(); o.frequency.value = 180; o.connect(dest); o.start();
      const t = setTimeout(() => u.onend?.(), 500); setTimeout(() => { o.stop(); if (current?.o === o) current = null; }, 1000);
      current = { o, t, u };
    },
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  navigator.mediaDevices.getDisplayMedia = async () => {
    dest = ac.createMediaStreamDestination(); // cada vez que se comparte, una captura nueva
    const c = document.createElement("canvas"); c.getContext("2d").fillRect(0, 0, 1, 1);
    const v = c.captureStream(1);
    return new MediaStream([...v.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  };
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
await page.route("https://cdn.jsdelivr.net/**", (r) => r.abort());
// (Playwright usa primero la ruta registrada al final.)
// Codificador MP3 simulado (en el sandbox no hay internet): misma interfaz que lamejs.
await page.route("https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js", (r) => r.fulfill({ contentType: "text/javascript", body: `window.lamejs = { Mp3Encoder: class { constructor(c, sr, kbps) { window.__lame = { c, sr, kbps, samples: 0 }; } encodeBuffer(l, r) { window.__lame.samples += l.length; if (r.length !== l.length) throw new Error("L/R"); return new Int8Array(Math.ceil(l.length / 8)); } flush() { return new Int8Array(16); } } };` }));
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: null, voices: [] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }, { heading: "C", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: "Una escena breve sobre el conatus.", onScreenText: "Conatus", mood: "misterio" }] }) });
  if (url.endsWith("/api/short")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "¿Desear es existir?", caption: "c", hashtags: ["#filosofia"], plan: { seconds: 60 }, scenes: [1, 2, 3, 4].map((i) => ({ narration: `Escena corta ${i}.`, onScreenText: `Idea ${i}`, mood: "calma" })) }) });
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
const r = await page.evaluate(async () => {
  const bv = await import("/js/browservoice.js");
  const vs = await import("/js/voicestudio.js");
  const { decode } = await import("/js/audio.js");
  const voice = speechSynthesis.getVoices()[0];
  const cap = await bv.startCapture();
  const blob = await cap.record("Hola, esto es una prueba", voice, 1, vs.RAW_OPTS);
  const buf = await decode(blob);
  const [a, b] = bv.trimSilence(buf);
  const take = await vs.cleanTake(blob, "silencio");
  // Frase muy larga (típica de guiones hechos con otra IA): se dice en trozos ≤ 150 caracteres, uno por uno.
  window.__spoken.length = 0;
  const larga = "La espera, entendida no como una simple pausa entre dos acontecimientos sino como una forma de habitar el tiempo que nos aleja de nosotros mismos, se ha convertido en la condición silenciosa de nuestra época, en la que todos aguardamos que algo externo venga a darle sentido a lo que hacemos cada día.";
  await bv.say(larga, voice, 1, vs.RAW_OPTS);
  const trozos = window.__spoken.map((x) => x.text);
  cap.stop();
  // tono de 1.0 s: debe quedar completo (≥ 0.95 s de sonido dentro del recorte)
  const d = buf.getChannelData(0), sr = buf.sampleRate;
  let first = -1, last = -1;
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.01) { if (first < 0) first = i; last = i; }
  return { trozos: trozos.map((t) => t.length), completo: trozos.join(" ") === larga, recorded: buf.duration.toFixed(2), sound: ((last - first) / sr).toFixed(2), trimmedKeepsEnd: b >= last, take: take.duration.toFixed(2) };
});
console.log(JSON.stringify({ ...r, errors }, null, 1));
if (Number(r.sound) < 0.9 || !r.trimmedKeepsEnd || !r.completo || r.trozos.some((n) => n > 150)) { console.error("FALLA: se cortó el final de la voz"); process.exitCode = 1; }
await browser.close();
