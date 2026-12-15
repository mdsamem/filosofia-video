// Énfasis audible: la palabra *enfatizada* debe quedar ≈ 6 dB más fuerte que el resto, en varios estilos.
import { chromium } from "playwright";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const p = await b.newPage();
await p.route("https://cdn.jsdelivr.net/**", r => r.abort());
await p.goto("http://localhost:4173/");
const out = await p.evaluate(async () => {
  const vs = await import("/js/voicestudio.js");
  const sr = 48000, len = sr * 4, raw = new AudioBuffer({ numberOfChannels: 1, length: len, sampleRate: sr });
  const d = raw.getChannelData(0);
  // tramo normal 0.2–1.4 s, silencio, tramo "enfatizado" 1.8–2.6 s, silencio, normal 3.0–3.8 s
  const seg = [[0.2, 1.4], [1.8, 2.6], [3.0, 3.8]];
  for (const [a, bb] of seg) for (let i = a * sr; i < bb * sr; i++) d[i] = 0.2 * Math.sin(2 * Math.PI * 180 * i / sr) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 5 * i / sr));
  const res = {};
  for (const id of ["filosofica", "reflexiva", "militar"]) {
    const s = vs.voiceSettings(id, "reflexiva", 1);
    const o = await vs.styleRaw(raw, s, { emph: [[1.8, 2.6]], breaths: false, variable: false });
    const od = o.getChannelData(0), chunks = vs.splitVoice(o);
    const rms = chunks.map((c) => { let q = 0; for (let i = c.start; i < c.end; i++) q += od[i] * od[i]; return Math.sqrt(q / (c.end - c.start)); });
    res[id] = { chunks: chunks.length, rmsDb: rms.map((x) => (20 * Math.log10(x)).toFixed(1)), emphGainDb: (20 * Math.log10(rms[1] / rms[0])).toFixed(1) };
  }
  return res;
});
console.log(JSON.stringify(out));
if (Object.values(out).some((x) => Number(x.emphGainDb) < 5 || x.chunks !== 3)) { console.error("FALLA: el énfasis no se oye más fuerte"); process.exitCode = 1; }
await b.close();
