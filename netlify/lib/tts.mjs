// Voz del narrador. Proveedores intercambiables:
//  - Microsoft Azure Speech (voces neuronales en español; nivel gratuito F0 de 0.5 M caracteres/mes).
//  - OpenAI  POST /v1/audio/speech (gpt-4o-mini-tts con "instructions").
//    Aviso de OpenAI: estos modelos dejan de funcionar el 6 de enero de 2027.
//  - ElevenLabs POST /v1/text-to-speech/{voice_id} (eleven_multilingual_v2).
import { AiError, env } from "./common.mjs";

export const OPENAI_VOICES = ["onyx", "cedar", "ash", "echo", "fable", "sage", "ballad", "verse", "marin", "alloy", "coral", "nova", "shimmer"];

export const ELDER_INSTRUCTIONS =
  "Voz de un anciano sabio de unos 75 años: grave, ligeramente ronca y cálida, serena y segura. " +
  "Habla despacio, con pausas reflexivas entre frases y al final de las preguntas, como un narrador de documentales de filosofía. " +
  "Español latinoamericano neutro, pronunciación clara, sin sonar teatral.";

const azureRegion = () => (env("AZURE_SPEECH_REGION") ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const azureReady = () => !!(env("AZURE_SPEECH_KEY") && azureRegion());

export function ttsProvider() {
  const forced = env("TTS_PROVIDER");
  if (forced === "openai" || forced === "elevenlabs" || forced === "azure") return forced;
  if (azureReady()) return "azure";
  // ElevenLabs tiene prioridad: las voces de OpenAI se retiran el 6 de enero de 2027.
  if (env("ELEVENLABS_API_KEY") && env("ELEVENLABS_VOICE_ID")) return "elevenlabs";
  if (env("OPENAI_API_KEY")) return "openai";
  return null;
}

const REGION_NAMES = { MX: "México", US: "EE. UU.", ES: "España", AR: "Argentina", CO: "Colombia", CL: "Chile", PE: "Perú", VE: "Venezuela", CU: "Cuba", UY: "Uruguay", BO: "Bolivia", CR: "Costa Rica", DO: "Rep. Dominicana", EC: "Ecuador", GT: "Guatemala", HN: "Honduras", NI: "Nicaragua", PA: "Panamá", PR: "Puerto Rico", PY: "Paraguay", SV: "El Salvador", GQ: "Guinea Ecuatorial" };
const ORDER = ["MX", "US", "ES", "AR", "CO"];
let voiceCache = null;

/** Voces en español de Azure (lista oficial del servicio, se guarda 6 h). */
export async function azureVoices(fetchImpl = fetch) {
  if (voiceCache && Date.now() - voiceCache.at < 6 * 3600_000) return voiceCache.list;
  const res = await fetchImpl(`https://${azureRegion()}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
    headers: { "Ocp-Apim-Subscription-Key": env("AZURE_SPEECH_KEY") },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401 || res.status === 403) throw new AiError("Microsoft rechazó la clave (AZURE_SPEECH_KEY) o la región (AZURE_SPEECH_REGION) no corresponde.", 502);
  if (!res.ok) throw new AiError(`No se pudo leer la lista de voces de Microsoft (${res.status}).`);
  const all = await res.json();
  const list = (Array.isArray(all) ? all : [])
    .filter((v) => /^es-[A-Z]{2}$/.test(v?.Locale) && typeof v?.ShortName === "string" && v.VoiceType !== "Standard")
    .map((v) => {
      const cc = v.Locale.slice(3);
      const name = String(v.LocalName || v.DisplayName || v.ShortName).replace(/\s*Multilingüe|\s*Multilingual/i, "");
      const multi = /Multilingual/i.test(v.ShortName);
      return { id: v.ShortName, cc, label: `${name} · ${REGION_NAMES[cc] ?? cc} · ${v.Gender === "Male" ? "hombre" : v.Gender === "Female" ? "mujer" : "voz"}${multi ? " · multilingüe" : ""}` };
    })
    .sort((a, b) => ((ORDER.indexOf(a.cc) + 1 || 99) - (ORDER.indexOf(b.cc) + 1 || 99)) || a.label.localeCompare(b.label, "es"));
  voiceCache = { at: Date.now(), list };
  return list;
}

const xml = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** SSML: `deep` (0.8–1) baja velocidad y tono para una narración pausada y grave. */
export function azureSsml(text, voice, deep = 1) {
  const d = Math.min(1, Math.max(0.8, Number(deep) || 1));
  const rate = Math.round((d - 1) * 80), pitch = Math.round((d - 1) * 60);
  const lang = voice.slice(0, 5);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${voice}"><prosody rate="${rate}%" pitch="${pitch}%">${xml(text)}</prosody></voice></speak>`;
}

export async function synthesize({ text, voice, instructions, deep }, fetchImpl = fetch) {
  const provider = ttsProvider();
  if (!provider) throw new AiError("No hay proveedor de voz: configura AZURE_SPEECH_KEY y AZURE_SPEECH_REGION (voces de Microsoft, gratis).", 503);
  const input = String(text ?? "").trim().slice(0, 3800);
  if (!input) throw new AiError("No hay texto para narrar.", 400);

  let res;
  try {
    if (provider === "azure") {
      const v = /^es-[A-Z]{2}-[A-Za-z0-9]+Neural$/.test(String(voice)) ? voice : "es-MX-JorgeNeural";
      res = await fetchImpl(`https://${azureRegion()}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": env("AZURE_SPEECH_KEY"),
          "content-type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
          "User-Agent": "filosofia-video",
        },
        body: azureSsml(input, v, deep),
        signal: AbortSignal.timeout(55_000),
      });
    } else if (provider === "openai") {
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
  const name = provider === "openai" ? "OpenAI" : provider === "azure" ? "Microsoft" : "ElevenLabs";
  if (res.status === 401 || res.status === 403) throw new AiError(`${name} rechazó la clave de API.`, 502);
  if (res.status === 429) throw new AiError(provider === "azure" ? "Microsoft: demasiadas peticiones seguidas o se acabaron los caracteres gratis del mes. Espera un minuto e intenta de nuevo." : `${name}: límite alcanzado o sin saldo. Revisa tu cuenta.`, provider === "azure" ? 429 : 503);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new AiError(`Error de ${name} (${res.status}). ${detail.slice(0, 200)}`);
  }
  return { provider, audio: new Uint8Array(await res.arrayBuffer()) };
}
