// Director audiovisual: guion hecho con otra IA con etiquetas ([TÍTULO], [VOZ INTENSA], [PAUSA], [IMAGEN]…).
// Las etiquetas no se narran; cada escena lleva voz, imagen, cámara, transición y música; música automática.
import { chromium } from "playwright";
import { fallbackScenes } from "/home/claude/filosofia-video/netlify/lib/direction.mjs";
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
      const t = setTimeout(() => { o.stop(); current = null; u.onend?.(); }, 700);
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
const calls = { direct: 0, imageQueries: 0 };
const MUSIC = ["piano-minimal", "piano-minimal", "epico", "epico", "amanecer", "amanecer"];
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m" }) });
  if (url.endsWith("/api/direct")) {
    calls.direct++;
    const { block, index } = JSON.parse(route.request().postData());
    // El analizador real del servidor (plan sin IA) + búsqueda de imagen y música como haría Claude.
    const scenes = fallbackScenes(block).map((s, i) => ({ ...s, imageQuery: `test image ${index}-${i}`, music: MUSIC[(index * 2 + i) % MUSIC.length], musicIntensity: 50, camera: i % 2 ? "paneo" : "zoom lento", transition: i % 2 ? "corte" : "disolvencia", visual: "reloj antiguo sobre una mesa" }));
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "El arte de esperar", scenes, faithful: true, coverage: 100 }) });
  }
  if (url.endsWith("/api/image-queries")) { calls.imageQueries++; return route.fulfill({ contentType: "application/json", body: JSON.stringify({ queries: [] }) }); }
  route.fulfill({ status: 404, body: "" });
});
await page.route("https://commons.wikimedia.org/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ query: { pages: {} } }) }));
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const r = {};
const GUION = `[TÍTULO] El arte de esperar

[VOZ SUAVE] Pasamos años esperando que algún día nuestra vida comience. [PAUSA] Mientras tanto, los días pasan en silencio y nadie nos avisa.

[TÍTULO] La trampa del mañana
[VOZ INTENSA] Pero el mañana *nunca* llega. [ÉNFASIS] Hoy es tu vida. [IMAGEN: reloj antiguo]

[VOZ REFLEXIVA] Quizá vivir sea, simplemente, dejar de esperar.`;
await page.selectOption("#in-script-mode", "direct");
await page.fill("#in-argument", GUION);
await page.click("#btn-script");
for (let k = 0; k < 60 && !/Guion dirigido/.test(await page.textContent("#script-status")); k++) await page.waitForTimeout(1000);
r.status = await page.textContent("#script-status");
r.title = await page.inputValue("#in-title");
r.scenes = await page.$$eval("#sections .scene", (els) => els.filter((e) => !e.closest(".special")).map((e) => ({ text: e.querySelector(".scene-text").value, title: e.querySelector(".dir-title").value, voice: e.querySelector(".dir-voice").value, music: e.querySelector(".dir-music").value, cam: e.querySelector(".dir-camera").value, vis: e.querySelector(".dir-visual").textContent })));
r.noTagsNarrated = r.scenes.every((x) => !/T[ÍI]TULO|VOZ|IMAGEN|ÉNFASIS/.test(x.text));
r.musicAuto = await page.$eval(".music-opt.active", (e) => e.dataset.id);
// Imágenes: no se le pregunta a Claude, ya vienen en el guion dirigido.
await page.click("#btn-images");
await page.waitForFunction(() => /Listo|sin resultado|Detenido/.test(document.getElementById("images-status").textContent), null, { timeout: 60000, polling: 250 });
r.imageQueriesCalls = calls.imageQueries; // solo para el saludo y la despedida (las demás ya traen su búsqueda)
r.imgQuery = await page.$eval(".scene:not(.special) .img-q", (e) => e.value).catch(() => "");
// Voz con estilo + dirección por escena.
await page.click("#btn-generate");
await page.waitForFunction(() => document.getElementById("voice-status").textContent.includes("lista en"), null, { timeout: 120000, polling: 250 });
r.voice = await page.textContent("#voice-status");
r.spoken = await page.evaluate(() => window.__spoken.map((x) => x.text));
r.noTagsSpoken = r.spoken.every((t) => !/T[ÍI]TULO|VOZ|IMAGEN|ÉNFASIS|\[|\*/.test(t));
// Cambiar la voz de una escena: se aplica sin volver a grabar.
const n1 = r.spoken.length;
await page.selectOption("#sections .scene:not(.special) >> nth=0 >> .dir-voice", "dramatica");
await page.waitForFunction(() => /aplicada a 1 escena/.test(document.getElementById("voice-status").textContent), null, { timeout: 30000, polling: 250 });
r.restyle = await page.textContent("#voice-status");
r.noRecord = (await page.evaluate(() => window.__spoken.length)) === n1;
// Vista previa con música automática por partes y título de escena en pantalla.
await page.waitForSelector("#preview-ready:not([hidden])");
await page.$eval("#card-preview", (e) => e.scrollIntoView());
await page.click("#btn-play");
await page.waitForFunction(() => document.getElementById("time").textContent.startsWith("0:0") && !/0:00 \/ 0:00/.test(document.getElementById("time").textContent), null, { timeout: 280000, polling: 500 });
r.time = await page.textContent("#time");
await page.click("#btn-play").catch(() => {});
await page.$eval("#seek", (e) => { e.value = "420"; e.dispatchEvent(new Event("input", { bubbles: true })); });
await page.waitForTimeout(400);
await page.locator("#preview").screenshot({ path: "/tmp/director-preview.png" });
console.log(JSON.stringify({ ...r, calls, errors }, null, 1));
await browser.close();
