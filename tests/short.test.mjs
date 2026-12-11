// Short vertical de hasta 1 minuto: plan, prompt, normalización y función (sin red).
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeShort, shortPlan, shortPrompt } from "../netlify/lib/short.mjs";
import short from "../netlify/functions/short.mjs";

const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const req = (pw, body) => new Request("https://x/api/short", { method: "POST", headers: { "x-app-password": pw, "content-type": "application/json" }, body: JSON.stringify(body) });

test("plan: 60 s ≈ 110 palabras; valores raros → 60 s", () => {
  assert.deepEqual(shortPlan(60), { seconds: 60, words: 110, scenes: "5 a 7" });
  assert.equal(shortPlan(30).words, 50);
  assert.equal(shortPlan(999).seconds, 60);
  const p = shortPrompt({ source: "guion", seconds: 45, channel: "C", fromVideo: true });
  assert.match(p.user, /RESUMEN/);
  assert.match(p.user, /45 segundos: unas 80 palabras/);
  assert.doesNotMatch(shortPrompt({ source: "x", seconds: 60 }).user, /RESUMEN/);
});

test("normalización: hashtags con #, escenas limpias", () => {
  const r = normalizeShort({ title: " T ", caption: "Mira", hashtags: ["filosofia", "#Spinoza", "  "], scenes: [{ narration: "¿Y si desear fuera existir?", onScreenText: "Deseo.", mood: "MISTERIO" }, { narration: "Spinoza lo llamó conatus.", onScreenText: "Conatus", mood: "x" }] }, 60);
  assert.deepEqual(r.hashtags, ["#filosofia", "#Spinoza"]);
  assert.equal(r.scenes[0].onScreenText, "Deseo");
  assert.equal(r.scenes[0].mood, "misterio");
  assert.throws(() => normalizeShort({ scenes: [{ narration: "uno", onScreenText: "", mood: "calma" }] }, 60), /no salió completo/);
});

test("/api/short: valida y devuelve el short de Claude", async () => {
  await withEnv({ APP_PASSWORD: "pw", ANTHROPIC_API_KEY: "sk-ant-x" }, async () => {
    assert.equal((await short(req("mal", { source: "x".repeat(30) }))).status, 401);
    assert.equal((await short(req("pw", { source: "corto" }))).status, 400);
    const real = globalThis.fetch;
    let sent;
    globalThis.fetch = async (url, init) => {
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ title: "¿Desear es existir?", caption: "Spinoza en 1 minuto.", hashtags: ["#filosofia"], scenes: [{ narration: "¿Y si desear fuera existir?", onScreenText: "Deseo", mood: "misterio" }, { narration: "Spinoza lo llamó conatus.", onScreenText: "Conatus", mood: "revelacion" }] }) }] }));
    };
    try {
      const res = await short(req("pw", { source: "Guion largo sobre Spinoza y el conatus.", seconds: 60, fromVideo: true }));
      assert.equal(res.status, 200);
      const j = await res.json();
      assert.equal(j.scenes.length, 2);
      assert.equal(j.plan.seconds, 60);
      assert.match(sent.system, /GANCHO/);
      assert.match(sent.messages[0].content, /<fuente>/);
    } finally {
      globalThis.fetch = real;
    }
  });
});
