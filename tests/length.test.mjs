// Largo del video: argumento de hasta 20 000 caracteres y secciones que se completan si quedan cortas.
import { test } from "node:test";
import assert from "node:assert/strict";
import section from "../netlify/functions/section.mjs";
import outline from "../netlify/functions/outline.mjs";

const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const req = (path, body) => new Request(`https://x${path}`, { method: "POST", headers: { "x-app-password": "pw", "content-type": "application/json" }, body: JSON.stringify(body) });
const claude = (obj) => new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }] }));
const scene = (n) => ({ narration: Array.from({ length: n }, (_, i) => `palabra${i}`).join(" "), onScreenText: "Idea", mood: "calma" });
const OUT = { title: "T", sections: [{ heading: "Uno", goal: "g" }, { heading: "Dos", goal: "g" }] };

test("argumento de 14 000 caracteres: aceptado; más de 20 000: rechazado", async () => {
  await withEnv({ APP_PASSWORD: "pw", ANTHROPIC_API_KEY: "sk-ant-x" }, async () => {
    const real = globalThis.fetch;
    let sentArg = "";
    globalThis.fetch = async (u, init) => { sentArg = JSON.parse(init.body).messages[0].content; return claude({ title: "T", hook: "h", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }] }); };
    try {
      const ok = await outline(req("/api/outline", { argument: "a".repeat(14000), minutes: 12 }));
      assert.equal(ok.status, 200);
      assert.ok(sentArg.includes("a".repeat(14000)));
      assert.match(sentArg, /12 minutos \(unas 1920 palabras/);
      assert.equal((await outline(req("/api/outline", { argument: "a".repeat(20001), minutes: 12 }))).status, 400);
    } finally { globalThis.fetch = real; }
  });
});

test("sección corta: se pide a Claude que la complete (una vez)", async () => {
  await withEnv({ APP_PASSWORD: "pw", ANTHROPIC_API_KEY: "sk-ant-x" }, async () => {
    const real = globalThis.fetch;
    const prompts = [];
    globalThis.fetch = async (u, init) => {
      const user = JSON.parse(init.body).messages[0].content;
      prompts.push(user);
      // 1.ª respuesta: 2 escenas de 30 palabras (60 de ~240 pedidas en 12 min); 2.ª: 4 escenas más.
      return claude({ scenes: prompts.length === 1 ? [scene(30), scene(30)] : [scene(40), scene(40), scene(40), scene(40)] });
    };
    try {
      const res = await section(req("/api/section", { argument: "x".repeat(15000), outline: OUT, index: 0, minutes: 12 }));
      const { scenes } = await res.json();
      assert.equal(prompts.length, 2);
      assert.match(prompts[0], /Extensión OBLIGATORIA: escribe 5 escenas/);
      assert.match(prompts[1], /le faltan unas \d+ palabras/);
      assert.match(prompts[1], /1\. palabra0/);
      assert.equal(scenes.length, 6); // 2 + 4 del complemento
      // larga desde el principio: no se pide complemento
      prompts.length = 0;
      globalThis.fetch = async (u, init) => { prompts.push(1); return claude({ scenes: Array.from({ length: 6 }, () => scene(42)) }); };
      await section(req("/api/section", { argument: "x", outline: OUT, index: 1, minutes: 12 }));
      assert.equal(prompts.length, 1);
    } finally { globalThis.fetch = real; }
  });
});
