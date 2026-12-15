// Regenerar la voz con los cambios: ↻ Regenerar toda la voz (con confirmación), ↻ por escena
// y escenas con texto editado que piden grabarse otra vez.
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
r.noStudioView = !(await page.$("#view-studio")) && !(await page.$("#btn-studio"));
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("btn-generate").textContent.includes("Grabar voz"), null, { timeout: 60000, polling: 250 });
const said = () => page.evaluate(() => window.__spoken.length);
const waitStatus = async (re, ms = 90000) => { for (let k = 0; k < ms / 500; k++) { if (re.test(await page.textContent("#voice-status"))) return; await page.waitForTimeout(500); } throw new Error("no llegó: " + re); };
await page.click("#btn-generate");
await waitStatus(/lista en/);
r.labelDone = await page.textContent("#btn-generate");
r.redoVisible = await page.$$eval("#sections .scene .scene-redo", (b) => b.filter((x) => !x.hidden).length);
// Regenerar todo (2 clics)
let n0 = await said();
await page.click("#btn-generate");
r.confirmLabel = await page.textContent("#btn-generate");
r.confirmMsg = await page.textContent("#voice-status");
await page.click("#btn-generate");
await waitStatus(/lista en/);
r.regenAll = (await said()) - n0;
r.scenes = await page.$$eval("#sections .scene", (e) => e.length);
// Regenerar una sola escena
n0 = await said();
await page.click("#sections .scene .scene-redo >> nth=1");
await waitStatus(/lista en 1 escena/);
r.regenOne = (await said()) - n0;
r.oneMsg = await page.textContent("#voice-status");
// Editar el texto de una escena: pide grabar solo esa
await page.fill("#sections .scene .scene-text >> nth=2", "Un texto nuevo para esta escena, editado a mano.");
r.labelAfterEdit = await page.textContent("#btn-generate");
n0 = await said();
await page.click("#btn-generate");
await waitStatus(/lista en 1 escena/);
r.spokeEdited = await page.evaluate((n) => window.__spoken.slice(n).map((x) => x.text).join(" "), n0);
r.labelFinal = await page.textContent("#btn-generate");
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
