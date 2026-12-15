// Voz del navegador: "Google español" predeterminada y "■ Detener grabación" a la mitad (video largo y short).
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
      window.__spoken.push({ text: u.text, voice: u.voice?.name });
      ac.resume();
      const o = ac.createOscillator(); o.frequency.value = 180; o.connect(dest); o.start();
      const t = setTimeout(() => { o.stop(); current = null; u.onend?.(); }, 1200);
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
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("script-status").textContent.includes("Guion listo"), null, { polling: 250 });
r.tabs = await page.$$eval(".tab", (t) => t.filter((x) => !x.hidden).map((x) => x.textContent.trim()));
r.firstVoice = await page.$eval("#in-browser-voice", (s) => s.options[0].textContent);
r.selected = await page.$eval("#in-browser-voice", (s) => s.selectedOptions[0].textContent);
r.label = await page.textContent("#btn-generate");
// Video largo: 5 escenas (saludo + 3 + despedida), ~1.6 s cada una → detener a los ~3.5 s.
await page.click("#btn-generate");
await page.waitForTimeout(3500);
r.duringLabel = await page.textContent("#btn-generate");
await page.click("#btn-generate"); // ■ Detener grabación
await page.waitForFunction(() => document.getElementById("btn-stop-job").hidden, null, { polling: 250, timeout: 15000 });
await page.waitForTimeout(300);
r.longStatus = await page.textContent("#voice-status");
r.longVoiced = await page.textContent("#voice-meta");
r.afterLabel = await page.textContent("#btn-generate");
r.spokenWith = [...new Set(await page.evaluate(() => window.__spoken.map((x) => x.voice)))];
// Short: crear desde el video y detener con el botón flotante.
await page.click("#btn-make-short");
await page.waitForFunction(() => document.getElementById("script-status").textContent.startsWith("Short listo"), null, { polling: 250 });
await page.click("#btn-generate");
await page.waitForTimeout(2000);
await page.click("#btn-stop-job");
await page.waitForFunction(() => document.getElementById("btn-stop-job").hidden, null, { polling: 250, timeout: 15000 });
await page.waitForTimeout(300);
r.shortStatus = await page.textContent("#voice-status");
r.shortVoiced = await page.textContent("#voice-meta");
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
