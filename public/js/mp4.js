// Escritor MP4 mínimo (ISO BMFF, "faststart": moov antes de mdat).
// Pistas: vídeo H.264 (avc1/avcC, sin B-frames) y audio AAC (mp4a/esds) u Opus (Opus/dOps).
// Recibe muestras ya codificadas (WebCodecs) y devuelve el archivo completo.

const enc = new TextEncoder();

class Bytes {
  constructor() { this.parts = []; this.length = 0; }
  push(u8) { this.parts.push(u8); this.length += u8.byteLength; return this; }
  u8(v) { return this.push(Uint8Array.of(v & 0xff)); }
  u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v); return this.push(b); }
  u24(v) { return this.push(Uint8Array.of((v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)); }
  u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0); return this.push(b); }
  i16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v); return this.push(b); }
  str(s) { return this.push(enc.encode(s)); }
  zeros(n) { return this.push(new Uint8Array(n)); }
  concat() { const out = new Uint8Array(this.length); let o = 0; for (const p of this.parts) { out.set(p, o); o += p.byteLength; } return out; }
}

function box(type, ...children) {
  const body = new Bytes();
  for (const c of children) body.push(c instanceof Uint8Array ? c : c.concat());
  const b = new Bytes().u32(8 + body.length).str(type);
  b.push(body.concat());
  return b.concat();
}
const fullBox = (type, version, flags, ...children) => box(type, new Bytes().u8(version).u24(flags), ...children);
const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];

function descriptor(tag, payload) {
  // Longitud en 4 bytes (forma extendida), aceptada por todos los lectores.
  const n = payload.byteLength;
  return new Bytes().u8(tag).u8(0x80 | ((n >>> 21) & 0x7f)).u8(0x80 | ((n >>> 14) & 0x7f)).u8(0x80 | ((n >>> 7) & 0x7f)).u8(n & 0x7f).push(payload).concat();
}

/** Duraciones por muestra (unidades de la pista) a partir de marcas de tiempo en µs. */
function sampleDurations(samples, timescale) {
  const ticks = (us) => Math.round((us * timescale) / 1e6);
  return samples.map((s, i) => {
    const next = samples[i + 1];
    const d = next ? ticks(next.timestamp) - ticks(s.timestamp) : ticks(s.duration ?? 0);
    return Math.max(1, d);
  });
}
function runLength(values) {
  const out = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last && last[1] === v) last[0]++;
    else out.push([1, v]);
  }
  return out;
}

export class Mp4Writer {
  /**
   * @param {{ video: { width: number, height: number, description: Uint8Array },
   *           audio?: { codec: "aac" | "opus", sampleRate: number, channels: number, description?: Uint8Array } }} cfg
   */
  constructor(cfg) {
    this.cfg = cfg;
    this.video = [];
    this.audio = [];
    this.order = []; // orden de llegada = orden en mdat (entrelazado natural)
  }
  addVideo(data, { timestamp, duration, key }) {
    const s = { data: new Uint8Array(data), timestamp, duration, key: !!key };
    this.video.push(s);
    this.order.push(s);
  }
  addAudio(data, { timestamp, duration }) {
    const s = { data: new Uint8Array(data), timestamp, duration, key: true };
    this.audio.push(s);
    this.order.push(s);
  }
  setVideoDescription(d) { this.cfg.video.description = new Uint8Array(d); }
  setAudioDescription(d) { if (this.cfg.audio) this.cfg.audio.description = d ? new Uint8Array(d) : undefined; }

  finalize() {
    if (!this.video.length) throw new Error("No hay fotogramas de vídeo.");
    if (!this.cfg.video.description) throw new Error("Falta la descripción avcC del vídeo.");
    const tracks = [{ kind: "video", id: 1, timescale: 90000, samples: this.video }];
    if (this.cfg.audio && this.audio.length) tracks.push({ kind: "audio", id: 2, timescale: this.cfg.audio.sampleRate, samples: this.audio });
    for (const t of tracks) {
      t.durations = sampleDurations(t.samples, t.timescale);
      t.total = t.durations.reduce((a, b) => a + b, 0);
    }
    const mdatPayload = this.order.reduce((a, s) => a + s.data.byteLength, 0);
    if (mdatPayload + 1e6 > 0xffffffff) throw new Error("El vídeo supera 4 GB.");

    const ftyp = box("ftyp", new Bytes().str("isom").u32(512).str("isom").str("iso2").str("avc1").str("mp41"));
    // Los offsets de stco tienen tamaño fijo: el tamaño de moov no depende de sus valores.
    const moovFor = (offsets) => this.#moov(tracks, offsets);
    const placeholder = new Map(this.order.map((s) => [s, 0]));
    const moovSize = moovFor(placeholder).byteLength;
    const offsets = new Map();
    let pos = ftyp.byteLength + moovSize + 8;
    for (const s of this.order) { offsets.set(s, pos); pos += s.data.byteLength; }
    const moov = moovFor(offsets);

    const out = new Uint8Array(ftyp.byteLength + moov.byteLength + 8 + mdatPayload);
    let o = 0;
    out.set(ftyp, o); o += ftyp.byteLength;
    out.set(moov, o); o += moov.byteLength;
    new DataView(out.buffer).setUint32(o, 8 + mdatPayload); out.set(enc.encode("mdat"), o + 4); o += 8;
    for (const s of this.order) { out.set(s.data, o); o += s.data.byteLength; }
    return out;
  }

