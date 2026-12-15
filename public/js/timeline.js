// Línea de tiempo del vídeo: escenas, subtítulos y tarjetas. Lógica pura.

export const GAP = 0.35; // silencio entre escenas (s)
export const TITLE_SEC = 3.5; // título sobre el inicio de la primera escena
export const OUTRO_SEC = 4.5; // cierre con el nombre del canal

/** Divide la narración en frases cortas para subtítulos (máx. ~8 palabras). */
export function chunkPhrases(text, maxWords = 8) {
  const sentences = String(text ?? "").replace(/\s+/g, " ").trim().match(/[^.!?¿¡;:…]+[.!?;:…]*|[¿¡][^?!]+[?!]?/g) ?? [];
  const out = [];
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    const parts = s.split(/(?<=,)\s+/);
    for (const p of parts) {
      const words = p.split(" ").filter(Boolean);
      if (words.length <= maxWords) {
        out.push(words.join(" "));
        continue;
      }
      const n = Math.ceil(words.length / maxWords);
      const size = Math.ceil(words.length / n);
      for (let i = 0; i < words.length; i += size) out.push(words.slice(i, i + size).join(" "));
    }
  }
  // Une fragmentos de 1-2 palabras: si terminan en coma, con el siguiente
  // ("Para Deleuze, el deseo…"); si no, con el anterior, sin cruzar el fin de una oración.
  const merged = [];
  const n = (x) => x.split(" ").length;
  for (let i = 0; i < out.length; i++) {
    let c = out[i];
    if (n(c) <= 2 && /[,:;]$/.test(c) && out[i + 1] && n(c) + n(out[i + 1]) <= maxWords + 2) {
      out[i + 1] = `${c} ${out[i + 1]}`;
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev && n(c) <= 2 && !/[.!?…]$/.test(prev) && n(prev) + n(c) <= maxWords + 2) merged[merged.length - 1] = `${prev} ${c}`;
    else merged.push(c);
  }
  return merged;
}

/**
 * @param {{ title: string, channel: string, scenes: { narration: string, onScreenText: string, mood: string, duration: number }[] }} p
 * duration = duración real del audio de la escena (s).
 */
export function buildTimeline(p) {
  const scenes = [];
  const subtitles = [];
  let t = 0;
  p.scenes.forEach((s, i) => {
    const dur = Math.max(0.5, Number(s.duration) || 0);
    const start = t;
    const audioEnd = start + dur;
    const end = audioEnd + (i < p.scenes.length - 1 ? GAP : 0.6);
    // Silencios de dirección ya incluidos en el audio (pausa antes/después de la escena).
    const padB = Math.min(dur * 0.4, Number(s.pauseBefore) || 0), padA = Math.min(dur * 0.4, Number(s.pauseAfter) || 0);
    scenes.push({ index: i, start, end, audioStart: start, audioEnd, mood: s.mood, onScreenText: s.onScreenText, titleText: s.titleText ?? "", camera: s.camera ?? "", transition: s.transition ?? "", music: s.music ?? "", musicIntensity: s.musicIntensity, img: s.img ?? null, credit: s.credit ?? "" });
    // Los subtítulos no muestran las marcas de énfasis (*…*) ni de pausa ([pausa N]).
    const phrases = chunkPhrases(String(s.narration ?? "").replace(/\[pausa[^\]]*\]/gi, " ").replace(/\*/g, ""));
    const weights = phrases.map((x) => x.length + 4);
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const usable = Math.max(0.3, dur - 0.15 - padB - padA);
    let c = start + 0.05 + padB;
    phrases.forEach((text, k) => {
      const d = (weights[k] / sum) * usable;
      subtitles.push({ start: c, end: c + d, text, scene: i });
      c += d;
    });
    t = end;
  });
  const outroStart = t;
  // Los shorts verticales llevan título y cierre más breves.
  const titleSec = p.titleSec ?? TITLE_SEC, outroSec = p.outroSec ?? OUTRO_SEC;
  return { title: p.title, channel: p.channel, scenes, subtitles, outroStart, titleSec, outroSec, total: outroStart + outroSec };
}

/** Elementos activos en el instante t (búsqueda binaria para vídeos largos). */
function findAt(list, t) {
  let lo = 0, hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t < list[mid].start) hi = mid - 1;
    else if (t >= list[mid].end) lo = mid + 1;
    else return mid;
  }
  return -1;
}
export const sceneAt = (tl, t) => findAt(tl.scenes, t);
export const subtitleAt = (tl, t) => findAt(tl.subtitles, t);

export const fmtTime = (s) => {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
};
