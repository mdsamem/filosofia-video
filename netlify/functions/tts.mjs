// POST /api/tts — narración de una escena. Devuelve audio MP3.
import { AiError, checkAuth, fail, readJson } from "../lib/common.mjs";
import { synthesize } from "../lib/tts.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const body = await readJson(req);
  try {
    const { provider, audio } = await synthesize({ text: body?.text, voice: body?.voice, instructions: body?.instructions, deep: body?.deep });
    return new Response(audio, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store", "x-tts-provider": provider } });
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/tts" };
