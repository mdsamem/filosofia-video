import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const mp3 = readFileSync("tests/browser/voice.mp3");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [], tts = [];
let sectionCalls = 0;
page.on("pageerror", (e) => errors.push(e.stack));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
await page.route("https://cdn.jsdelivr.net/**", (r) => r.abort());
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: "azure", voices: [{ id: "es-MX-JorgeNeural", label: "Jorge · México · hombre" }] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }, { heading: "C", goal: "g" }, { heading: "D", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) { sectionCalls++; await new Promise((r) => setTimeout(r, 1500)); return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: `Escena de la sección ${sectionCalls}.`, onScreenText: "Idea", mood: "misterio" }] }) }).catch(() => {}); }
  if (url.endsWith("/api/tts")) { tts.push(JSON.parse(route.request().postData()).text); return route.fulfill({ contentType: "audio/mpeg", body: mp3 }); }
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
const r = {};
r.noOpenAi = (await page.content()).includes("OpenAI") === false;
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
// 1) Detener a mitad del guion
await page.click("#btn-script");
await page.waitForTimeout(2200);
r.stopVisible = await page.isVisible("#btn-stop-job");
await page.click("#btn-stop-job");
await page.waitForFunction(() => !document.getElementById("btn-stop-job").offsetParent, null, { timeout: 10000 });
r.scriptStatus = await page.textContent("#script-status");
r.sectionsFilled = await page.$$eval("#sections .section:not(.special)", (els) => els.map((e) => e.querySelectorAll(".scene").length));
r.sectionCallsAtStop = sectionCalls;
await page.waitForTimeout(2000);
r.sectionCallsLater = sectionCalls;
// 2) Saludo y despedida
r.specials = await page.$$eval(".section.special .scene-text", (t) => t.map((x) => x.value));
await page.fill(".section.special.greeting .scene-text", "Bienvenidos a Filosofía Líquida, soy Sam.");
await page.click(".section.special.greeting .sp-save");
r.savedDefault = await page.evaluate(() => localStorage.getItem("fv-greeting"));
await page.fill(".section.special.farewell .scene-text", "");
// generar voz: debe narrar el saludo primero y NO la despedida vacía; detener a la mitad (3.2 s entre escenas)
await page.click("#btn-generate");
await page.waitForTimeout(1500);
await page.click("#btn-stop-job");
await page.waitForFunction(() => !document.getElementById("btn-stop-job").offsetParent, null, { timeout: 15000 });
await page.waitForTimeout(300); r.voiceStatus = await page.textContent("#voice-status");
r.ttsTexts = [...tts];
// 3) nuevo video: toma el saludo guardado
await page.click("#btn-new");
await page.waitForTimeout(500);
await page.fill("#in-argument", "Nietzsche y el eterno retorno como prueba de amor a la vida.");
await page.selectOption("#in-minutes", "3");
// 4) ⚡ automático y detener
sectionCalls = 0;
await page.click("#btn-auto");
await page.waitForTimeout(2500);
await page.click("#btn-stop-job");
await page.waitForFunction(() => !document.getElementById("btn-stop-job").offsetParent, null, { timeout: 15000 });
r.autoStatus = await page.textContent("#script-status");
r.newGreeting = await page.$eval(".section.special.greeting .scene-text", (t) => t.value).catch(() => "(sin guion)");
console.log(JSON.stringify({ ...r, errors }, null, 1));
await browser.close();
