// Voz del narrador. Dos proveedores intercambiables:
//  - OpenAI  POST /v1/audio/speech (gpt-4o-mini-tts con "instructions").
//    Aviso de OpenAI: estos modelos dejan de funcionar el 6 de enero de 2027.
//  - ElevenLabs POST /v1/text-to-speech/{voice_id} (eleven_multilingual_v2).
import { AiError, env } from "./common.mjs";

export const OPENAI_VOICES = ["onyx", "cedar", "ash", "echo", "fable", "sage", "ballad", "verse", "marin", "alloy", "coral", "nova", "shimmer"];

export const ELDER_INSTRUCTIONS =
  "Voz de un anciano sabio de unos 75 años: grave, ligeramente ronca y cálida, serena y segura. " +
  "Habla despacio, con pausas reflexivas entre frases y al final de las preguntas, como un narrador de documentales de filosofía. " +
  "Español latinoamericano neutro, pronunciación clara, sin sonar teatral.";

export function ttsProvider() {
  const forced = env("TTS_PROVIDER");
  if (forced === "openai" || forced === "elevenlabs") return forced;
  // ElevenLabs tiene prioridad: las voces de OpenAI se retiran el 6 de enero de 2027.
  if (env("ELEVENLABS_API_KEY") && env("ELEVENLABS_VOICE_ID")) return "elevenlabs";
  if (env("OPENAI_API_KEY")) return "openai";
  return null;
}

export async function synthesize({ text, voice, instructions }, fetchImpl = fetch) {
  const provider = ttsProvider();
  if (!provider) throw new AiError("No hay proveedor de voz: configura OPENAI_API_KEY (o ELEVENLABS_API_KEY y ELEVENLABS_VOICE_ID).", 503);
  const input = String(text ?? "").trim().slice(0, 3800);
  if (!input) throw new AiError("No hay texto para narrar.", 400);

  let res;
  try {
    if (provider === "openai") {
      res = await fetchImpl("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { Authorization: `Bearer ${env("OPENAI_API_KEY")}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: env("OPENAI_TTS_MODEL") ?? "gpt-4o-mini-tts",
          voice: OPENAI_VOICES.includes(voice) ? voice : "onyx",
          input,
          instructions: String(instructions ?? "").trim() || ELDER_INSTRUCTIONS,
          response_format: "mp3",
        }),
        signal: AbortSignal.timeout(55_000),
      });
    } else {
      res = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(env("ELEVENLABS_VOICE_ID"))}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": env("ELEVENLABS_API_KEY"), "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({
          text: input,
          model_id: env("ELEVENLABS_MODEL") ?? "eleven_multilingual_v2",
          language_code: "es",
          // Narración pausada y estable, como documental de filosofía.
          voice_settings: { stability: 0.6, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true, speed: Number(env("ELEVENLABS_SPEED") ?? 0.9) },
        }),
        signal: AbortSignal.timeout(55_000),
      });
    }
  } catch (e) {
    throw new AiError(e?.name === "TimeoutError" ? "La voz tardó demasiado. Intenta de nuevo." : "No se pudo conectar con el servicio de voz.");
  }
  const name = provider === "openai" ? "OpenAI" : "ElevenLabs";
  if (res.status === 401 || res.status === 403) throw new AiError(`${name} rechazó la clave de API.`, 502);
  if (res.status === 429) throw new AiError(`${name}: límite alcanzado o sin saldo. Revisa tu cuenta.`, 503);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new AiError(`Error de ${name} (${res.status}). ${detail.slice(0, 200)}`);
  }
  return { provider, audio: new Uint8Array(await res.arrayBuffer()) };
}
