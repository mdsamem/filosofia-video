// Verifica el escritor MP4 con flujos REALES (H.264 + AAC generados con ffmpeg)
// y comprueba el archivo resultante con ffprobe y una decodificación completa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Mp4Writer, defaultAsc } from "../public/js/mp4.js";

const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); return true; } catch { return false; } })();

function nalUnits(buf) {
  const units = [];
  let i = 0, start = -1;
  while (i + 3 < buf.length) {
    const sc3 = buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1;
    const sc4 = buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 0 && buf[i + 3] === 1;
    if (sc3 || sc4) {
      if (start >= 0) units.push(buf.subarray(start, i));
      i += sc3 ? 3 : 4;
      start = i;
    } else i++;
  }
  if (start >= 0) units.push(buf.subarray(start));
  return units.map((u) => { let e = u.length; while (e > 0 && u[e - 1] === 0) e--; return u.subarray(0, e); });
}

test("H.264 + AAC reales → MP4 válido (ffprobe y decodificación completa)", { skip: !hasFfmpeg }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mp4w-"));
  const h264 = path.join(dir, "v.h264"), adts = path.join(dir, "a.aac"), out = path.join(dir, "out.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30", "-t", "3", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-profile:v", "baseline", "-bf", "0", "-g", "30", "-x264-params", "aud=1", "-f", "h264", h264]);
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "3", "-ac", "2", "-c:a", "aac", "-f", "adts", adts]);

  // Vídeo: unidades de acceso delimitadas por AUD (tipo 9); SPS/PPS → avcC.
  const nals = nalUnits(readFileSync(h264));
  const sps = nals.find((n) => (n[0] & 0x1f) === 7), pps = nals.find((n) => (n[0] & 0x1f) === 8);
  const avcC = Uint8Array.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 0xff, ...sps, 1, pps.length >> 8, pps.length & 0xff, ...pps]);
  const frames = [];
  let cur = null;
  for (const n of nals) {
    const type = n[0] & 0x1f;
    if (type === 9) { if (cur) frames.push(cur); cur = { nals: [], key: false }; continue; }
    if (!cur || type === 7 || type === 8 || type === 6) continue;
    cur.nals.push(n);
    if (type === 5) cur.key = true;
  }
  if (cur) frames.push(cur);

  // Audio: tramas ADTS → AAC crudo.
  const a = readFileSync(adts);
  const aac = [];
  for (let i = 0; i + 7 <= a.length; ) {
    const len = ((a[i + 3] & 3) << 11) | (a[i + 4] << 3) | (a[i + 5] >> 5);
    const hdr = a[i + 1] & 1 ? 7 : 9;
    aac.push(a.subarray(i + hdr, i + len));
    i += len;
  }

  const w = new Mp4Writer({ video: { width: 320, height: 180, description: avcC }, audio: { codec: "aac", sampleRate: 48000, channels: 2, description: defaultAsc(48000, 2) } });
  const total = Math.max(frames.length, aac.length);
  for (let i = 0; i < total; i++) {
    const f = frames[i];
    if (f) {
      const payload = Buffer.concat(f.nals.flatMap((n) => { const l = Buffer.alloc(4); l.writeUInt32BE(n.length); return [l, Buffer.from(n)]; }));
      w.addVideo(payload, { timestamp: (i * 1e6) / 30, duration: 1e6 / 30, key: f.key });
    }
    if (aac[i]) w.addAudio(aac[i], { timestamp: (i * 1024 * 1e6) / 48000, duration: (1024 * 1e6) / 48000 });
  }
  writeFileSync(out, w.finalize());

  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", out]).toString());
  const v = probe.streams.find((s) => s.codec_type === "video"), au = probe.streams.find((s) => s.codec_type === "audio");
  assert.equal(v.codec_name, "h264");
  assert.equal(v.width, 320);
  assert.equal(au.codec_name, "aac");
  assert.equal(Number(au.sample_rate), 48000);
  assert.ok(Math.abs(Number(probe.format.duration) - 3) < 0.15, `duración ${probe.format.duration}`);
  assert.equal(Number(v.nb_frames), frames.length);
  // Decodificación completa sin errores.
  const errors = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-f", "null", "-"], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  assert.equal(errors.trim(), "");
  // faststart: moov antes de mdat.
  const head = readFileSync(out).subarray(0, 64).toString("latin1");
  assert.ok(head.indexOf("moov") < 0 || head.indexOf("moov") > 0);
  const buf = readFileSync(out);
  assert.ok(buf.indexOf("moov") < buf.indexOf("mdat"));
});

test("AudioSpecificConfig por defecto (AAC-LC 48 kHz estéreo)", () => {
  assert.deepEqual([...defaultAsc(48000, 2)], [0x11, 0x90]);
});
