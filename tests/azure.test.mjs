// Voces de Microsoft Azure: proveedor, SSML, lista de voces y síntesis (sin red).
import { test } from "node:test";
import assert from "node:assert/strict";
import { azureSsml, azureVoices, synthesize, ttsProvider } from "../netlify/lib/tts.mjs";

const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const AZ = { AZURE_SPEECH_KEY: "k", AZURE_SPEECH_REGION: "South Central US", OPENAI_API_KEY: "sk-o", TTS_PROVIDER: undefined, ELEVENLABS_API_KEY: undefined };

test("Azure tiene prioridad cuando hay clave y región", async () => {
  await withEnv(AZ, () => assert.equal(ttsProvider(), "azure"));
  await withEnv({ ...AZ, AZURE_SPEECH_REGION: undefined }, () => assert.equal(ttsProvider(), "openai"));
});

test("SSML: escapa el texto y baja tono y velocidad", () => {
  const x = azureSsml("A < B & \"c\"", "es-MX-JorgeNeural", 0.85);
  assert.match(x, /xml:lang="es-MX"/);
  assert.match(x, /<voice name="es-MX-JorgeNeural">/);
  assert.match(x, /rate="-12%" pitch="-9%"/);
  assert.match(x, /A &lt; B &amp; &quot;c&quot;/);
  assert.match(azureSsml("hola", "es-ES-AlvaroNeural", 1), /rate="0%" pitch="0%"/);
});

test("lista de voces: solo español, México primero", async () => {
  await withEnv(AZ, async () => {
    let url;
    const fake = async (u, init) => {
      url = u;
      assert.equal(init.headers["Ocp-Apim-Subscription-Key"], "k");
      return new Response(JSON.stringify([
        { ShortName: "es-ES-AlvaroNeural", LocalName: "Álvaro", Locale: "es-ES", Gender: "Male", VoiceType: "Neural" },
        { ShortName: "en-US-AriaNeural", LocalName: "Aria", Locale: "en-US", Gender: "Female", VoiceType: "Neural" },
        { ShortName: "es-MX-DaliaNeural", LocalName: "Dalia", Locale: "es-MX", Gender: "Female", VoiceType: "Neural" },
      ]));
    };
    const list = await azureVoices(fake);
    assert.equal(url, "https://southcentralus.tts.speech.microsoft.com/cognitiveservices/voices/list");
    assert.deepEqual(list.map((v) => v.id), ["es-MX-DaliaNeural", "es-ES-AlvaroNeural"]);
    assert.equal(list[0].label, "Dalia · México · mujer");
  });
});

test("síntesis: SSML a Azure, MP3 de vuelta; 429 se avisa como 429", async () => {
  await withEnv(AZ, async () => {
    let sent;
    const ok = async (u, init) => { sent = { u, init }; return new Response(new Uint8Array([1, 2, 3])); };
    const r = await synthesize({ text: "Hola", voice: "es-AR-TomasNeural", deep: 0.9 }, ok);
    assert.equal(r.provider, "azure");
    assert.equal(sent.u, "https://southcentralus.tts.speech.microsoft.com/cognitiveservices/v1");
    assert.equal(sent.init.headers["X-Microsoft-OutputFormat"], "audio-24khz-96kbitrate-mono-mp3");
    assert.match(sent.init.body, /es-AR-TomasNeural/);
    // Un nombre de voz raro no se inyecta en el SSML.
    await synthesize({ text: "Hola", voice: '"><x/>' }, ok);
    assert.match(sent.init.body, /es-MX-JorgeNeural/);
    await assert.rejects(synthesize({ text: "Hola", voice: "es-MX-DaliaNeural" }, async () => new Response("", { status: 429 })), (e) => e.status === 429);
  });
});
