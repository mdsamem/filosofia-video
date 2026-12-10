// Exportación a MP4 en el navegador con WebCodecs (H.264 + AAC; Opus si el
// equipo no codifica AAC). Más rápido que tiempo real: no hay que esperar 10 min.
import { Mp4Writer } from "./mp4.js";
import { drawFrame } from "./render.js";

export const FPS = 30;

export async function supportsExport() {
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return { ok: false, reason: "Tu navegador no tiene WebCodecs. Usa Chrome o Edge actualizados en computadora." };
  const v = await pickVideoConfig(1280, 720);
  if (!v) return { ok: false, reason: "Tu navegador no puede codificar H.264." };
  const a = await pickAudioConfig();
  if (!a) return { ok: false, reason: "Tu navegador no puede codificar audio AAC ni Opus." };
  return { ok: true, audioCodec: a.codec.startsWith("mp4a") ? "AAC" : "Opus" };
}

async function pickVideoConfig(width, height) {
  for (const codec of ["avc1.42001f", "avc1.4d401f", "avc1.640028"]) {
    const cfg = { codec, width, height, bitrate: 3_000_000, framerate: FPS, avc: { format: "avc" } };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch {}
  }
  return null;
}
async function pickAudioConfig() {
  for (const codec of ["mp4a.40.2", "opus"]) {
    const cfg = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 };
    try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return cfg; } catch {}
  }
  return null;
}

/**
 * @param {{ tl: any, audio: AudioBuffer, width?: number, height?: number, onProgress?: (p: number) => void, signal?: AbortSignal }} o
 * @returns {Promise<Blob>}
 */
export async function exportMp4({ tl, audio, width = 1280, height = 720, onProgress, signal }) {
  const vcfg = await pickVideoConfig(width, height);
  const acfg = await pickAudioConfig();
  if (!vcfg || !acfg) throw new Error("Este navegador no puede exportar MP4. Usa Chrome o Edge en computadora.");
  const writer = new Mp4Writer({ video: { width, height }, audio: { codec: acfg.codec === "opus" ? "opus" : "aac", sampleRate: 48000, channels: 2 } });
  let failure = null;

  const venc = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) writer.setVideoDescription(toU8(meta.decoderConfig.description));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      writer.addVideo(data, { timestamp: chunk.timestamp, duration: chunk.duration ?? 1e6 / FPS, key: chunk.type === "key" });
    },
    error: (e) => (failure = e),
  });
  venc.configure(vcfg);
  const aenc = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) writer.setAudioDescription(toU8(meta.decoderConfig.description));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      writer.addAudio(data, { timestamp: chunk.timestamp, duration: chunk.duration ?? 0 });
    },
    error: (e) => (failure = e),
  });
  aenc.configure(acfg);

  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d", { alpha: false });
  const frames = Math.ceil(tl.total * FPS);
  const sr = audio.sampleRate;
  const block = sr / 10; // 100 ms de audio por bloque
  let audioPos = 0;
  const left = audio.getChannelData(0), right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;

  for (let f = 0; f < frames; f++) {
    if (signal?.aborted) throw new DOMException("Exportación cancelada", "AbortError");
    if (failure) throw failure;
    const t = f / FPS;
    drawFrame(ctx, width, height, tl, t);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    venc.encode(frame, { keyFrame: f % (FPS * 2) === 0 });
    frame.close();
    // Audio entrelazado: lo que corresponde hasta este fotograma.
    const target = Math.min(audio.length, Math.ceil((f + 1) * (sr / FPS)));
    while (audioPos < target) {
      const n = Math.min(block, audio.length - audioPos);
      const planar = new Float32Array(n * 2);
      planar.set(left.subarray(audioPos, audioPos + n), 0);
      planar.set(right.subarray(audioPos, audioPos + n), n);
      const ad = new AudioData({ format: "f32-planar", sampleRate: sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((audioPos * 1e6) / sr), data: planar });
      aenc.encode(ad);
      ad.close();
      audioPos += n;
    }
    if (venc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0));
    if (f % 15 === 0) {
      onProgress?.(f / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  await venc.flush();
  await aenc.flush();
  if (failure) throw failure;
  venc.close();
  aenc.close();
  onProgress?.(1);
  return new Blob([writer.finalize()], { type: "video/mp4" });
}

const toU8 = (d) => (d instanceof Uint8Array ? d : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d));
