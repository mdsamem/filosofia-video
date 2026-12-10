import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline, chunkPhrases, GAP, OUTRO_SEC, sceneAt, subtitleAt } from "../public/js/timeline.js";

test("frases de subtítulo cortas y sin fragmentos sueltos", () => {
  const c = chunkPhrases("¿Qué deseamos cuando deseamos escapar? Para Deleuze, el deseo no es carencia, sino producción, una fuerza que construye conexiones nuevas entre cuerpos, ideas y territorios distintos.");
  assert.equal(c[0], "¿Qué deseamos cuando deseamos escapar?");
  assert.ok(c.every((x) => x.split(" ").length <= 10), JSON.stringify(c));
  assert.equal(c.join(" ").replace(/\s+/g, " "), "¿Qué deseamos cuando deseamos escapar? Para Deleuze, el deseo no es carencia, sino producción, una fuerza que construye conexiones nuevas entre cuerpos, ideas y territorios distintos.");
});

test("línea de tiempo: escenas contiguas, subtítulos dentro del audio, cierre al final", () => {
  const tl = buildTimeline({ title: "T", channel: "C", scenes: [
    { narration: "Uno dos tres. Cuatro cinco.", onScreenText: "A", mood: "calma", duration: 4 },
    { narration: "Seis siete ocho nueve.", onScreenText: "B", mood: "tension", duration: 3 },
  ] });
  assert.equal(tl.scenes[0].end, 4 + GAP);
  assert.equal(tl.scenes[1].start, tl.scenes[0].end);
  assert.ok(Math.abs(tl.total - (4 + GAP + 3 + 0.6 + OUTRO_SEC)) < 1e-9);
  for (const s of tl.subtitles) {
    const sc = tl.scenes[s.scene];
    assert.ok(s.start >= sc.audioStart && s.end <= sc.audioEnd + 1e-9);
  }
  assert.equal(sceneAt(tl, 5), 1);
  assert.equal(tl.subtitles[subtitleAt(tl, 0.5)].text, "Uno dos tres.");
  assert.equal(sceneAt(tl, tl.total), -1);
});
