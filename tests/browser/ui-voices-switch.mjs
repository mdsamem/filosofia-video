import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const mp3 = readFileSync("tests/browser/voice.mp3");
const land = readFileSync("/tmp/landscape.jpg");
// Simula la biblioteca Piper CON su defecto real: una sola sesión que no recarga el modelo al cambiar de voz.
const fakePiper = `
export class TtsSession {
  static _instance = null;
  constructor({ voiceId }) {
    if (TtsSession._instance) { TtsSession._instance.voiceId = voiceId; return TtsSession._instance; }
    this.voiceId = voiceId; this.loaded = voiceId; TtsSession._instance = this;
  }
  async predict(text) { (window.__piper ||= []).push(this.loaded); return await (await fetch("https://fake.local/v.mp3")).blob(); }
}
export async function predict({ text, voiceId }) { return new TtsSession({ voiceId }).predict(text); }
export async function voices() { return [{ key: "es_MX-claude-high" }, { key: "es_MX-ald-medium" }, { key: "es_ES-davefx-medium" }]; }
export async function stored() { return []; }`;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [], tts = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
await page.route("https://cdn.jsdelivr.net/npm/@mintplex-labs/**", (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: fakePiper }));
await page.route("https://fake.local/**", (r) => r.fulfill({ contentType: "audio/mpeg", headers: { "access-control-allow-origin": "*" }, body: mp3 }));
await page.route("https://commons.wikimedia.org/**", (route) => {
  const q = new URL(route.request().url()).searchParams.get("gsrsearch");
  const pages = {}; for (let i = 1; i <= 3; i++) pages[i] = { pageid: i, index: i, title: `File:${q} ${i}.jpg`, imageinfo: [{ thumburl: `https://upload.wikimedia.org/${encodeURIComponent(q)}-${i}.jpg`, thumbwidth: 1280, thumbheight: 853, width: 2560, height: 1706, mime: "image/jpeg", descriptionurl: `https://commons.wikimedia.org/wiki/${i}${encodeURIComponent(q)}`, extmetadata: { LicenseShortName: { value: "Public domain" }, Artist: { value: "Anónimo" } } }] };
  route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ query: { pages } }) });
});
await page.route("https://upload.wikimedia.org/**", (r) => r.fulfill({ contentType: "image/jpeg", headers: { "access-control-allow-origin": "*" }, body: land }));
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: "azure", voices: [{ id: "es-MX-BeatrizNeural", label: "Beatriz · México · mujer" }, { id: "es-MX-JorgeNeural", label: "Jorge · México · hombre" }, { id: "es-ES-AlvaroNeural", label: "Álvaro · España · hombre" }] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: "¿Qué es el conatus? Es el esfuerzo por perseverar en el ser.", onScreenText: "Conatus", mood: "misterio" }] }) });
  if (url.endsWith("/api/image-queries")) { const b = JSON.parse(route.request().postData()); return route.fulfill({ contentType: "application/json", body: JSON.stringify({ queries: b.scenes.map((_, i) => `query ${i}`) }) }); }
  if (url.endsWith("/api/tts")) { tts.push(JSON.parse(route.request().postData()).voice); return route.fulfill({ contentType: "audio/mpeg", body: mp3 }); }
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const r = {};
// ⚡ automático
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
r.stepperBefore = (await page.textContent("#stepper")).replace(/\s+/g, " ").trim();
await page.click("#btn-auto");
await page.waitForFunction(() => /Listo: revisa/.test(document.getElementById("script-status").textContent), null, { timeout: 90000 });
r.autoTts = [...tts];
r.stepperAfter = (await page.textContent("#stepper")).replace(/\s+/g, " ").trim();
r.label1 = await page.textContent("#btn-generate");
// Cambiar voz de Microsoft → regenera todas con la nueva
await page.selectOption("#in-voice", "es-ES-AlvaroNeural");
r.label2 = await page.textContent("#btn-generate");
tts.length = 0;
await page.evaluate(() => (document.getElementById("voice-status").textContent = ""));
await page.click("#btn-generate");
await page.waitForFunction(() => document.getElementById("voice-status").textContent.startsWith("Voz lista"), null, { timeout: 30000 });
r.afterSwitch = [...tts];
// Tab Gratis: 3 voces distintas con Probar → cada una con su modelo
await page.click(".tab[data-method=free]");
await page.waitForFunction(() => document.querySelectorAll("#in-local-voice option").length === 3);
for (const v of ["es_MX-claude-high", "es_MX-ald-medium", "es_ES-davefx-medium"]) {
  await page.selectOption("#in-local-voice", v);
  await page.click("#btn-try");
  await page.waitForFunction(() => document.getElementById("voice-status").textContent.startsWith("Así suena"), null, { timeout: 15000 });
  await page.click("#btn-stop-sound").catch(() => {});
}
r.piperModels = await page.evaluate(() => window.__piper);
r.label3 = await page.textContent("#btn-generate");
await page.evaluate(() => (document.getElementById("voice-status").textContent = ""));
await page.click("#btn-generate");
await page.waitForFunction(() => document.getElementById("voice-status").textContent.startsWith("Voz lista"), null, { timeout: 30000 });
r.labels = await page.$$eval(".scene .scene-audio", (e) => e.map((x) => x.textContent));
r.label4 = await page.textContent("#btn-generate");
await page.screenshot({ path: "/tmp/voice-tabs.png", clip: { x: 300, y: 0, width: 980, height: 900 } });
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
