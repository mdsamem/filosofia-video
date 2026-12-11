// GET /api/config — comprueba la contraseña e informa qué está configurado (sin claves).
import { checkAuth, DEFAULT_MODEL, env, json } from "../lib/common.mjs";
import { OPENAI_VOICES, ttsProvider } from "../lib/tts.mjs";

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const tts = ttsProvider();
  return json({
    script: !!env("ANTHROPIC_API_KEY"),
    model: env("LLM_MODEL") ?? DEFAULT_MODEL,
    tts,
    voices: tts === "openai" ? OPENAI_VOICES : [],
  });
};

export const config = { path: "/api/config" };
