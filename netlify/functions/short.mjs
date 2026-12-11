// POST /api/short — resumen vertical de hasta 1 minuto (Shorts, Reels, TikTok) con Claude.
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { normalizeShort, SHORT_RULES, shortPrompt, shortSchema } from "../lib/short.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  const source = String(body?.source ?? "").trim();
  if (source.length < 20) return fail(400, "Escribe el argumento (al menos 20 caracteres) o crea primero el guion del video largo.");
  if (source.length > 40000) return fail(400, "El texto es demasiado largo para un resumen.");
  try {
    const { user } = shortPrompt({ source, seconds: body?.seconds, channel: body?.channel, fromVideo: !!body?.fromVideo });
    const raw = await claudeJson({ system: SHORT_RULES, user, schema: shortSchema, maxTokens: 3000 });
    return json(normalizeShort(raw, body?.seconds));
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/short" };
