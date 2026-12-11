// GET /api/config — comprueba la contraseña e informa qué está configurado (sin claves).
import { checkAuth, DEFAULT_MODEL, env, json } from "../lib/common.mjs";
import { azureVoices, OPENAI_VOICES, ttsProvider } from "../lib/tts.mjs";

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const tts = ttsProvider();
  let voices = tts === "openai" ? OPENAI_VOICES : [];
  let voiceError = null;
  if (tts === "azure") {
    try {
      voices = await azureVoices();
    } catch (e) {
      voiceError = e.message;
    }
  }
  return json({
    voiceError,
    script: !!env("ANTHROPIC_API_KEY"),
    model: env("LLM_MODEL") ?? DEFAULT_MODEL,
    tts,
    voices,
  });
};

export const config = { path: "/api/config" };
