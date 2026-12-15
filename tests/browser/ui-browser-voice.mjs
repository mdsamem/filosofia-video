import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => {
  // Simula Edge en Windows: voces neuronales y audio del sistema compartido.
  Object.defineProperty(navigator, "platform", { get: () => "Win32" });
  Object.defineProperty(navigator, "userAgentData", { get: () => ({ platform: "Windows" }) });
  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  const voices = [
    { name: "Microsoft Raul - Spanish (Mexico)", lang: "es-MX", voiceURI: "raul" },
    { name: "Microsoft Jorge Online (Natural) - Spanish (Mexico)", lang: "es-MX", voiceURI: "jorge" },
    { name: "Microsoft Aria Online (Natural) - English", lang: "en-US", voiceURI: "aria" },
  ];
  window.__spoken = [];
  const synth = {
    getVoices: () => voices, addEventListener() {}, cancel() {},
    speak(u) {
      window.__spoken.push({ text: u.text, voice: u.voice?.name, rate: u.rate, pitch: u.pitch });
      ac.resume();
      const o = ac.createOscillator(); o.frequency.value = 180; o.connect(dest); o.start();
      const ms = 400 + u.text.length * 15;
      setTimeout(() => { o.stop(); u.onend?.(); }, ms);
    },
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  navigator.mediaDevices.getDisplayMedia = async () => {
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
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: "openai", voices: ["onyx"] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: "¿Qué es el conatus? Es el esfuerzo por perseverar en el ser.", onScreenText: "Conatus", mood: "misterio" }] }) });
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const warning = (await page.textContent("#config-warning")).trim();
await page.waitForFunction(() => document.querySelectorAll("#in-browser-voice option").length === 2);
const options = await page.$$eval("#in-browser-voice option", (o) => o.map((x) => x.textContent));
const hint = await page.textContent("#browser-voice-hint");
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("script-status").textContent.includes("Guion listo"), null, { polling: 250 });
await page.click(".tab[data-method=edge]");
await page.click("#btn-generate");
for (let i=0;i<12;i++){ await page.waitForTimeout(2500); const st=await page.textContent("#voice-status"); if (/Voz natural lista|quedaron/.test(st)) break; }
const status = await page.textContent("#voice-status");
const labels = await page.$$eval(".scene .scene-audio", (els) => els.map((e) => e.textContent));
const spoken = await page.evaluate(() => window.__spoken);
await page.click("#btn-export");
await page.waitForSelector("#download a", { timeout: 120000 });
const dl = await page.textContent("#download a");
console.log(JSON.stringify({ warning, options, hint, status, labels, spoken: spoken.slice(0, 2), dl, errors }, null, 1));
await browser.close();
