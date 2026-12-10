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
    ttsDeprecation: tts === "openai" ? "OpenAI retirará gpt-4o-mini-tts el 6 de enero de 2027; después usa ElevenLabs." : null,
  });
};

export const config = { path: "/api/config" };
