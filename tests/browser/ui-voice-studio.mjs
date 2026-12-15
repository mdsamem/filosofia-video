// SAM VOICE STUDIO: estilos, emoción, pausas, música, ■ Detener, WAV/MP3 y estilo SAM en el paso 3.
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
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: null, voices: [] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }, { heading: "C", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: "Una escena breve sobre el conatus.", onScreenText: "Conatus", mood: "misterio" }] }) });
  if (url.endsWith("/api/short")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "¿Desear es existir?", caption: "c", hashtags: ["#filosofia"], plan: { seconds: 60 }, scenes: [1, 2, 3, 4].map((i) => ({ narration: `Escena corta ${i}.`, onScreenText: `Idea ${i}`, mood: "calma" })) }) });
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const r = {};
// Guion corto en el proyecto (para “Usar el guion del video abierto” y el paso 3).
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("btn-generate").textContent.includes("Grabar voz"), null, { timeout: 60000, polling: 250 });

await page.click("#btn-studio");
await page.waitForSelector("#view-studio:not([hidden])");
r.appHidden = await page.$eval("#view-app", (e) => e.hidden);
r.presets = await page.$$eval("#vs-voice option", (o) => o.map((x) => x.textContent));
r.emotions = await page.$$eval("#vs-emotion option", (o) => o.map((x) => x.textContent));
await page.waitForFunction(() => document.querySelector("#vs-base option")?.value);
r.base = await page.$eval("#vs-base", (s) => s.selectedOptions[0].textContent);
await page.click("#vs-from-project");
r.fromProject = (await page.inputValue("#vs-text")).slice(0, 60);
const text = "Desde los griegos, la filosofía comienza con el *asombro*. ¿Qué es pensar?\n\nPensar es detenerse. [pausa 2] Y mirar de nuevo…";
await page.fill("#vs-text", text);
await page.selectOption("#vs-voice", "profunda");
await page.selectOption("#vs-emotion", "misteriosa");
await page.selectOption("#vs-music", "piano");
await page.click("#vs-generate");
await page.waitForTimeout(800);
r.duringLabel = await page.textContent("#vs-generate");
await page.waitForFunction(() => document.getElementById("vs-status").textContent.startsWith("✓"), null, { timeout: 90000 });
r.status = await page.textContent("#vs-status");
r.info = await page.textContent("#vs-info");
r.spoken = await page.evaluate(() => window.__spoken.map((x) => `${x.text} @${x.rate.toFixed(2)}/${x.pitch.toFixed(2)}`));
r.audioDur = await page.$eval("#vs-audio", (a) => new Promise((res) => (a.readyState >= 1 ? res(a.duration) : (a.onloadedmetadata = () => res(a.duration)))));
// Chrome sin ventana a veces pierde la primera descarga de la sesión: una descarga de prueba la “despierta”.
await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), page.evaluate(() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["x"])); a.download = "probe.txt"; document.body.append(a); a.click(); })]);
const [wav] = await Promise.all([page.waitForEvent("download"), page.click("#vs-wav")]);
await wav.saveAs("/tmp/vs.wav");
r.wavName = wav.suggestedFilename();
const [mp3] = await Promise.all([page.waitForEvent("download"), page.click("#vs-mp3")]);
r.mp3Name = mp3.suggestedFilename();
r.lame = await page.evaluate(() => window.__lame);
r.mp3Status = await page.textContent("#vs-status");
// Cambiar el volumen de la música vuelve a mezclar sin volver a grabar.
const n1 = await page.evaluate(() => window.__spoken.length);
await page.$eval("#vs-music-vol", (e) => { e.value = "0.3"; e.dispatchEvent(new Event("change")); });
await page.waitForFunction(() => document.getElementById("vs-status").textContent.includes("nueva mezcla"));
r.remixNoRecord = (await page.evaluate(() => window.__spoken.length)) === n1;

// ■ Detener a la mitad: se conserva lo grabado.
await page.fill("#vs-text", Array.from({ length: 12 }, (_, i) => `Frase número ${i + 1} sobre el ser.`).join(" "));
await page.selectOption("#vs-music", "none");
await page.click("#vs-generate");
await page.waitForTimeout(3000);
await page.click("#vs-generate");
await page.waitForFunction(() => document.getElementById("vs-generate").textContent === "GENERAR NARRACIÓN", null, { timeout: 30000 });
r.stopStatus = await page.textContent("#vs-status");
r.stopInfo = await page.textContent("#vs-info");

// Volver y usar un estilo SAM en el paso 3.
await page.click("#vs-back");
await page.waitForSelector("#view-app:not([hidden])");
r.styleOptions = await page.$$eval("#in-sam-style option", (o) => o.length);
r.labelBefore = await page.textContent("#btn-generate");
await page.selectOption("#in-sam-style", "documental");
r.toneHidden = await page.$eval(".field.tone", (e) => e.hidden);
await page.evaluate(() => (window.__spoken.length = 0));
await page.click("#btn-generate");
await page.waitForFunction(() => document.getElementById("voice-status").textContent.includes("Voz natural lista"), null, { timeout: 60000 });
r.step3 = await page.textContent("#voice-meta");
r.step3Rates = [...new Set(await page.evaluate(() => window.__spoken.map((x) => x.rate.toFixed(2))))];
r.labelAfter = await page.textContent("#btn-generate");
await page.selectOption("#in-sam-style", "juvenil");
r.labelAfterChange = await page.textContent("#btn-generate");
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
