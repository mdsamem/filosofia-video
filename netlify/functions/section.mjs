// POST /api/section — escenas de UNA sección (llamadas cortas: caben en el tiempo de una función).
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { normalizeScenes, RULES, sectionPrompt, sectionSchema } from "../lib/script.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  const argument = String(body?.argument ?? "").trim().slice(0, 8000);
  const outline = body?.outline;
  const index = Number(body?.index);
  if (!argument || !Array.isArray(outline?.sections) || !Number.isInteger(index) || index < 0 || index >= outline.sections.length) {
    return fail(400, "Petición incompleta.");
  }
  try {
    const raw = await claudeJson({ system: RULES, user: sectionPrompt({ argument, outline, index, minutes: body?.minutes }), schema: sectionSchema, maxTokens: 4000 });
    return json({ scenes: normalizeScenes(raw) });
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/section" };
