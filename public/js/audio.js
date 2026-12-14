// Audio: decodificar la voz de cada escena y mezclar todo (voz + música opcional)
// en un único AudioBuffer de 48 kHz estéreo. Lo usan la vista previa y la exportación.
export const SAMPLE_RATE = 48000;

let ctx;
const audioCtx = () => (ctx ??= new AudioContext({ sampleRate: SAMPLE_RATE }));

export async function decode(blobOrBuffer) {
  const buf = blobOrBuffer instanceof Blob ? await blobOrBuffer.arrayBuffer() : blobOrBuffer.slice(0);
  return audioCtx().decodeAudioData(buf);
}

/**
 * @param {ReturnType<import("./timeline.js").buildTimeline>} tl
 * @param {AudioBuffer[]} voices  una por escena, en orden
 * @param {AudioBuffer | null} music  pista de fondo opcional (se repite)
 */
export async function mix(tl, voices, music, musicVolume = 0.12) {
  const length = Math.ceil(tl.total * SAMPLE_RATE);
  const off = new OfflineAudioContext(2, length, SAMPLE_RATE);
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 3;
  comp.connect(off.destination);
  tl.scenes.forEach((s, i) => {
    if (!voices[i]) return;
    const src = off.createBufferSource();
    src.buffer = voices[i];
    src.connect(comp);
    src.start(s.audioStart);
  });
  if (music) {
    const src = off.createBufferSource();
    src.buffer = music;
    src.loop = true;
    const g = off.createGain();
    g.gain.setValueAtTime(0, 0);
    g.gain.linearRampToValueAtTime(musicVolume, 1.5);
    g.gain.setValueAtTime(musicVolume, Math.max(1.5, tl.total - 3));
    g.gain.linearRampToValueAtTime(0, tl.total);
    src.connect(g).connect(comp);
    src.start(0);
  }
  return off.startRendering();
}

/** Reproductor de la mezcla para la vista previa. */
export function createPlayer(buffer) {
  let src = null, startedAt = 0, offset = 0;
  return {
    get playing() { return !!src; },
    time() { return src ? audioCtx().currentTime - startedAt : offset; },
    async play(from = offset) {
      await audioCtx().resume();
      this.stop();
      src = audioCtx().createBufferSource();
      src.buffer = buffer;
      src.connect(audioCtx().destination);
      offset = Math.max(0, Math.min(from, buffer.duration));
      startedAt = audioCtx().currentTime - offset;
      src.start(0, offset);
      src.onended = () => { if (src) { offset = buffer.duration; src = null; } };
    },
    pause() { if (src) { offset = this.time(); this.stop(); } },
    stop() { if (src) { const s = src; src = null; s.onended = null; try { s.stop(); } catch {} } },
    seek(t) { const was = !!src; offset = t; if (was) this.play(t); },
  };
}

/** WAV de silencio (mono, 8 kHz): da su duración a una escena sin voz. */
export function silentWav(seconds) {
  const rate = 8000, n = Math.max(1, Math.round(seconds * rate)), bytes = n * 2;
  const v = new DataView(new ArrayBuffer(44 + bytes));
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + bytes, true); s(8, "WAVE"); s(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, "data"); v.setUint32(40, bytes, true);
  return new Blob([v.buffer], { type: "audio/wav" });
}

/** Une audio de intro + mezcla principal + despedida en una sola pista. */
export async function assemble(main, intro, outro) {
  const iDur = intro?.duration ?? 0, oDur = outro?.duration ?? 0;
  const length = Math.ceil((iDur + main.duration + oDur) * SAMPLE_RATE);
  const off = new OfflineAudioContext(2, length, SAMPLE_RATE);
  const put = (buf, at) => {
    if (!buf) return;
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start(at);
  };
  put(intro?.audio, 0);
  put(main, iDur);
  put(outro?.audio, iDur + main.duration);
  return off.startRendering();
}

/** AudioBuffer (canal 0) → WAV de 16 bits. */
export function encodeWav(buf) {
  const ch = buf.getChannelData(0), n = ch.length, bytes = n * 2;
  const v = new DataView(new ArrayBuffer(44 + bytes));
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + bytes, true); s(8, "WAVE"); s(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, "data"); v.setUint32(40, bytes, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, ch[i])) * 0x7fff, true);
  return new Blob([v.buffer], { type: "audio/wav" });
}
