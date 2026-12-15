// POST /api/section — escenas de UNA sección (llamadas cortas: caben en el tiempo de una función).
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { continuePrompt, countWords, MAX_ARGUMENT, normalizeScenes, RULES, sectionPlan, sectionPrompt, sectionSchema } from "../lib/script.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  const argument = String(body?.argument ?? "").trim().slice(0, MAX_ARGUMENT);
  const outline = body?.outline;
  const index = Number(body?.index);
  if (!argument || !Array.isArray(outline?.sections) || !Number.isInteger(index) || index < 0 || index >= outline.sections.length) {
    return fail(400, "Petición incompleta.");
  }
  try {
    const raw = await claudeJson({ system: RULES, user: sectionPrompt({ argument, outline, index, minutes: body?.minutes }), schema: sectionSchema, maxTokens: 7000 });
    let scenes = normalizeScenes(raw);
    // Si quedó corta (menos del 85 %), se le pide a Claude que la complete una vez.
    const target = sectionPlan(body?.minutes).wordsPerSection;
    const have = scenes.reduce((a, s) => a + countWords(s.narration), 0);
    if (have < target * 0.85) {
      try {
        const more = await claudeJson({ system: RULES, user: continuePrompt({ argument, outline, index, minutes: body?.minutes, scenes }), schema: sectionSchema, maxTokens: 5000 });
        scenes = [...scenes, ...normalizeScenes(more)];
      } catch {
        /* si falla el complemento, se queda lo que ya estaba */
      }
    }
    return json({ scenes });
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/section" };
