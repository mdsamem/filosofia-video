import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
let shortBody = null;
await page.route("https://cdn.jsdelivr.net/**", (r) => r.abort());
await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
await page.route("**/api/**", async (route) => {
  const url = route.request().url();
  if (url.endsWith("/api/config")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ script: true, model: "m", tts: null, voices: [] }) });
  if (url.endsWith("/api/outline")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ outline: { title: "Spinoza y el conatus", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }] } }) });
  if (url.endsWith("/api/section")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ scenes: [{ narration: "¿Qué es el conatus? Es el esfuerzo por perseverar en el ser.", onScreenText: "Conatus", mood: "misterio" }] }) });
  if (url.endsWith("/api/short")) {
    shortBody = JSON.parse(route.request().postData());
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "¿Desear es existir?", caption: "Spinoza en un minuto: ¿qué nos mueve?", hashtags: ["#filosofia", "#spinoza", "#reflexion"], plan: { seconds: 60 }, scenes: [
      { narration: "¿Y si desear no fuera una falta, sino la prueba de que existes?", onScreenText: "¿Desear es existir?", mood: "misterio" },
      { narration: "Spinoza lo llamó conatus: el esfuerzo de cada cosa por seguir siendo.", onScreenText: "Conatus", mood: "revelacion" },
      { narration: "La piedra, la flor y tú. Todo insiste en durar.", onScreenText: "Todo insiste", mood: "calma" },
      { narration: "Quizá vivir bien sea aumentar esa potencia, no apagarla.", onScreenText: "Potencia de actuar", mood: "esperanza" } ] }) });
  }
  route.fulfill({ status: 404, body: "" });
});
await page.goto("http://localhost:4173/");
await page.fill("#login-password", "clave");
await page.click("#form-login button");
await page.waitForSelector("#view-app:not([hidden])");
await page.fill("#in-argument", "Spinoza y el conatus: el esfuerzo por perseverar en el ser.");
await page.selectOption("#in-minutes", "3");
await page.click("#btn-script");
await page.waitForFunction(() => document.getElementById("script-status").textContent.includes("Guion listo"), null, { polling: 250 });
const promoVisible = await page.isVisible("#short-promo");
await page.click("#btn-make-short");
await page.waitForFunction(() => document.getElementById("script-status").textContent.startsWith("Short listo"), null, { polling: 250 });
const st = {
  title: await page.inputValue("#in-title"),
  scenes: await page.$$eval(".scene", (e) => e.length),
  caption: await page.inputValue("#in-caption"),
  verticalActive: await page.getAttribute(".fmt[data-format=vertical]", "class"),
  list: (await page.textContent("#project-list")).replace(/\s+/g, " ").trim(),
  canvas: await page.$eval("#preview", (c) => `${c.width}x${c.height}`),
  introUse: await page.isChecked("#clip-intro .clip-use"),
};
await page.click(".tab[data-method=manual]");
await page.click("#btn-silent");
await page.waitForSelector("#preview-ready:not([hidden])");
await page.waitForTimeout(1500);
await page.screenshot({ path: "/tmp/short-ui.png", fullPage: true });
await page.click("#btn-export");
await page.waitForSelector("#download a", { timeout: 240000 });
const dl = await page.textContent("#download a");
const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download a")]);
await download.saveAs("/tmp/short.mp4");
console.log(JSON.stringify({ promoVisible, shortSource: shortBody.source.slice(0, 60), fromVideo: shortBody.fromVideo, seconds: shortBody.seconds, ...st, meta: await page.textContent("#script-meta"), dl, errors }, null, 1));
await browser.close();
