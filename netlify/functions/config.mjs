// GET /api/config — comprueba la contraseña e informa qué está configurado (sin claves).
// La voz ya no depende del servidor: se graba con las voces del navegador o con tu micrófono.
import { checkAuth, DEFAULT_MODEL, env, json } from "../lib/common.mjs";

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  return json({
    script: !!env("ANTHROPIC_API_KEY"),
    model: env("LLM_MODEL") ?? DEFAULT_MODEL,
  });
};

export const config = { path: "/api/config" };
