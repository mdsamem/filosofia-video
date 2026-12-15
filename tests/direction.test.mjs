// Dirección audiovisual: etiquetas de producción que NO se leen, modo "mi texto ya es el guion" y su verificación.
import { test } from "node:test";
import assert from "node:assert/strict";
import direct from "../netlify/functions/direct.mjs";
import section from "../netlify/functions/section.mjs";
import { coverage, fallbackScenes, normalizeDirection, splitBlocks, stripTags } from "../netlify/lib/direction.mjs";

const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const req = (path, body) => new Request(`https://x${path}`, { method: "POST", headers: { "x-app-password": "pw", "content-type": "application/json" }, body: JSON.stringify(body) });
const claude = (obj) => new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }] }));
const withFetch = async (impl, fn) => { const real = globalThis.fetch; globalThis.fetch = impl; try { return await fn(); } finally { globalThis.fetch = real; } };

const GUION = `[TÍTULO] El arte de esperar

[VOZ SUAVE] Pasamos años esperando que algún día nuestra vida comience. [PAUSA] Mientras tanto, los días pasan en silencio.

[VOZ INTENSA] Pero el mañana *nunca* llega. [ÉNFASIS] Hoy es tu vida. [IMAGEN: reloj antiguo]`;

test("las etiquetas no se narran; [PAUSA] se vuelve silencio real", () => {
  assert.equal(stripTags("[VOZ INTENSA] Hola [PAUSA] mundo [Pausa 2s] fin [TÍTULO: algo]"), "Hola [pausa 1.5] mundo [pausa 2] fin");
  assert.equal(stripTags("ESCENA 03\nNARRACIÓN:\nPausamos todo."), "Pausamos todo."); // "Pausamos" no es una etiqueta
  const sc = fallbackScenes(GUION);
  assert.equal(sc[0].titleText, "El arte de esperar");
  assert.equal(sc[0].voice, "suave");
  assert.match(sc[0].narration, /^Pasamos años.*\[pausa 1\.5\] Mientras tanto/);
  assert.equal(sc[1].voice, "intensa");
  assert.match(sc[1].narration, /\*nunca\*.*\*Hoy es tu vida\*/);
  for (const s of sc) assert.doesNotMatch(s.narration, /T[ÍI]TULO|VOZ|IMAGEN|ÉNFASIS/);
});

test("datos de dirección normalizados (valores fuera de rango o inventados)", () => {
  const d = normalizeDirection({ emotion: "Dramática", voice: "gritona", intensity: 140, pauseBefore: 99, music: "rock", imageQuery: "old clock!!" });
  assert.equal(d.emotion, "dramatica");
  assert.equal(d.mood, "tension");
  assert.equal(d.voice, "normal");
  assert.equal(d.intensity, 100);
  assert.equal(d.pauseBefore, 3);
  assert.equal(d.music, "");
  assert.equal(d.imageQuery, "old clock");
});

test("bloques y cobertura", () => {
  const blocks = splitBlocks(Array.from({ length: 30 }, (_, i) => `Párrafo ${i} con varias palabras de prueba para medir.`.repeat(4)).join("\n\n"));
  assert.ok(blocks.length > 1 && blocks.every((b) => b.length <= 2700));
  assert.equal(coverage("Uno dos tres [PAUSA] cuatro", [{ narration: "Uno dos tres [pausa 1.5] cuatro" }]), 1);
  assert.ok(coverage("Uno dos tres cuatro", [{ narration: "Uno" }]) < 0.5);
});

