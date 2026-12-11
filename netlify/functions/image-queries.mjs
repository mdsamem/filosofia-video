// POST /api/image-queries — qué imagen buscar para cada escena (las imágenes se buscan en Wikimedia desde el navegador).
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { IMAGE_RULES, imagePrompt, imageSchema, normalizeQueries } from "../lib/images.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  const scenes = (Array.isArray(body?.scenes) ? body.scenes : []).slice(0, 120);
  if (!scenes.length) return fail(400, "No hay escenas.");
  try {
    const raw = await claudeJson({ system: IMAGE_RULES, user: imagePrompt({ title: body?.title, scenes }), schema: imageSchema, maxTokens: 4000 });
    return json({ queries: normalizeQueries(raw, scenes.length, scenes) });
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/image-queries" };
