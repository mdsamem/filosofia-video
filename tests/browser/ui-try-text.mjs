// Texto de prueba del paso 3 (▶ Probar dice lo que escribes).
// Voces Estudio SAM integradas en el paso 3: estilo por escena, re-grabación al cambiar ajustes,
// narración MP3/WAV, estilo para audios propios y ⚡ automático hasta el MP4.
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
await page.fill("#in-try-text", "Hoy *no* te rindes, soldado.");
await page.evaluate(() => (window.__spoken.length = 0));
await page.click("#btn-try");
await page.waitForFunction(() => document.getElementById("voice-status").textContent.startsWith("Así suena"), null, { timeout: 30000, polling: 250 });
r.tryStyled = await page.evaluate(() => window.__spoken.map((x) => x.text));
await page.keyboard.press("Escape"); // detiene la muestra que sigue sonando
await page.selectOption("#in-sam-style", "");
await page.evaluate(() => (window.__spoken.length = 0));
await page.click("#btn-try");
await page.waitForFunction(() => window.__spoken.length > 0, null, { timeout: 15000, polling: 250 });
r.tryNatural = await page.evaluate(() => window.__spoken.map((x) => x.text));
await page.keyboard.press("Escape");
await page.selectOption("#in-sam-style", "filosofica");
await page.reload();
await page.waitForSelector("#view-app:not([hidden])");
r.tryTextKept = await page.inputValue("#in-try-text");
await page.click(".project-card, .video-card >> nth=0").catch(() => {});
console.log(JSON.stringify({ ...r, errors }, null, 1)); await browser.close(); process.exit(0);
r.tabs = await page.$$eval(".tab", (t) => t.map((x) => x.textContent.trim()));
r.style = await page.$eval("#in-sam-style", (s) => s.selectedOptions[0].textContent);
r.emotion = await page.$eval("#in-sam-emotion", (s) => s.selectedOptions[0].textContent);
r.toneHidden = await page.$eval(".field.tone", (e) => e.hidden);
r.dlHiddenBefore = await page.$eval("#narration-dl", (e) => e.hidden);
await page.evaluate(() => (window.__spoken.length = 0));
await page.click("#btn-generate");
await page.waitForFunction(() => document.getElementById("voice-status").textContent.includes("lista en"), null, { timeout: 90000, polling: 250 });
r.status = await page.textContent("#voice-status");
r.meta = await page.textContent("#voice-meta");
r.utterances = await page.evaluate(() => window.__spoken.length);
r.rates = [...new Set(await page.evaluate(() => window.__spoken.map((x) => `${x.rate.toFixed(2)}/${x.pitch.toFixed(2)}`)))].slice(0, 4);
r.labelDone = await page.textContent("#btn-generate");
r.dlShown = !(await page.$eval("#narration-dl", (e) => e.hidden));
await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), page.evaluate(() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["x"])); a.download = "probe.txt"; document.body.append(a); a.click(); })]);
const [wav] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#btn-narr-wav")]);
await wav.saveAs("/tmp/narr.wav");
r.wavName = wav.suggestedFilename();
const [mp3] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#btn-narr-mp3")]);
r.mp3Name = mp3.suggestedFilename();
r.lame = await page.evaluate(() => window.__lame);
// Cambiar la emoción pide volver a grabar todas las escenas.
await page.selectOption("#in-sam-emotion", "intensa");
r.labelAfterEmotion = await page.textContent("#btn-generate");
await page.selectOption("#in-sam-emotion", "reflexiva");
r.labelBack = await page.textContent("#btn-generate");
// Natural: aparece el tono y se ocultan los controles de estilo.
await page.selectOption("#in-sam-style", "");
r.naturalTone = !(await page.$eval(".field.tone", (e) => e.hidden));
r.naturalHidesEmotion = await page.$eval("#in-sam-emotion", (e) => e.closest(".field").hidden);
await page.selectOption("#in-sam-style", "filosofica");
// Audio propio con estilo.
await page.click(".tab[data-method=manual]");
await page.check("#in-style-mine");
await page.setInputFiles(".scene .scene-file >> nth=1", "/home/claude/filosofia-video/tests/browser/voice.mp3").catch((e) => (r.uploadErr = e.message.slice(0, 120)));
await page.waitForTimeout(2500);
r.mineStatus = await page.textContent("#voice-status");
// ⚡ Todo automático en un video nuevo: guion → imágenes → voz con estilo → MP4.
await page.click("#btn-new");
await page.fill("#in-argument", "Heráclito y el río: todo fluye y nada permanece igual.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-auto");
await page.waitForFunction(() => /MP4 está en el paso 4|Revisa el paso 4|Faltó|Detenido/.test(document.getElementById("script-status").textContent), null, { timeout: 280000, polling: 500 });
r.auto = await page.textContent("#script-status");
r.autoLink = await page.$eval("#download", (d) => d.querySelector("a")?.download ?? null);
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
