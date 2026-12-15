// POST /api/outline — esquema del video (título + secciones) con Claude.
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { MAX_ARGUMENT, normalizeOutline, outlinePrompt, outlineSchema, RULES } from "../lib/script.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  const argument = String(body?.argument ?? "").trim();
  if (argument.length < 20) return fail(400, "Escribe el argumento filosófico (al menos 20 caracteres).");
  if (argument.length > MAX_ARGUMENT) return fail(400, `El argumento es demasiado largo (máximo ${MAX_ARGUMENT.toLocaleString("es-MX")} caracteres).`);
  try {
    const { plan, user } = outlinePrompt({ argument, minutes: body?.minutes, channel: body?.channel });
    const raw = await claudeJson({ system: RULES, user, schema: outlineSchema, maxTokens: 3000 });
    return json({ outline: normalizeOutline(raw, plan.minutes), plan });
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/outline" };
