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
  // 1080×1920 (vertical) necesita nivel H.264 4.0; 1280×720 cabe en 3.1.
  const big = width * height > 921_600;
  const codecs = big ? ["avc1.640028", "avc1.4d0028", "avc1.420028"] : ["avc1.42001f", "avc1.4d401f", "avc1.640028"];
  for (const codec of codecs) {
    const cfg = { codec, width, height, bitrate: big ? 6_000_000 : 3_000_000, framerate: FPS, avc: { format: "avc" } };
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
 * intro / outro: videos propios ({ video: HTMLVideoElement, duration }) que van antes y después.
 * `audio` debe traer ya mezclado el audio completo (intro + video generado + despedida).
 * @param {{ tl: any, audio: AudioBuffer, intro?: any, outro?: any, width?: number, height?: number, onProgress?: (p: number) => void, signal?: AbortSignal }} o
 * @returns {Promise<Blob>}
 */
export async function exportMp4({ tl, audio, intro = null, outro = null, width = 1280, height = 720, onProgress, signal }) {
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

  // Lienzo en memoria normal (willReadFrequently), no en la tarjeta de video: en videos largos el
  // navegador “perdía” el lienzo de la GPU y VideoFrame fallaba con “Invalid source state”.
  const mk = () => {
    const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
    return [c, c.getContext("2d", { alpha: false, willReadFrequently: true })];
  };
  let [canvas, ctx] = mk();
  const draw = async (t) => {
    if (t < introDur) await drawClip(ctx, width, height, intro.video, t);
    else if (t >= mainEnd && outro) await drawClip(ctx, width, height, outro.video, Math.min(t - mainEnd, outro.duration - 0.02));
    else drawFrame(ctx, width, height, tl, Math.min(t - introDur, tl.total - 0.001));
  };
  /** Cuadro de video; si el lienzo se perdió, se rehace y se usa una copia de sus píxeles. */
  const makeFrame = async (t, init) => {
    try {
      return new VideoFrame(canvas, init);
    } catch {
      [canvas, ctx] = mk();
      await draw(t);
      const px = ctx.getImageData(0, 0, width, height);
      return new VideoFrame(px.data, { ...init, format: "RGBA", codedWidth: width, codedHeight: height });
    }
  };
  // Evita que la computadora se suspenda o apague la pantalla durante la exportación.
  let wake = null;
  try { wake = await navigator.wakeLock?.request("screen"); } catch {}
  const introDur = intro?.duration ?? 0;
  const mainEnd = introDur + tl.total;
  const frames = Math.ceil((mainEnd + (outro?.duration ?? 0)) * FPS);
  const sr = audio.sampleRate;
  const block = sr / 10; // 100 ms de audio por bloque
  let audioPos = 0;
  const left = audio.getChannelData(0), right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;

  try {
  for (let f = 0; f < frames; f++) {
    if (signal?.aborted) throw new DOMException("Exportación cancelada", "AbortError");
    if (failure) throw failure;
    const t = f / FPS;
    await draw(t);
    const frame = await makeFrame(t, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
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
    // No acumular cuadros en memoria si el codificador va más lento.
    while (venc.encodeQueueSize > 8 && !failure) await new Promise((r) => setTimeout(r, 4));
    if (f % 15 === 0) {
      onProgress?.(f / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
    await venc.flush();
    await aenc.flush();
    if (failure) throw failure;
  } finally {
    try { venc.state !== "closed" && venc.close(); } catch {}
    try { aenc.state !== "closed" && aenc.close(); } catch {}
    try { await wake?.release(); } catch {}
  }
  onProgress?.(1);
  return new Blob([writer.finalize()], { type: "video/mp4" });
}

/** Dibuja el cuadro del video propio en el tiempo t, centrado sobre negro. */
export async function drawClip(ctx, W, H, video, t) {
  if (Math.abs(video.currentTime - t) > 0.001) {
    await new Promise((resolve) => {
      const done = () => { clearTimeout(to); video.removeEventListener("seeked", done); resolve(); };
      const to = setTimeout(done, 1500);
      video.addEventListener("seeked", done);
      video.currentTime = t;
    });
  }
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const vw = video.videoWidth || W, vh = video.videoHeight || H;
  const k = Math.min(W / vw, H / vh);
  const w = vw * k, h = vh * k;
  ctx.drawImage(video, (W - w) / 2, (H - h) / 2, w, h);
}

const toU8 = (d) => (d instanceof Uint8Array ? d : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d));