test("/api/direct: respeta el texto; si Claude lo cambia, usa el original", async () => {
  await withEnv({ APP_PASSWORD: "pw", ANTHROPIC_API_KEY: "sk-ant-x" }, async () => {
    // 1) Claude copia fiel → se usan sus escenas
    await withFetch(async () => claude({ title: "El arte de esperar", scenes: [
      { narration: "Pasamos años esperando que algún día nuestra vida comience. [pausa 1.5] Mientras tanto, los días pasan en silencio.", onScreenText: "La espera", titleText: "El arte de esperar", emotion: "reflexiva", voice: "suave", intensity: 30, speed: "lenta", pauseBefore: 5, pauseAfter: 10, visual: "estación vacía", visualType: "concepto simbolico", imageQuery: "empty train station", camera: "zoom lento", transition: "disolvencia", music: "piano-minimal", musicIntensity: 30 },
      { narration: "Pero el mañana *nunca* llega. *Hoy es tu vida*.", onScreenText: "Hoy", titleText: "", emotion: "intensa", voice: "intensa", intensity: 85, speed: "normal", pauseBefore: 0, pauseAfter: 5, visual: "reloj", visualType: "objeto", imageQuery: "antique clock", camera: "paneo", transition: "corte", music: "epico", musicIntensity: 60 },
    ] }), async () => {
      const r = await (await direct(req("/api/direct", { block: GUION }))).json();
      assert.equal(r.faithful, true);
      assert.equal(r.scenes.length, 2);
      assert.equal(r.scenes[0].pauseAfter, 1);
      assert.equal(r.scenes[1].music, "epico");
      assert.equal(r.scenes[1].imageQuery, "antique clock");
    });
    // 2) Claude resume/cambia el texto → se usa el texto original (con las imágenes de Claude)
    await withFetch(async () => claude({ title: "x", scenes: [{ narration: "Esperar es malo.", onScreenText: "x", titleText: "", emotion: "triste", voice: "normal", intensity: 50, speed: "normal", pauseBefore: 0, pauseAfter: 0, visual: "", visualType: "otro", imageQuery: "waiting room", camera: "camara fija", transition: "fundido", music: "piano", musicIntensity: 30 }] }), async () => {
      const r = await (await direct(req("/api/direct", { block: GUION }))).json();
      assert.equal(r.faithful, false);
      assert.match(r.scenes.map((s) => s.narration).join(" "), /Pasamos años esperando/);
      assert.equal(r.scenes[0].imageQuery, "waiting room");
    });
    // 3) Claude no responde → se arma con el texto original
    await withFetch(async () => new Response("{}", { status: 529 }), async () => {
      const r = await (await direct(req("/api/direct", { block: GUION }))).json();
      assert.ok(r.offline);
      assert.equal(r.scenes[0].titleText, "El arte de esperar");
    });
  });
});

test("/api/section: pide dirección por escena y limpia etiquetas coladas", async () => {
  await withEnv({ APP_PASSWORD: "pw", ANTHROPIC_API_KEY: "sk-ant-x" }, async () => {
    let sent;
    const words = Array.from({ length: 300 }, (_, i) => `w${i}`).join(" ");
    await withFetch(async (u, init) => { sent = JSON.parse(init.body); return claude({ scenes: [{ narration: `[VOZ INTENSA] ${words}`, onScreenText: "Idea", titleText: "[TÍTULO] Uno", emotion: "intensa", voice: "intensa", intensity: 90, speed: "rapida", pauseBefore: 0, pauseAfter: 0, visual: "v", visualType: "objeto", imageQuery: "clock", camera: "corte", transition: "corte", music: "epico", musicIntensity: 70 }] }); }, async () => {
      const r = await (await section(req("/api/section", { argument: GUION, outline: { title: "T", sections: [{ heading: "A", goal: "g" }, { heading: "B", goal: "g" }] }, index: 0, minutes: 3 }))).json();
      assert.match(sent.system, /METADATOS: NUNCA van dentro de "narration"/);
      assert.ok(sent.output_config.format.schema.properties.scenes.items.properties.imageQuery);
      assert.doesNotMatch(r.scenes[0].narration, /VOZ/);
      assert.equal(r.scenes[0].titleText, "Uno");
      assert.equal(r.scenes[0].camera, "zoom lento"); // "corte" no es un movimiento de cámara
      assert.equal(r.scenes[0].mood, "tension");
    });
  });
});
