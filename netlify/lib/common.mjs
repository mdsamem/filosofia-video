// Utilidades compartidas por las funciones de Netlify.
// Las claves de API solo existen aquí (servidor); el navegador nunca las ve.
import { createHash, timingSafeEqual } from "node:crypto";

export const env = (k) => {
  const v = (process.env[k] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  return v === "" ? undefined : v;
};

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export const fail = (status, error) => json({ error }, status);

/**
 * El sitio es público: sin contraseña, cualquiera podría gastar tus créditos
 * de IA. APP_PASSWORD es obligatoria; si falta, las funciones se niegan.
 */
export function checkAuth(req) {
  const expected = env("APP_PASSWORD");
  if (!expected) return fail(503, "Falta configurar APP_PASSWORD en Netlify.");
  const given = req.headers.get("x-app-password") ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) ? null : fail(401, "Contraseña incorrecta.");
}

export async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

// ── Claude (Anthropic Messages API, salidas estructuradas) ──────────
// https://platform.claude.com/docs/en/build-with-claude/structured-outputs
export const DEFAULT_MODEL = "claude-sonnet-5-5";

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export async function claudeJson({ system, user, schema, maxTokens = 8000, fetchImpl = fetch }) {
  const key = env("ANTHROPIC_API_KEY");
  if (!key) throw new AiError("Falta ANTHROPIC_API_KEY en Netlify.", 503);
  let res;
  try {
    res = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: env("LLM_MODEL") ?? DEFAULT_MODEL,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { format: { type: "json_schema", schema } },
      }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (e) {
    throw new AiError(e?.name === "TimeoutError" ? "Claude tardó demasiado en responder. Intenta de nuevo." : "No se pudo conectar con Claude.");
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) {
    // Pistas sin revelar la clave: forma del valor y mensaje de Anthropic.
    const hint = !key.startsWith("sk-ant-")
      ? `El valor guardado no parece una clave de Anthropic (empieza con “${key.slice(0, 6)}…”; debe empezar con “sk-ant-”).`
      : res.status === 403
        ? "La clave existe pero no tiene permiso (revisa que su espacio de trabajo tenga saldo y acceso a la API)."
        : "La clave no es válida o fue eliminada en console.anthropic.com. Crea una nueva y pégala completa.";
    throw new AiError(`Anthropic rechazó la clave (ANTHROPIC_API_KEY). ${hint}${body?.error?.message ? ` Detalle: ${body.error.message}` : ""}`, 502);
  }
  if (res.status === 429 || res.status === 529) throw new AiError("Claude está saturado o se alcanzó el límite. Intenta en un minuto.", 503);
  if (!res.ok) throw new AiError(`Error de Claude (${res.status}): ${body?.error?.message ?? "desconocido"}`);
  if (body.stop_reason === "refusal") throw new AiError("Claude no quiso generar este contenido. Reformula el argumento.", 422);
  if (body.stop_reason === "max_tokens") throw new AiError("La respuesta de Claude se cortó. Intenta con menos duración.");
  const text = (body.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("Claude devolvió una respuesta que no es JSON válido.");
  }
}

/** Esquema estricto: todos los campos obligatorios y sin propiedades extra. */
export const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
export const str = (description) => ({ type: "string", description });
export const int = (description) => ({ type: "integer", description });
export const arr = (items, description) => ({ type: "array", items, description });
export const enumOf = (values, description) => ({ type: "string", enum: values, description });

/** La documentación avisa que las mayúsculas de los enum no están garantizadas. */
export const pickEnum = (value, values, fallback) => values.find((v) => v.toLowerCase() === String(value ?? "").toLowerCase()) ?? fallback;
