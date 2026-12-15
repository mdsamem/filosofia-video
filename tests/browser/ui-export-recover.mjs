// Exportación robusta: simula que el navegador pierde el lienzo (VideoFrame → "Invalid source state")
// en varios cuadros; el MP4 debe terminarse igual.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const mp3 = readFileSync(process.env.VOICE_MP3 ?? "tests/browser/voice.mp3");
writeFileSync("/tmp/apuntes.pdf", "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, permissions: ["microphone"] });
await ctx.addInitScript(() => {
  const Real = window.VideoFrame;
  let n = 0;
  window.__lost = 0;
  window.VideoFrame = function (src, init) {
    n++;
    const isCanvas = src && (src instanceof OffscreenCanvas || src instanceof HTMLCanvasElement);
    if (isCanvas && (n === 20 || n === 21 || n === 200)) { window.__lost++; throw new DOMException("Failed to construct 'VideoFrame': Invalid source state.", "InvalidStateError"); }
    return new Real(src, init);
  };
  window.VideoFrame.prototype = Real.prototype;
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
let pdfBody = null, ttsCalls = 0;
await page.route("https://cdn.jsdelivr.net/**", (r) => r.abort()); // sin internet: fuerza el respaldo (Claude lee el PDF)
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "claude-sonnet-5-5", tts: null, voices: [], ttsDeprecation: null }) });
  if (url.endsWith("/api/pdf")) {
    pdfBody = JSON.parse(route.request().postData());
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "Spinoza y el conatus", argument: "Según los apuntes, Spinoza sostiene que cada cosa se esfuerza por perseverar en su ser; ese esfuerzo es el conatus.", gaps: "", files: ["apuntes.pdf"] }) });
  }
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza y el conatus", hook: "h", sections: [{ heading: "La pregunta", goal: "g" }, { heading: "El esfuerzo", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) {
    const { index } = JSON.parse(route.request().postData());
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: `Escena ${index + 1}A: ¿qué significa perseverar en el propio ser?`, onScreenText: "Conatus", mood: "misterio" }, { narration: `Escena ${index + 1}B: el deseo es la esencia misma del ser humano.`, onScreenText: "Deseo", mood: "revelacion" }] }) });
  }
  if (url.endsWith("/api/tts")) { ttsCalls++; return route.fulfill({ status: 503, body: "{}" }); }
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const warningHidden = await page.isHidden("#config-warning");
const voiceFieldHidden = await page.isHidden("#field-voice");
// 1. PDF.
await page.fill("#in-argument", "Enfócate en la Ética");
await page.setInputFiles("#in-pdf", "/tmp/apuntes.pdf");
await page.waitForFunction(() => document.getElementById("pdf-status").textContent.startsWith("Listo"), null, { polling: 250, timeout: 20000 });
const argument = await page.inputValue("#in-argument");
// 2. Guion.
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("script-status").textContent.includes("Guion listo"), null, { polling: 250 });
const step4Before = await page.isVisible("#preview-missing") && await page.isHidden("#preview-ready");
const exportLabel = (await page.textContent("#btn-export")).trim();
// 3. Audio: escena 1 grabada con el micrófono (falso), escena 2 audio subido, el resto solo texto.
await page.click(".scene .scene-rec >> nth=0");
await page.waitForTimeout(1500);
await page.click(".scene .scene-rec >> nth=0");
await page.waitForFunction(() => document.querySelectorAll(".scene .scene-audio")[0].textContent.includes("tu voz"), null, { polling: 250, timeout: 10000 });
await page.setInputFiles(".scene .scene-file >> nth=1", { name: "voz.mp3", mimeType: "audio/mpeg", buffer: mp3 });
await page.waitForFunction(() => document.querySelectorAll(".scene .scene-audio")[1].textContent.includes("audio"), null, { polling: 250, timeout: 10000 });
await page.click("#btn-silent-2");
await page.waitForSelector("#preview-ready:not([hidden])");
const labels = await page.$$eval(".scene .scene-audio", (els) => els.map((e) => e.textContent));
// Editar texto de una escena "solo texto" ajusta su duración y no la deja sin audio.
await page.fill(".scene .scene-text >> nth=3", "Una frase mucho más larga para comprobar que la duración de lectura cambia cuando el texto crece bastante más.");
const edited = await page.textContent(".scene .scene-audio >> nth=3");
// 4. Vista previa y exportación.
await page.click("#btn-play");
await page.waitForTimeout(1000);
await page.click("#btn-play");
await page.screenshot({ path: "/tmp/out-recover.png", fullPage: true });
await page.click("#btn-export");
await page.waitForSelector("#download a", { timeout: 120000 });
const dlText = await page.textContent("#download a");
const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download a")]);
await download.saveAs("/tmp/out-recover.mp4");
console.log("LOST", await page.evaluate(() => window.__lost));
console.log(JSON.stringify({ step4Before, exportLabel, warningHidden, voiceFieldHidden, pdfSent: { texts: pdfBody.texts.length, pdfs: pdfBody.pdfs.map((p) => p.name), focus: pdfBody.focus }, argument, labels, edited, dlText, ttsCalls, errors }, null, 1));
await browser.close();
