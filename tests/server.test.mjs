// Funciones del servidor sin red: contraseña, guion (Claude) y voz (OpenAI/ElevenLabs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAuth, claudeJson, pickEnum } from "../netlify/lib/common.mjs";
import { normalizeOutline, normalizeScenes, outlinePrompt, sectionPlan, sectionPrompt } from "../netlify/lib/script.mjs";
import outline from "../netlify/functions/outline.mjs";

const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const req = (pw, body) => new Request("https://x/api/outline", { method: "POST", headers: { "x-app-password": pw ?? "", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

test("contraseña obligatoria: sin APP_PASSWORD el servidor se niega; incorrecta → 401", async () => {
  await withEnv({ APP_PASSWORD: undefined }, () => assert.equal(checkAuth(req("x")).status, 503));
  await withEnv({ APP_PASSWORD: "  'secreto'  " }, () => {
    assert.equal(checkAuth(req("otra")).status, 401);
    assert.equal(checkAuth(req("secreto")), null); // se limpian espacios y comillas al pegar
  });
});

test("plan de duración: 10 min ≈ 1300 palabras en 7 secciones", () => {
  assert.deepEqual(sectionPlan(10), { minutes: 10, words: 1600, sections: 8, wordsPerSection: 200, scenesPerSection: 5 });
  assert.deepEqual(sectionPlan(15), { minutes: 15, words: 2400, sections: 11, wordsPerSection: 218, scenesPerSection: 5 });
  assert.equal(sectionPlan(12).words, 1920);
  assert.equal(sectionPlan(99).minutes, 15);
  assert.equal(sectionPlan("x").minutes, 10);
  assert.match(outlinePrompt({ argument: "a", minutes: 3, channel: "C" }).user, /exactamente 3 secciones/);
  const p = sectionPrompt({ argument: "a", minutes: 10, outline: { title: "T", sections: [{ heading: "Uno", goal: "g" }, { heading: "Dos", goal: "g" }] }, index: 1 });
  assert.match(p, /ÚLTIMA sección/);
  assert.match(p, /2\. Dos {2}← ESTA/);
});

test("normalización del guion: limpia, recorta y corrige ánimos", () => {
  const o = normalizeOutline({ title: " T ", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "", goal: "x" }, { heading: "B", goal: "g" }] }, 10);
  assert.equal(o.sections.length, 2);
  assert.throws(() => normalizeOutline({ sections: [{ heading: "A" }] }, 10));
  const s = normalizeScenes({ scenes: [{ narration: "  Hola   mundo. ", onScreenText: "Clave.", mood: "TENSION" }, { narration: "x", onScreenText: "", mood: "otro" }] });
  assert.equal(s.length, 1);
  assert.deepEqual({ narration: s[0].narration, onScreenText: s[0].onScreenText, mood: s[0].mood }, { narration: "Hola mundo.", onScreenText: "Clave", mood: "tension" });
  assert.equal(s[0].voice, "normal"); // dirección por defecto si Claude no la manda
  assert.equal(pickEnum("Calma", ["calma"], "z"), "calma");
});

test("Claude: cuerpo con output_config y errores claros", async () => {
  await withEnv({ ANTHROPIC_API_KEY: "sk-ant-x", LLM_MODEL: undefined }, async () => {
    let sent;
    const ok = async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: '{"a":1}' }] })); };
    assert.deepEqual(await claudeJson({ system: "S", user: "U", schema: { type: "object" }, fetchImpl: ok }), { a: 1 });
    const body = JSON.parse(sent.init.body);
    assert.equal(sent.url, "https://api.anthropic.com/v1/messages");
    assert.equal(sent.init.headers["anthropic-version"], "2023-06-01");
    assert.equal(body.model, "claude-sonnet-5-5");
    assert.equal(body.output_config.format.type, "json_schema");
    const r401 = async () => new Response("{}", { status: 401 });
    await assert.rejects(claudeJson({ system: "", user: "", schema: {}, fetchImpl: r401 }), /rechazó la clave/);
    const refusal = async () => new Response(JSON.stringify({ stop_reason: "refusal", content: [] }));
    await assert.rejects(claudeJson({ system: "", user: "", schema: {}, fetchImpl: refusal }), /Reformula/);
  });
});

test("función /api/outline: valida y responde en español", async () => {
  await withEnv({ APP_PASSWORD: "pw" }, async () => {
    assert.equal((await outline(req("mal", { argument: "x".repeat(30) }))).status, 401);
    const short = await outline(req("pw", { argument: "corto" }));
    assert.equal(short.status, 400);
    assert.match((await short.json()).error, /argumento/);
  });
});
