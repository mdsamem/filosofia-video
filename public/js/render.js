// Dibujo de cada fotograma (vista previa y exportación usan exactamente lo mismo).
// Fondos animados por "ánimo", palabra clave grande, subtítulo en recuadro,
// tarjeta de título, cierre con el canal y aviso permanente de voz con IA.
import { OUTRO_SEC, TITLE_SEC, sceneAt, subtitleAt } from "./timeline.js";

export const PALETTES = {
  calma: { a: "#0f2027", b: "#2c5364", accent: "#9be7ff" },
  misterio: { a: "#0b0b1a", b: "#2a1b3d", accent: "#c3b1ff" },
  tension: { a: "#1a0505", b: "#4a0e0e", accent: "#ff9a76" },
  melancolia: { a: "#16191f", b: "#3a4352", accent: "#b0bec5" },
  esperanza: { a: "#0d2b1d", b: "#2e6b4a", accent: "#d4edb0" },
  revelacion: { a: "#231500", b: "#6b4a00", accent: "#ffe08a" },
};

export const FONTS = { title: "'Playfair Display', Georgia, serif", body: "'Inter', system-ui, sans-serif" };

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (c1, c2, k) => {
  const a = hex(c1), b = hex(c2);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;
};
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const rand = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function wrap(ctx, text, maxWidth) {
  const words = String(text).split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

const vignettes = new WeakMap();
function vignette(ctx, W, H) {
  let v = vignettes.get(ctx);
  if (!v || v.width !== W) {
    v = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
    const c = v.getContext("2d", { willReadFrequently: true });
    const g = c.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.95);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.6)");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    vignettes.set(ctx, v);
  }
  return v;
}

function background(ctx, W, H, mood, seed, t, alpha) {
  const p = PALETTES[mood] ?? PALETTES.calma;
  ctx.globalAlpha = alpha;
  const ang = t * 0.05 + seed;
  const dx = Math.cos(ang) * W * 0.6, dy = Math.sin(ang) * H * 0.6;
  const g = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
  g.addColorStop(0, p.a);
  g.addColorStop(1, p.b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Orbes de luz que flotan despacio.
  const r = rand(seed * 9973 + 17);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 6; i++) {
    const bx = r() * W, by = r() * H, rad = (0.18 + r() * 0.3) * H, sp = 0.02 + r() * 0.05, ph = r() * 6.28;
    const x = bx + Math.sin(t * sp * 6.28 + ph) * W * 0.08, y = by + Math.cos(t * sp * 5 + ph) * H * 0.08;
    const og = ctx.createRadialGradient(x, y, 0, x, y, rad);
    og.addColorStop(0, mix(p.b, p.accent, 0.4).replace("rgb", "rgba").replace(")", `,${0.32 * alpha})`));
    og.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = og;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
}

// ── Imágenes de escena ───────────────────────────────────────────────
// Imágenes ya ajustadas al cuadro. Se guardan pocas (las de las escenas cercanas) y en memoria
// normal: guardar decenas en la tarjeta de video hacía que el navegador perdiera lienzos.
const composites = new Map(); // "WxH" + imagen → lienzo
const MAX_COMPOSITES = 6;
const imgIds = new WeakMap();
let nextImgId = 1;
const mkCanvas = (w, h) => (typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h }));
/** Imagen ajustada al cuadro (se hace una vez por tamaño). Si la forma no coincide,
 *  se muestra completa sobre una copia desenfocada de sí misma, en vez de recortarla. */