  #moov(tracks, offsets) {
    const movieDurMs = Math.max(...tracks.map((t) => Math.round((t.total * 1000) / t.timescale)));
    const mvhd = new Bytes().u32(0).u32(0).u32(1000).u32(movieDurMs).u32(0x00010000).u16(0x0100).zeros(10);
    MATRIX.forEach((m) => mvhd.u32(m));
    mvhd.zeros(24).u32(tracks.length + 1);
    return box("moov", fullBox("mvhd", 0, 0, mvhd), ...tracks.map((t) => this.#trak(t, offsets, movieDurMs)));
  }

  #trak(t, offsets, movieDurMs) {
    const isVideo = t.kind === "video";
    const { width, height } = this.cfg.video;
    const tkhd = new Bytes().u32(0).u32(0).u32(t.id).u32(0).u32(Math.round((t.total * 1000) / t.timescale)).zeros(8).u16(0).u16(0).u16(isVideo ? 0 : 0x0100).u16(0);
    MATRIX.forEach((m) => tkhd.u32(m));
    tkhd.u32(isVideo ? width << 16 : 0).u32(isVideo ? height << 16 : 0);

    const mdhd = new Bytes().u32(0).u32(0).u32(t.timescale).u32(t.total).u16(0x55c4).u16(0);
    const hdlr = new Bytes().u32(0).str(isVideo ? "vide" : "soun").zeros(12).str(isVideo ? "VideoHandler" : "SoundHandler").u8(0);
    const mediaHeader = isVideo ? fullBox("vmhd", 0, 1, new Bytes().zeros(8)) : fullBox("smhd", 0, 0, new Bytes().zeros(4));
    const dinf = box("dinf", fullBox("dref", 0, 0, new Bytes().u32(1), fullBox("url ", 0, 1)));

    const stts = new Bytes();
    const runs = runLength(t.durations);
    stts.u32(runs.length);
    runs.forEach(([n, d]) => stts.u32(n).u32(d));
    const stsz = new Bytes().u32(0).u32(t.samples.length);
    t.samples.forEach((s) => stsz.u32(s.data.byteLength));
    const stco = new Bytes().u32(t.samples.length);
    t.samples.forEach((s) => stco.u32(offsets.get(s)));
    const stsc = new Bytes().u32(1).u32(1).u32(1).u32(1); // 1 muestra por chunk

    const stblChildren = [fullBox("stsd", 0, 0, new Bytes().u32(1), isVideo ? this.#avc1() : this.#audioEntry()), fullBox("stts", 0, 0, stts)];
    if (isVideo) {
      const keys = t.samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
      const stss = new Bytes().u32(keys.length);
      keys.forEach((k) => stss.u32(k));
      stblChildren.push(fullBox("stss", 0, 0, stss));
    }
    stblChildren.push(fullBox("stsc", 0, 0, stsc), fullBox("stsz", 0, 0, stsz), fullBox("stco", 0, 0, stco));

    return box("trak", fullBox("tkhd", 0, 3, tkhd), box("mdia", fullBox("mdhd", 0, 0, mdhd), fullBox("hdlr", 0, 0, hdlr), box("minf", mediaHeader, dinf, box("stbl", ...stblChildren))));
  }

  #avc1() {
    const { width, height, description } = this.cfg.video;
    const b = new Bytes().zeros(6).u16(1).u16(0).u16(0).zeros(12).u16(width).u16(height).u32(0x00480000).u32(0x00480000).u32(0).u16(1).zeros(32).u16(0x0018).i16(-1);
    return box("avc1", b, box("avcC", description));
  }

  #audioEntry() {
    const a = this.cfg.audio;
    const head = new Bytes().zeros(6).u16(1).zeros(8).u16(a.channels).u16(16).u16(0).u16(0).u32((a.sampleRate & 0xffff) << 16 >>> 0);
    if (a.codec === "opus") {
      // dOps (Opus en ISO BMFF): big-endian; si WebCodecs da un OpusHead se toma su pre-skip.
      let preSkip = 312;
      const d = a.description;
      if (d && d.byteLength >= 12 && new TextDecoder().decode(d.subarray(0, 8)) === "OpusHead") preSkip = d[10] | (d[11] << 8);
      const dops = new Bytes().u8(0).u8(a.channels).u16(preSkip).u32(a.sampleRate).i16(0).u8(0);
      return box("Opus", head, box("dOps", dops));
    }
    const asc = a.description ?? defaultAsc(a.sampleRate, a.channels);
    const dsi = descriptor(0x05, asc);
    const dcd = descriptor(0x04, new Bytes().u8(0x40).u8(0x15).u24(0).u32(128000).u32(128000).push(dsi).concat());
    const sl = descriptor(0x06, Uint8Array.of(0x02));
    const es = descriptor(0x03, new Bytes().u16(0).u8(0).push(dcd).push(sl).concat());
    return box("mp4a", head, fullBox("esds", 0, 0, es));
  }
}

const SR = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** AudioSpecificConfig AAC-LC (2 bytes) si el codificador no la entrega. */
export function defaultAsc(sampleRate, channels) {
  const idx = Math.max(0, SR.indexOf(sampleRate));
  return Uint8Array.of((2 << 3) | (idx >> 1), ((idx & 1) << 7) | (channels << 3));
}
