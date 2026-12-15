import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const mp3 = readFileSync("tests/browser/voice.mp3");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => {
  // Cuenta fuentes de audio sonando (Web Audio y <audio>).
  window.__live = new Set();
  const st = AudioBufferSourceNode.prototype.start, sp = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (...a) { if (this.context instanceof AudioContext) { window.__live.add(this); this.addEventListener("ended", () => window.__live.delete(this)); } return st.apply(this, a); };
  AudioBufferSourceNode.prototype.stop = function (...a) { window.__live.delete(this); return sp.apply(this, a); };
  const pl = HTMLMediaElement.prototype.play, pa = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.play = function () { if (!(this instanceof HTMLVideoElement)) { window.__live.add(this); this.addEventListener("ended", () => window.__live.delete(this)); } return pl.call(this); };
  HTMLMediaElement.prototype.pause = function () { window.__live.delete(this); return pa.call(this); };
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route("https://cdn.jsdelivr.net/**", (r) => r.abort());
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: null, voices: [] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: "¿Qué es el conatus? Es el esfuerzo por perseverar en el ser.", onScreenText: "Conatus", mood: "misterio" }] }) });
  if (url.endsWith("/api/tts")) return route.fulfill({ contentType: "audio/mpeg", body: mp3 });
  route.fulfill({ status: 404, body: "" });
});
const live = () => page.evaluate(() => window.__live.size);
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("script-status").textContent.includes("Guion listo"), null, { polling: 250 });
// Voz: un audio propio en la primera escena y el resto como solo texto.
await page.click(".tab[data-method=manual]");
await page.setInputFiles(".scene .scene-file >> nth=0", { name: "voz.mp3", mimeType: "audio/mpeg", buffer: mp3 });
await page.waitForFunction(() => document.querySelectorAll(".scene .scene-audio")[0].textContent.includes("audio"), null, { polling: 250 });
await page.click("#btn-silent");
await page.waitForSelector("#preview-ready:not([hidden])");
// Elegir otra música (invalida) y pulsar ▶ tres veces seguidas mientras prepara.
await page.click(".music-opt[data-id=piano-vals]");
await page.click("#btn-play");
const label1 = await page.textContent("#btn-play");
if (label1 === "…") await page.click("#btn-play", { force: true }); // segundo clic impaciente mientras dice "…"
await page.waitForFunction(() => document.getElementById("btn-play").textContent === "❚❚", null, { polling: 250, timeout: 60000 });
await page.waitForTimeout(800);
const r = { label1, playingSources: await live(), stopBtn: await page.isVisible("#btn-stop-sound") };
await page.click("#btn-play"); // pausa
await page.waitForTimeout(300);
r.afterPause = await live();
// ▶ de una escena y luego ■
await page.click(".scene .scene-play >> nth=0");
await page.waitForTimeout(300);
r.sceneBtn = await page.textContent(".scene .scene-play >> nth=0");
r.sceneLive = await live();
await page.click(".scene .scene-play >> nth=0");
r.afterSceneStop = await live();
// Audio de escena + botón rojo "Detener sonido"
await page.click(".scene .scene-play >> nth=0");
await page.waitForTimeout(300);
r.tryLive = await live();
await page.click("#btn-stop-sound");
r.afterStopAll = await live();
// Vista previa + Esc
await page.click("#btn-play");
await page.waitForTimeout(500);
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
r.afterEsc = await live();
r.playBtn = await page.textContent("#btn-play");
await page.click(".music-opt[data-id=piano-nocturno]");
await page.click("#btn-play");
r.labelWhileLoading = await page.textContent("#btn-play");
await page.click("#btn-play", { force: true });
await page.click("#btn-play", { force: true });
await page.waitForFunction(() => document.getElementById("btn-play").textContent === "❚❚", null, { polling: 250, timeout: 60000 });
await page.waitForTimeout(500);
r.liveAfterImpatient = await live();
await page.click("#btn-play");
await page.waitForTimeout(200);
r.liveAfterPause2 = await live();
console.log(JSON.stringify({ ...r, errors }));
await browser.close();