function composite(img, W, H) {
  if (!imgIds.has(img)) imgIds.set(img, nextImgId++);
  const key = `${imgIds.get(img)}:${W}x${H}`;
  const hit = composites.get(key);
  if (hit) {
    composites.delete(key); // la más reciente va al final
    composites.set(key, hit);
    return hit;
  }
  const c = mkCanvas(W, H), g = c.getContext("2d", { willReadFrequently: true });
  const iw = img.width, ih = img.height;
  const cover = Math.max(W / iw, H / ih), contain = Math.min(W / iw, H / ih);
  const ratio = iw / ih / (W / H);
  if (ratio > 0.78 && ratio < 1.28) {
    g.drawImage(img, (W - iw * cover) / 2, (H - ih * cover) / 2, iw * cover, ih * cover);
  } else {
    const sw = Math.max(1, Math.round(W / 16)), sh = Math.max(1, Math.round(H / 16));
    const small = mkCanvas(sw, sh), sg = small.getContext("2d", { willReadFrequently: true });
    sg.drawImage(img, (sw - iw * cover / 16) / 2, (sh - ih * cover / 16) / 2, iw * cover / 16, ih * cover / 16);
    g.imageSmoothingQuality = "high";
    g.filter = "blur(6px)";
    g.drawImage(small, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
    g.filter = "none";
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(0, 0, W, H);
    g.drawImage(img, (W - iw * contain) / 2, (H - ih * contain) / 2, iw * contain, ih * contain);
  }
  composites.set(key, c);
  while (composites.size > MAX_COMPOSITES) composites.delete(composites.keys().next().value);
  return c;
}

/** Imagen con acercamiento lento (efecto Ken Burns) y capa oscura para leer el texto. */
function sceneImage(ctx, W, H, scene, t, alpha) {
  if (!scene?.img || alpha <= 0) return;
  const comp = composite(scene.img, W, H);
  const k = Math.min(1, Math.max(0, (t - scene.start) / Math.max(1, scene.end - scene.start + 0.8)));
  const dir = scene.index % 2 ? 1 : -1;
  // Movimiento de cámara elegido por el director (por defecto, zoom lento tipo Ken Burns).
  let zoom = 1.03 + 0.09 * k, dx = (k - 0.5) * W * 0.035 * dir, dy = (k - 0.5) * H * 0.02;
  if (scene.camera === "camara fija") { zoom = 1.04; dx = 0; dy = 0; }
  else if (scene.camera === "paneo") { zoom = 1.14; dx = (k - 0.5) * W * 0.1 * dir; dy = 0; }
  else if (scene.camera === "travelling") { zoom = 1.06 + 0.1 * k; dx = (k - 0.5) * W * 0.07 * dir; dy = (0.5 - k) * H * 0.03; }
  else if (scene.camera === "movimiento suave") { zoom = 1.04 + 0.04 * k; dx = (k - 0.5) * W * 0.02 * dir; dy = 0; }
  // Transición "zoom": la imagen entra con un acercamiento rápido.
  if (scene.transition === "zoom") zoom += 0.18 * (1 - ease(Math.min(1, (t - scene.start) / 0.6)));
  ctx.globalAlpha = alpha;
  ctx.drawImage(comp, (W - W * zoom) / 2 + dx, (H - H * zoom) / 2 + dy, W * zoom, H * zoom);
  ctx.fillStyle = "rgba(0,0,0,0.42)";
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
}

/** Dibuja el instante t (segundos) de la línea de tiempo. */
export function drawFrame(ctx, W, H, tl, t) {
  // Escala respecto a 720p (horizontal) o 720 de ancho (vertical 9:16).
  const portrait = H > W;
  const s = Math.min(W, H) / 720;
  ctx.clearRect(0, 0, W, H);
  const i = Math.max(0, sceneAt(tl, Math.min(t, tl.outroStart - 0.001)));
  const scene = tl.scenes[i];
  const inOutro = t >= tl.outroStart;
  const mood = scene?.mood ?? "calma";

  background(ctx, W, H, mood, i + 1, t, 1);
  // Transición desde la escena anterior: fundido 0.8 s, disolvencia 1.4 s, corte o zoom.
  const prev = tl.scenes[i - 1];
  const fd = { corte: 0.06, disolvencia: 1.4, zoom: 0.45 }[scene?.transition] ?? 0.8;
  if (prev && t - scene.start < fd) background(ctx, W, H, prev.mood, i, t, 1 - ease((t - scene.start) / fd));
  // Imagen de la escena, con fundido desde la imagen anterior.
  const fade = prev && t - scene.start < fd ? ease((t - scene.start) / fd) : 1;
  if (prev?.img && fade < 1) sceneImage(ctx, W, H, prev, t, 1 - (scene?.img ? 0 : fade));
  sceneImage(ctx, W, H, scene, t, prev?.img ? fade : scene?.img ? fade : 0);
  ctx.drawImage(vignette(ctx, W, H), 0, 0);

  const p = PALETTES[mood] ?? PALETTES.calma;
  if (!inOutro && scene) {
    // Palabra clave: aparece con fundido y un leve ascenso.
    const k = ease((t - scene.start - 0.15 - (scene.titleText ? Math.min(4, Math.max(1.5, (scene.end - scene.start) * 0.6)) : 0)) / 0.7);
    const out = ease((scene.end - t) / 0.4);
    const titleCard = t < (tl.titleSec ?? TITLE_SEC);
    // Título de la escena ([TÍTULO] del guion): aparece al inicio, elegante, y no se narra.
    const tDur = Math.min(4, Math.max(1.5, (scene.end - scene.start) * 0.6));
    const sceneTitle = scene.titleText && !titleCard && t - scene.start < tDur;
    if (sceneTitle) drawTitle(ctx, W, H, s, scene.titleText, t - scene.start, p, tDur, portrait);
    if (scene.onScreenText && !titleCard && !sceneTitle) {
      ctx.globalAlpha = k * out;
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 ${Math.round((portrait ? 78 : 64) * s)}px ${FONTS.title}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 24 * s;
      const lines = wrap(ctx, scene.onScreenText, W * (portrait ? 0.86 : 0.78));
      const lh = (portrait ? 92 : 76) * s;
      const y0 = H * (portrait ? 0.38 : 0.42) - ((lines.length - 1) * lh) / 2 + (1 - k) * 18 * s;
      lines.forEach((l, j) => ctx.fillText(l, W / 2, y0 + j * lh));
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.accent;
      ctx.fillRect(W / 2 - 36 * s * k, y0 + (lines.length - 1) * lh + 52 * s, 72 * s * k, 3 * s);
      ctx.globalAlpha = 1;
    }
    if (titleCard) drawTitle(ctx, W, H, s, tl.title, t, p, tl.titleSec ?? TITLE_SEC, portrait);
  }

  // Subtítulo en recuadro.
  const si = subtitleAt(tl, t);
  if (si >= 0 && !inOutro) {
    const sub = tl.subtitles[si];
    const fs = portrait ? 40 : 30;
    ctx.font = `600 ${Math.round(fs * s)}px ${FONTS.body}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = wrap(ctx, sub.text, W * (portrait ? 0.82 : 0.7));
    const lh = (fs + 10) * s, padX = 22 * s, padY = 12 * s;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
    const h = lines.length * lh + padY * 2;
    // En vertical, más arriba: abajo van los botones y textos de TikTok/Reels/Shorts.
    const x = (W - w) / 2, y = H * (portrait ? 0.66 : 0.86) - h / 2;
    ctx.fillStyle = "rgba(0,0,0,0.62)";
    roundRect(ctx, x, y, w, h, 10 * s);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    lines.forEach((l, j) => ctx.fillText(l, W / 2, y + padY + lh / 2 + j * lh));
  }

  // Crédito de la imagen (lo piden las licencias CC BY / BY-SA).
  if (!inOutro && scene?.img && scene.credit && tl.showCredits !== false) {
    ctx.font = `500 ${Math.round(12 * s)}px ${FONTS.body}`;
    ctx.textAlign = "right";
    ctx.textBaseline = portrait ? "top" : "bottom";
    ctx.fillStyle = "rgba(255,255,255,0.62)";
    ctx.fillText(`Imagen: ${scene.credit}`, W - 14 * s, portrait ? 16 * s : H - 10 * s);
  }

  if (inOutro) drawOutro(ctx, W, H, s, tl.channel, t - tl.outroStart, p, tl.outroSec ?? OUTRO_SEC, tl.aiVoice !== false);

  // Aviso obligatorio solo si hay voz generada con IA.
  if (tl.aiVoice === false) return;
  ctx.font = `600 ${Math.round(15 * s)}px ${FONTS.body}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fillText("Voz IA", 18 * s, 16 * s);
}

function drawTitle(ctx, W, H, s, title, t, p, dur = TITLE_SEC, portrait = false) {
  const a = ease(t / 0.6) * ease((dur - t) / 0.5);
  ctx.globalAlpha = a;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(58 * s)}px ${FONTS.title}`;
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 30 * s;
  const lines = wrap(ctx, title, W * (portrait ? 0.86 : 0.8));
  const lh = 70 * s;
  const y0 = H * (portrait ? 0.38 : 0.42) - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, j) => ctx.fillText(l, W / 2, y0 + j * lh));
  ctx.shadowBlur = 0;
  ctx.fillStyle = p.accent;
  ctx.fillRect(W / 2 - 50 * s, y0 + (lines.length - 1) * lh + 56 * s, 100 * s, 3 * s);
  ctx.globalAlpha = 1;
}

function drawOutro(ctx, W, H, s, channel, dt, p, dur = OUTRO_SEC, aiVoice = true) {
  const a = ease(dt / 0.6) * ease((dur - dt) / 0.6);
  ctx.globalAlpha = a;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(72 * s)}px ${FONTS.title}`;
  ctx.fillText(channel || "Filosofía", W / 2, H * 0.45);
  if (aiVoice) {
    ctx.fillStyle = p.accent;
    ctx.font = `500 ${Math.round(20 * s)}px ${FONTS.body}`;
    ctx.fillText("Narración con voz generada por inteligencia artificial", W / 2, H * 0.58);
  }
  ctx.globalAlpha = 1;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
