// PDF → argumento: validación de la petición y llamada a Claude (sin red).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdfRequest, normalizePdfResult } from "../netlify/lib/pdf.mjs";
import pdf from "../netlify/functions/pdf.mjs";

const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const req = (pw, body) => new Request("https://x/api/pdf", { method: "POST", headers: { "x-app-password": pw, "content-type": "application/json" }, body: JSON.stringify(body) });

test("petición: texto extraído y PDF escaneado como documento", () => {
  assert.match(buildPdfRequest({}).error, /ningún PDF/);
  assert.match(buildPdfRequest({ pdfs: [{ name: "a.pdf", data: "x".repeat(5_600_000) }] }).error, /pesan demasiado/);
  assert.match(buildPdfRequest({ texts: [{ name: "a", text: "x".repeat(190_000) }] }).error, /demasiado largo/);
  const r = buildPdfRequest({ texts: [{ name: "Clase 3.pdf", text: "Spinoza: el conatus…" }], pdfs: [{ name: "esc.pdf", data: "data:application/pdf;base64,JVBERi0x" }], focus: "Solo la ética" });
  assert.deepEqual(r.files, ["Clase 3.pdf", "esc.pdf"]);
  assert.equal(r.content[0].type, "document");
  assert.equal(r.content[0].source.media_type, "application/pdf");
  assert.equal(r.content[0].source.data, "JVBERi0x");
  assert.match(r.content[1].text, /<material archivo="Clase 3.pdf">\nSpinoza/);
  assert.match(r.content[1].text, /<enfoque>\nSolo la ética/);
  assert.throws(() => normalizePdfResult({ argument: "corto" }), /No se pudo extraer/);
});

test("/api/pdf: contraseña, validación y respuesta de Claude", async () => {
  await withEnv({ APP_PASSWORD: "pw", ANTHROPIC_API_KEY: "sk-ant-x" }, async () => {
    assert.equal((await pdf(req("mal", { texts: [{ name: "a", text: "b" }] }))).status, 401);
    assert.equal((await pdf(req("pw", {}))).status, 400);
    const real = globalThis.fetch;
    let sent;
    globalThis.fetch = async (url, init) => {
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ title: "El conatus", argument: "Spinoza sostiene que cada cosa se esfuerza por perseverar en su ser. ".repeat(3), gaps: "" }) }] }));
    };
    try {
      const res = await pdf(req("pw", { texts: [{ name: "Clase 3.pdf", text: "Spinoza: conatus" }] }));
      assert.equal(res.status, 200);
      const j = await res.json();
      assert.equal(j.title, "El conatus");
      assert.deepEqual(j.files, ["Clase 3.pdf"]);
      assert.ok(Array.isArray(sent.messages[0].content), "el mensaje lleva bloques de contenido");
      assert.match(sent.system, /Usa SOLO lo que dice el material/);
    } finally {
      globalThis.fetch = real;
    }
  });
});
