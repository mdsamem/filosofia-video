// POST /api/direct — "Mi texto ya es el guion": Claude lo divide en escenas y lo dirige
// (voz, pausas, imagen, música…) SIN cambiar las palabras. Un bloque por llamada.
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { coverage, DIRECT_RULES, directPrompt, directSchema, fallbackScenes, MAX_BLOCK, normalizeDirection, stripTags } from "../lib/direction.mjs";

const clean = (t, max) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  const block = String(body?.block ?? "").trim();
  const index = Number(body?.index) || 0, total = Number(body?.total) || 1;
  if (block.length < 3) return fail(400, "El bloque está vacío.");
  if (block.length > MAX_BLOCK * 1.5) return fail(400, "El bloque es demasiado largo.");
  try {
    const raw = await claudeJson({ system: DIRECT_RULES, user: directPrompt({ block, index, total, title: body?.title }), schema: directSchema, maxTokens: 9000 });
    let scenes = (Array.isArray(raw?.scenes) ? raw.scenes : [])
      .map((s) => ({ narration: clean(stripTags(s?.narration), 1200), onScreenText: clean(stripTags(s?.onScreenText), 60).replace(/[.]+$/, ""), ...normalizeDirection(s) }))
      .filter((s) => /[\p{L}\p{N}]/u.test(s.narration));
    // Verificación: si Claude cambió u omitió más del 8 % de las palabras, se usa el texto original.
    const cov = coverage(block, scenes);
    let faithful = true;
    if (cov < 0.92) {
      faithful = false;
      const fb = fallbackScenes(block);
      // Se conservan las imágenes y la música que Claude propuso, en orden.
      scenes = fb.map((s, i) => ({ ...s, ...(scenes[i] ? { imageQuery: scenes[i].imageQuery, visual: scenes[i].visual, music: scenes[i].music, camera: scenes[i].camera, onScreenText: scenes[i].onScreenText } : {}) }));
    }
    return json({ title: clean(stripTags(raw?.title), 100), scenes, faithful, coverage: Math.round(cov * 100) });
  } catch (e) {
    if (e instanceof AiError && e.status === 401) return fail(401, e.message);
    // Sin Claude (saturado, sin saldo…): se arma igual con el texto original y sus etiquetas.
    const scenes = fallbackScenes(block);
    if (!scenes.length) return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
    return json({ title: "", scenes, faithful: true, coverage: 100, offline: e.message || "Claude no respondió." });
  }
};

export const config = { path: "/api/direct" };
