// Funciones del servidor sin red: contraseña, guion (Claude) y voz (OpenAI/ElevenLabs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAuth, claudeJson, pickEnum } from "../netlify/lib/common.mjs";
import { normalizeOutline, normalizeScenes, outlinePrompt, sectionPlan, sectionPrompt } from "../netlify/lib/script.mjs";
import { synthesize, ttsProvider } from "../netlify/lib/tts.mjs";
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
  assert.deepEqual(sectionPlan(10), { minutes: 10, words: 1300, sections: 7, wordsPerSection: 186 });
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
  assert.deepEqual(s, [{ narration: "Hola mundo.", onScreenText: "Clave", mood: "tension" }]);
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

test("voz: OpenAI con instrucciones de anciano; ElevenLabs como alternativa", async () => {
  await withEnv({ OPENAI_API_KEY: "sk-o", ELEVENLABS_API_KEY: undefined, TTS_PROVIDER: undefined, OPENAI_TTS_MODEL: undefined }, async () => {
    assert.equal(ttsProvider(), "openai");
    let sent;
    const r = await synthesize({ text: "Hola", voice: "inventada" }, async (url, init) => { sent = { url, init }; return new Response(new Uint8Array([1, 2, 3])); });
    assert.equal(sent.url, "https://api.openai.com/v1/audio/speech");
    const b = JSON.parse(sent.init.body);
    assert.equal(b.model, "gpt-4o-mini-tts");
    assert.equal(b.voice, "onyx"); // voz desconocida → onyx
    assert.match(b.instructions, /anciano sabio/);
    assert.deepEqual([...r.audio], [1, 2, 3]);
    await assert.rejects(synthesize({ text: "x" }, async () => new Response("", { status: 401 })), /OpenAI rechazó/);
    await assert.rejects(synthesize({ text: "  " }, async () => new Response("")), /No hay texto/);
  });
  await withEnv({ OPENAI_API_KEY: undefined, ELEVENLABS_API_KEY: "el", ELEVENLABS_VOICE_ID: "v 1", TTS_PROVIDER: undefined }, async () => {
    assert.equal(ttsProvider(), "elevenlabs");
    let sent;
    await synthesize({ text: "Hola" }, async (url, init) => { sent = { url, init }; return new Response(new Uint8Array([9])); });
    assert.equal(sent.url, "https://api.elevenlabs.io/v1/text-to-speech/v%201?output_format=mp3_44100_128");
    assert.equal(sent.init.headers["xi-api-key"], "el");
    const body = JSON.parse(sent.init.body);
    assert.equal(body.model_id, "eleven_multilingual_v2");
    assert.equal(body.language_code, "es");
    assert.equal(body.voice_settings.speed, 0.9);
  });
  await withEnv({ OPENAI_API_KEY: "sk-o", ELEVENLABS_API_KEY: "el", ELEVENLABS_VOICE_ID: "v1", TTS_PROVIDER: undefined }, async () => {
    assert.equal(ttsProvider(), "elevenlabs", "ElevenLabs tiene prioridad si está configurado");
  });
  await withEnv({ OPENAI_API_KEY: undefined, ELEVENLABS_API_KEY: undefined, TTS_PROVIDER: undefined }, async () => {
    assert.equal(ttsProvider(), null);
    await assert.rejects(synthesize({ text: "x" }), /No hay proveedor de voz/);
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
