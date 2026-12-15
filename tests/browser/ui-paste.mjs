// Pegar texto: se quitan renglones vacíos, espacios de sobra y líneas cortadas; modos y Ctrl+Z.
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
await page.route("**/api/**", (r) => (r.request().url().endsWith("/api/config") ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m" }) }) : r.fulfill({ status: 404, body: "" })));
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const r = {};
const PEGADO = "El arte de esperar\r\n\r\n\r\nPasamos años esperando que algún día   nuestra vida\ncomience.\n\n\nMientras tanto, los días pasan.\n\n[VOZ INTENSA] Pero el mañana nunca llega.\n\n\nHoy es tu vida.  Y nada más.";
const paste = (sel, text) => page.$eval(sel, (el, text) => { el.focus(); const dt = new DataTransfer(); dt.setData("text/plain", text); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
await page.fill("#in-argument", "");
await paste("#in-argument", PEGADO);
r.clean = await page.inputValue("#in-argument");
r.note = await page.textContent("#paste-note");
r.count = await page.textContent("#arg-count");
// Ctrl+Z deshace la limpieza
await page.keyboard.press("Control+z");
r.undo = (await page.inputValue("#in-argument")).length;
// Modo "todo seguido"
await page.fill("#in-argument", "");
await page.selectOption("#in-paste-mode", "single");
await paste("#in-argument", PEGADO);
r.single = await page.inputValue("#in-argument");
// Modo "tal cual"
await page.fill("#in-argument", "");
await page.selectOption("#in-paste-mode", "raw");
await page.$eval("#in-argument", (el) => el.focus());
await paste("#in-argument", "a\n\n\nb");
r.rawDefaultPrevented = (await page.inputValue("#in-argument")) === ""; // el navegador pega por su cuenta (en el evento simulado no lo hace)
// Limpiar texto ya pegado, y mis propios Enter se respetan al escribir
await page.selectOption("#in-paste-mode", "clean");
await page.fill("#in-argument", "Una frase.\n\n\n\nOtra   frase.");
await page.click("#btn-clean-text");
r.cleaned = await page.inputValue("#in-argument");
await page.fill("#in-argument", "Mi párrafo.\n\nMi otro párrafo.");
r.typed = await page.inputValue("#in-argument");
r.modeKept = await page.evaluate(() => localStorage.getItem("fv-paste-mode"));
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
