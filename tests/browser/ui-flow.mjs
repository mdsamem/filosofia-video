import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const mp3 = readFileSync("process.env.VOICE_MP3 ?? "tests/browser/voice.mp3"");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
let ttsCalls = 0;
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  const pw = route.request().headers()["x-app-password"];
  if (pw !== "clave") return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Contraseña incorrecta." }) });
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "claude-sonnet-5-5", tts: "openai", voices: ["onyx", "cedar"], ttsDeprecation: "OpenAI retirará gpt-4o-mini-tts el 6 de enero de 2027; después usa ElevenLabs." }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Deleuze y las líneas de fuga", hook: "h", sections: [{ heading: "La pregunta", goal: "g" }, { heading: "El deseo", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) {
    const { index } = JSON.parse(route.request().postData());
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: `Escena ${index + 1}A: ¿qué deseamos cuando deseamos escapar?`, onScreenText: "Líneas de fuga", mood: "misterio" }, { narration: `Escena ${index + 1}B: el deseo es producción, no carencia.`, onScreenText: "Deseo", mood: "revelacion" }] }) });
  }
  if (url.endsWith("/api/tts")) { ttsCalls++; return route.fulfill({ contentType: "audio/mpeg", body: mp3 }); }
  route.fulfill({ status: 404, body: "" });
});
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.goto("http://localhost:4173/");
// 1. Contraseña incorrecta, luego la buena.
await page.fill("#login-password", "mala");
await page.click("#form-login button");
await page.waitForSelector("#login-error:not([hidden])");
const loginErr = await page.textContent("#login-error");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const warning = await page.textContent("#config-warning");
// 2. Guion.
await page.fill("#in-argument", "Lectura filosófica de las drogas desde Deleuze y Guattari: deseo y líneas de fuga.");
await page.fill("#in-channel", "Filosofía Líquida");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.querySelectorAll(".scene").length === 4);
await page.waitForFunction(() => document.getElementById("script-status").textContent.includes("Guion listo"));
const meta = await page.textContent("#script-meta");
// Edición de una escena.
await page.fill(".scene .scene-key >> nth=0", "Líneas de fuga editado");
// 3. Voz.
await page.click("#btn-voice");
await page.waitForSelector("#card-preview:not([hidden])", { timeout: 30000 });
await page.waitForFunction(() => document.getElementById("voice-status").textContent.includes("Voz lista"), null, { timeout: 30000 });
// 4. Vista previa.
await page.click("#btn-play");
await page.waitForTimeout(1500);
await page.click("#btn-play");
const time = await page.textContent("#time");
await page.screenshot({ path: "tests/browser/out-ui.png", fullPage: true });
// 5. Exportación.
await page.click("#btn-export");
await page.waitForSelector("#download a", { timeout: 120000 });
const dlText = await page.textContent("#download a");
const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download a")]);
await download.saveAs("tests/browser/out-ui.mp4");
// 6. Persistencia: recargar y ver el proyecto.
await page.reload();
await page.waitForSelector("#view-app:not([hidden])");
await page.waitForFunction(() => document.querySelectorAll(".scene").length === 4);
const persisted = await page.inputValue(".scene .scene-key >> nth=0");
const listed = await page.textContent("#project-list");
console.log(JSON.stringify({ loginErr, warning: warning.trim().slice(0, 80), meta, ttsCalls, time, dlText, persisted, listed: listed.trim(), errors }, null, 1));
await browser.close();
