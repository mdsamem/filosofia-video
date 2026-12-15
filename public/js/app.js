// Controlador de la app: proyectos, guion, voz, vista previa y exportación.
import { directScript, getConfig, getPassword, imageQueries, setJobSignal, Stopped, makeOutline, makeSection, makeShort, readPdf, setPassword } from "./api.js";
import { creditLine, downloadImage, searchImages, shortCredit } from "./images.js";
import { assemble, createPlayer, decode, encodeWav, mix, silentWav } from "./audio.js";
import { AUTO_MUSIC, LEGACY_MUSIC, MUSIC_PRESETS, renderMusic } from "./music.js";
import { cleanPasted, enableCleanPaste, insertAtCursor, savedSummary } from "./paste.js";
import { extractText, MAX_PDF_BYTES, MAX_SCANNED_BYTES, toBase64 } from "./pdf.js";
import { loudness, say, spanishBrowserVoices, startCapture, supported as browserVoiceSupported, systemAudioPossible, trimSilence } from "./browservoice.js";
import { exportMp4, supportsExport } from "./export.js";
import { drawFrame } from "./render.js";
import { deleteAsset, deleteProject, getAsset, getProject, listProjects, saveProject, setAsset } from "./store.js";
import { buildTimeline, fmtTime } from "./timeline.js";
import { EMOTIONS, RAW_OPTS, recordRaw, styleRaw, encodeMp3, encodeStereoWav, OUT_RATE, presetById, renderNarration, VOICE_PRESETS, voiceSettings } from "./voicestudio.js";

const $ = (id) => document.getElementById(id);
// Ritmo de lectura de las voces del navegador (para estimar la duración) y de lectura en pantalla (solo texto).
const WPM = 160;
const READ_WPM = 130;
const MAX_ARGUMENT = 20000;

let config = null;
let project = null;
let player = null;
let timeline = null;
let mixed = null;
let raf = 0;
let exportAbort = null;
let busy = false;
const DEFAULT_STUDIO = { style: "filosofica", emotion: "reflexiva", speed: 1, pauses: 1, auto: true, emphasis: true, breaths: true, variable: true, mineStyle: "" };

const uid = () => (crypto.randomUUID?.() ?? String(Date.now() + Math.random()));
const words = (t) => String(t ?? "").trim().split(/\s+/).filter(Boolean).length;
// ── Saludo y despedida (escenas fijas al inicio y al final del guion) ──
const SPECIAL = {
  greeting: { label: "👋 Saludo de bienvenida", key: "Bienvenidos", mood: "calma", text: "Hola, bienvenidos. Hoy te invito a detenerte un momento y pensar conmigo." },
  farewell: { label: "🙏 Despedida", key: "Gracias", mood: "esperanza", text: "Gracias por acompañarme en esta reflexión. Si te dejó pensando, cuéntame en los comentarios y nos vemos en el próximo video." },
};
/** Texto predeterminado (el que guardaste con ⭐, o el de fábrica). */
const savedSpecial = (kind) => localStorage.getItem(`fv-${kind}`) ?? SPECIAL[kind].text;
const specialScene = (kind, text) => ({ id: uid(), special: kind, narration: text, onScreenText: SPECIAL[kind].key, mood: SPECIAL[kind].mood, audio: null, duration: 0 });
/** Escenas del video: saludo (si tiene texto) + guion + despedida (si tiene texto). */
const allScenes = () => {
  const body = (project?.sections ?? []).flatMap((s) => s.scenes);
  if (!body.length) return [];
  const g = project.greeting, f = project.farewell;
  return [...(g?.narration?.trim() ? [g] : []), ...body, ...(f?.narration?.trim() ? [f] : [])];
};
const scriptScenes = () => (project?.sections ?? []).flatMap((s) => s.scenes);
/** Origen del audio de una escena. Proyectos viejos sin "kind" tenían voz IA. */
const kindOf = (sc) => (sc.audio ? sc.audioKind ?? "ai" : null);
const KIND_LABEL = { ai: "voz IA", local: "voz sintética", browser: "voz del navegador", mic: "tu voz", file: "audio", silent: "solo texto" };
const SYNTH = new Set(["ai", "local", "browser"]);
/** Escena sin voz: dura lo que tarda en leerse el subtítulo. */
const readingSeconds = (t) => Math.max(2.5, (words(t) / READ_WPM) * 60 + 0.8);
let recorder = null;

function newProject() {
  return { id: uid(), createdAt: Date.now(), updatedAt: Date.now(), argument: "", minutes: 10, channel: "", voice: "", title: "", outline: null, sections: [], music: null, musicName: "", musicMode: "piano", musicVolume: 0.12, studio: { ...DEFAULT_STUDIO }, useIntro: true, useOutro: true, format: "horizontal", shortSeconds: 60, greeting: specialScene("greeting", savedSpecial("greeting")), farewell: specialScene("farewell", savedSpecial("farewell")) };
}

// ── Acceso ─────────────────────────────────────────────────────────
async function boot() {
  if (!getPassword()) return showLogin();
  try {
    config = await getConfig();
  } catch (e) {
    return showLogin(e.status === 401 ? "Contraseña incorrecta." : e.message);
  }
  $("view-login").hidden = true;
  $("view-app").hidden = false;
  $("btn-logout").hidden = false;
  const warn = [];
  if (!config.script) warn.push("Falta ANTHROPIC_API_KEY en Netlify: no se puede generar el guion.");
  const support = await supportsExport();
  if (!support.ok) warn.push(support.reason);
  $("config-warning").hidden = !warn.length;
  $("config-warning").innerHTML = warn.map((w) => `<div>• ${esc(w)}</div>`).join("");
  applyMethod();
  fillBrowserVoices();
  await refreshList();
  const list = await listProjects();
  await openProject(list[0]?.id ?? null);
}

function showLogin(error) {
  $("view-app").hidden = true;

  $("view-login").hidden = false;
  $("btn-logout").hidden = true;
  $("login-error").hidden = !error;
  $("login-error").textContent = error ?? "";
}
$("form-login").addEventListener("submit", (e) => {
  e.preventDefault();
  setPassword($("login-password").value);
  boot();
});
$("btn-logout").addEventListener("click", () => {
  setPassword("");
  location.reload();
});

// ── Proyectos ──────────────────────────────────────────────────────
// En el celular la lista de videos empieza cerrada para no tapar el trabajo.
if (matchMedia("(max-width: 860px)").matches) $("videos-box").open = false;
$("videos-box").querySelector("summary").addEventListener("click", (e) => { if (!matchMedia("(max-width: 860px)").matches) e.preventDefault(); });

async function refreshList() {
  const list = await listProjects();
  $("videos-count").textContent = list.length ? `(${list.length})` : "";
  $("project-list").innerHTML = list.length
    ? list
        .map((p) => {
          const scenes = (p.sections ?? []).flatMap((x) => x.scenes ?? []);
          const voiced = scenes.filter((x) => x.audio).length;
          const secs = scenes.reduce((a, x) => a + (x.duration || 0), 0);
          const state = !scenes.length ? "Sin guion" : voiced < scenes.length ? `Guion · ${voiced}/${scenes.length} con audio` : `Listo · ${fmtTime(secs)}`;
          const date = new Date(p.updatedAt || Date.now()).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
          const title = p.title || p.argument?.slice(0, 60) || "Video nuevo";
          return `<li class="${p.id === project?.id ? "active" : ""}"><button class="open" data-id="${p.id}" title="${esc(title)}"><span class="p-title">${p.format === "vertical" ? `<span class="badge">SHORT</span>` : ""}${esc(title)}</span><span class="p-meta">${esc(date)} · ${esc(state)}</span></button><button class="btn tiny del" data-id="${p.id}" title="Eliminar">✕</button></li>`;
        })
        .join("")
    : `<li class="muted small">Aún no hay videos.</li>`;
}
$("project-list").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || busy) return;
  if (b.classList.contains("del")) {
    if (!confirmInline(b)) return;
    await deleteProject(b.dataset.id);
    if (project?.id === b.dataset.id) project = null;
    await refreshList();
    if (!project) await openProject(null);
  } else {
    await openProject(b.dataset.id);
    if (matchMedia("(max-width: 860px)").matches) $("videos-box").open = false;
  }
});
// Confirmación en dos clics (sin diálogos del navegador).
function confirmInline(b) {
  if (b.dataset.armed) {
    delete b.dataset.armed;
    b.textContent = b.dataset.label ?? b.textContent;
    return true;
  }
  b.dataset.armed = "1";
  b.dataset.label = b.textContent;
  b.textContent = "¿Seguro?";
  setTimeout(() => {
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = b.dataset.label; }
  }, 3000);
  return false;
}
$("btn-new").addEventListener("click", async () => {
  if (busy) return;
  await openProject(null);
});

async function openProject(id) {
  stopPreview();
  project = id ? await getProject(id) : newProject();
  if (!id) await saveProject(project);
  $("in-argument").value = project.argument;
  updateArgCount();
  $("in-minutes").value = String(project.minutes);
  $("in-script-mode").value = project.scriptMode === "direct" ? "direct" : "write";
  $("in-channel").value = project.channel;
  $("in-deep").value = String(project.deep ?? 0.9);
  updateDeepLabel();
  applyFormat();
  renderMusicOptions();
  renderClips();
  $("in-title").value = project.title;
  $("download").innerHTML = "";
  migrateNaturalVoices();
  renderScript();
  applyStudio();
  applyMethod();
  await refreshList();
  scheduleRestyle();
}
/** Videos anteriores: la voz natural ya grabada sirve de base para los estilos (sin volver a grabar). */
function migrateNaturalVoices() {
  for (const sc of allScenes()) {
    if (sc.raw || kindOf(sc) !== "browser" || !sc.audio || !sc.voiceKey || /:rawe?$/.test(sc.voiceKey) || sc.voiceKey.includes(":sam-")) continue;
    sc.raw = sc.audio;
    sc.voiceKey = `${sc.voiceKey.slice(0, sc.voiceKey.lastIndexOf(":"))}:raw`;
    sc.styleKey = "natural";
  }
}

const persist = debounce(() => project && saveProject(project).then(refreshList), 500);
for (const [id, key, num] of [["in-argument", "argument"], ["in-minutes", "minutes", true], ["in-channel", "channel"], ["in-title", "title"], ["in-script-mode", "scriptMode"]]) {
  $(id).addEventListener("input", () => {
    if (!project) return;
    project[key] = num ? Number($(id).value) : $(id).value;
    if (key === "voice") markAllStale();
    if (key === "title" || key === "channel") invalidatePreview();
    if (key === "argument" || key === "minutes") updateStepper();
    persist();
  });
}
$("in-music").addEventListener("change", () => {
  const f = $("in-music").files?.[0];
  if (!f || !project) return;
  if (f.size > 20 * 1024 * 1024) return alertStatus("export-status", "La música supera 20 MB.");
  project.music = f;
  project.musicName = f.name;
  project.musicMode = "file";
  $("in-music").value = "";
  renderMusicOptions();
  invalidatePreview();
  persist();
});

// ── Música de fondo ────────────────────────────────────────────────
const musicMode = () => {
  const m = project?.musicMode ?? (project?.music ? "file" : "none");
  return LEGACY_MUSIC[m] ?? m;
};
function renderMusicOptions() {
  if (!project) return;
  const mode = musicMode();
  const opts = [{ id: "none", name: "Sin música", desc: "Solo la voz." }, AUTO_MUSIC, ...MUSIC_PRESETS];
  if (project.music) opts.push({ id: "file", name: "Mi música", desc: project.musicName || "Archivo propio" });
  $("music-options").innerHTML = opts
    .map((o) => `<div class="music-opt ${o.id === mode ? "active" : ""}" data-id="${o.id}" role="button" tabindex="0"><div><b>${esc(o.name)}</b><span class="muted small">${esc(o.desc)}</span></div>${o.id === "none" ? "" : `<button class="btn tiny music-listen" type="button" data-id="${o.id}" title="Escuchar">▶</button>`}</div>`)
    .join("");
  $("music-name").textContent = project.music ? `Archivo: ${project.musicName}` : "";
  $("in-music-vol").value = String(project.musicVolume ?? 0.12);
  updateVolLabel();
}
function updateVolLabel() {
  const v = Number($("in-music-vol").value);
  $("music-vol-label").textContent = v < 0.08 ? "muy bajo" : v < 0.15 ? "bajo" : v < 0.22 ? "medio" : "alto";
}
const musicCache = new Map();
/** Pista de música para una duración (las generadas se guardan en memoria). */
async function musicBuffer(mode, seconds, tl = null) {
  if (mode === "none") return null;
  if (mode === "file") return project.music ? decode(project.music).catch(() => null) : null;
  if (mode === "auto") {
    if (tl) return autoMusic(tl);
    // muestra para escuchar: el estilo que más se usa en las escenas
    mode = topMusic() ?? "piano";
  }
  // Las muestras (menos de un minuto) se generan aparte; el video usa el bucle completo.
  const key = seconds < 60 ? `${mode}:sample` : mode;
  if (!musicCache.has(key)) musicCache.set(key, renderMusic(mode, seconds < 60 ? seconds : Infinity));
  return musicCache.get(key);
}
/** El estilo de música que más eligió el director en las escenas. */
function topMusic() {
  const count = {};
  for (const x of allScenes()) if (x.music) count[x.music] = (count[x.music] ?? 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
/** Partes del video con su estilo de música (al menos 25 s cada una, máximo 4 estilos). */
function musicPlan(tl) {
  let last = null;
  const raw = tl.scenes.map((x) => {
    last = x.music && MUSIC_NAMES[x.music] ? x.music : last;
    return { id: last, a: x.start, b: x.end, w: x.musicIntensity ?? 40 };
  });
  const first = raw.find((x) => x.id)?.id ?? topMusic() ?? "piano";
  for (const x of raw) x.id ??= first;
  // Máximo 4 estilos: los poco usados toman el más usado.
  const dur = {};
  for (const x of raw) dur[x.id] = (dur[x.id] ?? 0) + (x.b - x.a);
  const keep = Object.entries(dur).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([id]) => id);
  for (const x of raw) if (!keep.includes(x.id)) x.id = keep[0];
  const segs = [];
  for (const x of raw) {
    const cur = segs.at(-1);
    if (cur && cur.id === x.id) { cur.b = x.b; cur.w.push(x.w); }
    else segs.push({ id: x.id, a: x.a, b: x.b, w: [x.w] });
  }
  // Partes cortas (< 25 s) se unen a la anterior: la música no debe cambiar a cada rato.
  for (let k = segs.length - 1; k > 0; k--) if (segs[k].b - segs[k].a < 25) { segs[k - 1].b = segs[k].b; segs[k - 1].w.push(...segs[k].w); segs.splice(k, 1); }
  if (segs.length > 1 && segs[0].b - segs[0].a < 25) { segs[1].a = segs[0].a; segs[1].w.push(...segs[0].w); segs.shift(); }
  // Fusiona vecinos iguales que quedaron juntos.
  for (let k = segs.length - 1; k > 0; k--) if (segs[k].id === segs[k - 1].id) { segs[k - 1].b = segs[k].b; segs[k - 1].w.push(...segs[k].w); segs.splice(k, 1); }
  if (segs.length) { segs[0].a = 0; segs.at(-1).b = tl.total; }
  return segs.map((x) => ({ id: x.id, a: x.a, b: x.b, gain: 0.6 + (x.w.reduce((p, q) => p + q, 0) / x.w.length / 100) * 0.8 }));
}
/** 🎬 Música automática: une los estilos de cada parte con transiciones de 4 s. */
async function autoMusic(tl) {
  const segs = musicPlan(tl);
  const SRm = 48000, X = 2; // medio cruce (s)
  const len = Math.ceil(tl.total * SRm);
  const out = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: SRm });
  for (let k = 0; k < segs.length; k++) {
    const sg = segs[k];
    const loop = await musicBuffer(sg.id, Infinity);
    const from = Math.max(0, Math.round((sg.a - (k ? X : 0)) * SRm)), to = Math.min(len, Math.round((sg.b + (k < segs.length - 1 ? X : 0)) * SRm));
    const fadeIn = k ? 2 * X * SRm : 0, fadeOut = k < segs.length - 1 ? 2 * X * SRm : 0;
    for (let c = 0; c < 2; c++) {
      const src = loop.getChannelData(Math.min(c, loop.numberOfChannels - 1)), dst = out.getChannelData(c), L = src.length;
      for (let i = from; i < to; i++) {
        let g = sg.gain;
        if (fadeIn && i - from < fadeIn) g *= (i - from) / fadeIn;
        if (fadeOut && to - i < fadeOut) g *= (to - i) / fadeOut;
        dst[i] += src[(i - from) % L] * g;
      }
    }
  }
  return out;
}
let musicSample = null;
function stopMusicSample() {
  try { musicSample?.stop(); } catch {}
  musicSample = null;
  document.querySelectorAll(".music-listen").forEach((b) => (b.textContent = "▶"));
}
$("music-options").addEventListener("click", async (e) => {
  const listen = e.target.closest(".music-listen");
  if (listen) {
    e.stopPropagation();
    const playing = listen.textContent === "■";
    stopAllSounds();
    if (playing) return;
    listen.textContent = "…";
    const buf = await musicBuffer(listen.dataset.id, 25);
    if (!buf) return (listen.textContent = "▶");
    const ac = new AudioContext();
    const src = ac.createBufferSource();
    src.buffer = buf;
    const g = ac.createGain();
    g.gain.value = 1.6;
    src.connect(g).connect(ac.destination);
    src.onended = () => { if (musicSample === src) stopMusicSample(); ac.close(); };
    src.start();
    musicSample = src;
    listen.textContent = "■";
    $("btn-stop-sound").hidden = false;
    return;
  }
  const opt = e.target.closest(".music-opt");
  if (!opt || !project) return;
  project.musicMode = opt.dataset.id;
  renderMusicOptions();
  invalidatePreview();
  persist();
  if (!$("preview-ready").hidden) preparePreview();
});
$("in-music-vol").addEventListener("input", () => {
  updateVolLabel();
  if (!project) return;
  project.musicVolume = Number($("in-music-vol").value);
  invalidatePreview();
  persist();
});
$("in-music-vol").addEventListener("change", () => { if (!$("preview-ready").hidden) preparePreview(); });

// ── Intro y despedida (videos propios) ─────────────────────────────
const CLIP_KEYS = { intro: "intro", outro: "outro" };
const MAX_CLIP_BYTES = 200 * 1024 * 1024;
const clipUrls = {};
async function renderClips() {
  for (const kind of Object.keys(CLIP_KEYS)) {
    const box = $(`clip-${kind}`);
    const clip = await getAsset(kind).catch(() => null);
    const video = box.querySelector(".clip-video");
    if (clipUrls[kind]) URL.revokeObjectURL(clipUrls[kind]);
    clipUrls[kind] = clip ? URL.createObjectURL(clip.blob) : null;
    video.hidden = !clip;
    if (clip) video.src = clipUrls[kind];
    else video.removeAttribute("src");
    box.querySelector(".clip-info").textContent = clip ? `${clip.name} · ${fmtTime(clip.duration)}` : kind === "intro" ? "Sin intro" : "Sin despedida";
    box.querySelector(".clip-del").hidden = !clip;
    const use = box.querySelector(".clip-use");
    use.checked = (kind === "intro" ? project?.useIntro : project?.useOutro) !== false;
    use.disabled = !clip;
  }
}
/** Carga un video propio y averigua su duración. */
function loadVideo(blob) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error("El navegador no pudo abrir ese video. Usa MP4 (H.264) o WebM."));
    v.src = URL.createObjectURL(blob);
  });
}
for (const kind of Object.keys(CLIP_KEYS)) {
  const box = $(`clip-${kind}`);
  box.querySelector(".clip-file").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_CLIP_BYTES) return alertStatus("export-status", "El video supera 200 MB. Usa uno más corto o comprimido.");
    try {
      const v = await loadVideo(f);
      if (!(v.duration > 0) || !isFinite(v.duration)) throw new Error("No se pudo leer la duración del video.");
      if (v.duration > 120) throw new Error("La intro o despedida debe durar máximo 2 minutos.");
      await setAsset(kind, { blob: f, name: f.name, duration: v.duration });
      URL.revokeObjectURL(v.src);
      await renderClips();
      setStatus("export-status", `${kind === "intro" ? "Intro" : "Despedida"} guardada: se usará en todos tus videos.`);
    } catch (err) {
      alertStatus("export-status", err.message);
    }
  });
  box.querySelector(".clip-del").addEventListener("click", async (e) => {
    if (!confirmInline(e.currentTarget)) return;
    await deleteAsset(kind);
    await renderClips();
  });
  box.querySelector(".clip-use").addEventListener("change", (e) => {
    if (!project) return;
    project[kind === "intro" ? "useIntro" : "useOutro"] = e.target.checked;
    persist();
  });
}
/** Intro/despedida listas para exportar: video + audio + duración. */
async function clipFor(kind) {
  if ((kind === "intro" ? project.useIntro : project.useOutro) === false) return null;
  const clip = await getAsset(kind).catch(() => null);
  if (!clip) return null;
  const video = await loadVideo(clip.blob);
  const audio = await decode(clip.blob).catch(() => null); // sin pista de audio → silencio
  return { video, audio, duration: video.duration };
}

// ── Formato: video largo o short vertical ──────────────────────────
const isShort = () => project?.format === "vertical";
function applyFormat() {
  const short = isShort();
  document.querySelectorAll(".fmt").forEach((b) => {
    b.classList.toggle("active", b.dataset.format === (short ? "vertical" : "horizontal"));
    b.setAttribute("aria-pressed", String(b.classList.contains("active")));
  });
  $("field-short-len").hidden = !short;
  $("field-minutes").hidden = short;
  $("in-short-len").value = String(project?.shortSeconds ?? 60);
  $("btn-script").textContent = short ? "Generar short con Claude" : "Generar guion con Claude";
  const c = $("preview");
  [c.width, c.height] = short ? [720, 1280] : [1280, 720];
  c.closest(".player").classList.toggle("portrait", short);
}
document.querySelectorAll(".fmt").forEach((b) =>
  b.addEventListener("click", () => {
    if (!project || busy) return;
    const fmt = b.dataset.format;
    if (project.format === fmt) return;
    project.format = fmt;
    // Las intros horizontales no van en un short (se pueden activar a mano).
    if (fmt === "vertical") { project.useIntro = false; project.useOutro = false; }
    // Un short no lleva saludo ni despedida largos (se pueden escribir a mano).
    for (const k of ["greeting", "farewell"]) {
      const sc = project[k];
      if (!sc) continue;
      if (fmt === "vertical" && sc.narration.trim() === savedSpecial(k).trim()) sc.narration = "";
      if (fmt === "horizontal" && !sc.narration.trim()) sc.narration = savedSpecial(k);
    }
    renderScript();
    applyFormat();
    renderClips();
    invalidatePreview();
    persist();
    if (timeline === null && !$("preview-ready").hidden) preparePreview();
  }),
);
$("in-short-len").addEventListener("change", () => {
  if (!project) return;
  project.shortSeconds = Number($("in-short-len").value);
  persist();
});
$("in-caption").addEventListener("input", () => {
  if (!project) return;
  project.caption = $("in-caption").value;
  persist();
});
$("btn-copy-caption").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("in-caption").value);
    $("btn-copy-caption").textContent = "✓ Copiado";
  } catch {
    $("in-caption").select();
    $("btn-copy-caption").textContent = "Selecciona y copia";
  }
  setTimeout(() => ($("btn-copy-caption").textContent = "📋 Copiar"), 2000);
});

/** Pide a Claude el short y lo pone como guion del proyecto actual. */
async function generateShort(source, fromVideo) {
  await withBusy(async () => {
    try {
      setStatus("script-status", fromVideo ? "Claude está resumiendo el video en un short…" : "Claude está escribiendo el short…");
      const r = await makeShort({ source, seconds: project.shortSeconds ?? 60, channel: project.channel, fromVideo });
      project.title = r.title;
      $("in-title").value = r.title;
      project.outline = null;
      project.sections = [{ heading: `Short de ${fmtTime(r.plan?.seconds ?? 60)}`, scenes: r.scenes.map((x) => ({ ...x, id: uid(), audio: null, duration: 0 })) }];
      project.caption = [r.caption, r.hashtags.join(" ")].filter(Boolean).join("\n\n");
      invalidatePreview();
      renderScript();
      setStatus("script-status", "Short listo. Revísalo, ponle voz en el paso 3 y prodúcelo en el paso 4.");
    } catch (e) {
      alertStatus("script-status", e.message);
    }
    await saveProject(project);
    await refreshList();
  });
}

/** Desde un video largo: crea un proyecto nuevo, vertical, con su resumen. */
$("btn-make-short").addEventListener("click", async () => {
  if (busy || !project) return;
  const parent = project;
  const script = scriptScenes().map((x) => x.narration).join("\n");
  if (script.length < 20) return alertStatus("script-status", "Primero genera el guion del video largo.");
  stopPreview();
  project = {
    ...newProject(),
    format: "vertical",
    shortSeconds: Number($("in-promo-len").value),
    parentId: parent.id,
    argument: `Resumen en short del video “${parent.title || "sin título"}”.\n\n${parent.argument}`.slice(0, MAX_ARGUMENT),
    channel: parent.channel,
    musicMode: parent.musicMode ?? "piano",
    music: parent.music ?? null,
    musicName: parent.musicName ?? "",
    musicVolume: parent.musicVolume ?? 0.12,
    localVoice: parent.localVoice,
    browserVoice: parent.browserVoice,
    deep: parent.deep,
    studio: { ...studioOf(parent) },
    useIntro: false,
    useOutro: false,
    greeting: specialScene("greeting", ""),
    farewell: specialScene("farewell", ""),
  };
  await saveProject(project);
  await openProject(project.id);
  window.scrollTo({ top: 0, behavior: "smooth" });
  await generateShort(`Título: ${parent.title}\n\n${script}`.slice(0, 40000), true);
});

// ── Imágenes por escena (Wikimedia Commons) ────────────────────────
const bitmaps = new WeakMap();
async function bitmapFor(blob) {
  if (!blob) return null;
  if (!bitmaps.has(blob)) bitmaps.set(blob, createImageBitmap(blob).catch(() => null));
  return bitmaps.get(blob);
}
const candidates = new Map(); // id de escena → { query, list, idx } (solo en memoria)
const thumbUrls = new WeakMap();
function thumbUrl(blob) {
  if (!thumbUrls.has(blob)) thumbUrls.set(blob, URL.createObjectURL(blob));
  return thumbUrls.get(blob);
}
function paintSceneImage(node, sc) {
  const img = node.querySelector(".img-thumb");
  img.hidden = !sc.image;
  if (sc.image) img.src = thumbUrl(sc.image);
  else img.removeAttribute("src");
  const c = node.querySelector(".img-credit");
  c.textContent = !sc.image ? "Sin imagen" : sc.imageMeta?.own ? "Tu imagen" : creditLine(sc.imageMeta);
  c.title = sc.imageMeta?.page ?? "";
  node.querySelector(".img-del").hidden = !sc.image;
  node.querySelector(".img-next").hidden = !(candidates.get(sc.id)?.list.length > 1);
  if (sc.imageQuery && !node.querySelector(".img-q").value) node.querySelector(".img-q").value = sc.imageQuery;
}
/** Pone en la escena la siguiente imagen de su búsqueda (sin repetir las ya usadas en el video). */
async function nextImage(sc, { query, fresh = false } = {}) {
  let entry = candidates.get(sc.id);
  if (fresh || !entry || entry.query !== query) {
    const list = await searchImages(query, { portrait: isShort() });
    if (!list.length) throw new Error(`No encontré imágenes libres para “${query}”. Prueba con otras palabras (mejor en inglés).`);
    entry = { query, list, idx: -1 };
    candidates.set(sc.id, entry);
  }
  const used = new Set(allScenes().filter((x) => x !== sc).map((x) => x.imageMeta?.page).filter(Boolean));
  for (let step = 1; step <= entry.list.length; step++) {
    const i = (entry.idx + step) % entry.list.length;
    const c = entry.list[i];
    if (used.has(c.page) && step < entry.list.length) continue;
    try {
      sc.image = await downloadImage(c);
      sc.imageMeta = c;
      sc.imageQuery = query;
      entry.idx = i;
      invalidatePreview();
      persist();
      return;
    } catch { /* prueba la siguiente */ }
  }
  throw new Error("No se pudo descargar ninguna imagen de esa búsqueda.");
}
function bindSceneImage(node, sc) {
  const q = node.querySelector(".img-q");
  paintSceneImage(node, sc);
  const run = async (fn) => {
    const btns = node.querySelectorAll(".img-tools button");
    btns.forEach((b) => (b.disabled = true));
    node.querySelector(".img-credit").textContent = "Buscando en Wikimedia Commons…";
    try {
      await fn();
    } catch (e) {
      alertStatus("images-status", e.message);
    }
    btns.forEach((b) => (b.disabled = false));
    paintSceneImage(node, sc);
  };
  const search = () => q.value.trim() && run(() => nextImage(sc, { query: q.value.trim(), fresh: true }));
  node.querySelector(".img-search").addEventListener("click", search);
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  node.querySelector(".img-next").addEventListener("click", () => run(() => nextImage(sc, { query: candidates.get(sc.id)?.query ?? q.value.trim() })));
  node.querySelector(".img-del").addEventListener("click", () => {
    sc.image = null;
    sc.imageMeta = null;
    invalidatePreview();
    persist();
    paintSceneImage(node, sc);
  });
  node.querySelector(".img-file").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return alertStatus("images-status", "La imagen supera 15 MB.");
    if (!(await createImageBitmap(f).catch(() => null))) return alertStatus("images-status", "No se pudo abrir esa imagen.");
    sc.image = f;
    sc.imageMeta = { own: true, title: f.name };
    invalidatePreview();
    persist();
    paintSceneImage(node, sc);
  });
}
$("in-credits").addEventListener("change", () => {
  if (!project) return;
  project.showCredits = $("in-credits").checked;
  invalidatePreview();
  persist();
});
$("btn-images").addEventListener("click", async () => {
  if (busy || !project) return;
  const sc = allScenes();
  const pending = sc.filter((x) => !x.image);
  if (!pending.length) return setStatus("images-status", "Todas las escenas ya tienen imagen. Usa ↻ Otra o ✕ en cada escena para cambiarlas.");
  await withBusy(async () => {
    try {
      // Las escenas dirigidas ya traen su búsqueda (metáfora visual); Claude elige solo las que faltan.
      const ask = pending.filter((x) => !x.imageQuery);
      let asked = [];
      if (ask.length) {
        setStatus("images-status", "Claude está eligiendo qué imagen va en cada escena…");
        asked = (await imageQueries(project.title, ask.map((x) => ({ narration: x.narration, onScreenText: x.onScreenText })))).queries;
      }
      const queries = pending.map((x) => x.imageQuery || asked[ask.indexOf(x)] || x.onScreenText || "philosophy");
      let done = 0, failed = 0;
      const queue = pending.map((x, i) => [x, queries[i]]);
      // De 3 en 3, en orden, para no saturar a Wikimedia y evitar repetir imágenes.
      const worker = async () => {
        while (queue.length && !stopped()) {
          const [x, query] = queue.shift();
          try {
            await nextImage(x, { query, fresh: true });
          } catch {
            failed++;
            x.imageQuery = query;
          }
          done++;
          setStatus("images-status", `Imágenes: ${done} de ${pending.length}…`);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      await saveProject(project);
      renderScript();
      const msg = `Listo: ${done - failed} escena(s) con imagen.${failed ? ` ${failed} sin resultado: escribe otra búsqueda en esa escena y pulsa 🔎.` : ""}`;
      if (stopped()) alertStatus("images-status", `Detenido. ${done - failed} escena(s) quedaron con imagen.`);
      else (failed ? alertStatus : setStatus)("images-status", msg);
      renderCredits();
    } catch (e) {
      alertStatus("images-status", e.message);
    }
  });
});
/** Lista de créditos para la descripción del video. */
function renderCredits() {
  const lines = [...new Set(allScenes().filter((x) => x.image && !x.imageMeta?.own && x.imageMeta).map((x) => `• ${creditLine(x.imageMeta)} — ${x.imageMeta.page}`))];
  $("credits-box").hidden = !lines.length;
  $("in-credits-text").value = lines.length ? `Créditos de imágenes (Wikimedia Commons):\n${lines.join("\n")}` : "";
}
$("btn-copy-credits").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("in-credits-text").value);
    $("btn-copy-credits").textContent = "✓ Copiado";
  } catch {
    $("in-credits-text").select();
  }
  setTimeout(() => ($("btn-copy-credits").textContent = "📋 Copiar"), 2000);
});

// ── Contador de caracteres del argumento ─────────────────────────────
function updateArgCount() {
  const n = $("in-argument").value.length;
  $("arg-count").textContent = `${n.toLocaleString("es-MX")} / ${MAX_ARGUMENT.toLocaleString("es-MX")} caracteres`;
  $("arg-count").classList.toggle("near", n > MAX_ARGUMENT * 0.9);
}
$("in-argument").addEventListener("input", updateArgCount);

// ── Pegar texto limpio (sin saltos ni espacios de sobra) ───────────
try { $("in-paste-mode").value = localStorage.getItem("fv-paste-mode") || "clean"; } catch {}
$("in-paste-mode").addEventListener("change", () => { try { localStorage.setItem("fv-paste-mode", $("in-paste-mode").value); } catch {} });
const pasteNote = (msg) => { $("paste-note").textContent = msg; clearTimeout(pasteNote.t); pasteNote.t = setTimeout(() => ($("paste-note").textContent = ""), 9000); };
enableCleanPaste(() => $("in-paste-mode").value, (el, r) => {
  if (el.id !== "in-argument") return;
  pasteNote(`✓ Pegado limpio${savedSummary(r.before, r.after) ? `: ${savedSummary(r.before, r.after)}` : ""}. Ctrl+Z lo deshace.${r.cut ? ` Se recortó al límite de ${MAX_ARGUMENT.toLocaleString("es-MX")} caracteres.` : ""}`);
});
$("btn-clean-text").addEventListener("click", () => {
  const el = $("in-argument");
  const mode = $("in-paste-mode").value === "raw" ? "clean" : $("in-paste-mode").value;
  const before = el.value, clean = cleanPasted(before, mode);
  if (clean === before) return pasteNote("El texto ya está limpio.");
  el.select();
  insertAtCursor(el, clean);
  pasteNote(`✓ Texto limpio: ${savedSummary(before, clean) || "listo"}. Ctrl+Z lo deshace.`);
});

// ── PDF → argumento ────────────────────────────────────────────────
$("in-pdf").addEventListener("change", async () => {
  const files = [...($("in-pdf").files ?? [])];
  $("in-pdf").value = "";
  if (!files.length || busy || !project) return;
  if (files.some((f) => !/\.pdf$/i.test(f.name) && f.type !== "application/pdf")) return alertStatus("pdf-status", "Solo se aceptan archivos PDF.");
  if (files.some((f) => f.size > MAX_PDF_BYTES)) return alertStatus("pdf-status", "Cada PDF puede pesar hasta 40 MB.");
  await withBusy(async () => {
    try {
      const texts = [], pdfs = [];
      for (const f of files) {
        checkStop();
        setStatus("pdf-status", `Leyendo “${f.name}”…`);
        const text = await extractText(f, (i, n) => setStatus("pdf-status", `Leyendo “${f.name}”… página ${i} de ${n}`));
        if (text) texts.push({ name: f.name, text });
        else if (f.size <= MAX_SCANNED_BYTES) pdfs.push({ name: f.name, data: await toBase64(f) });
        else throw new Error(`“${f.name}” parece escaneado (sin texto) y pesa más de 4 MB. Súbelo por partes.`);
      }
      setStatus("pdf-status", `Claude está leyendo ${files.length === 1 ? "el PDF" : `${files.length} PDF`}…`);
      const focus = $("in-argument").value.trim();
      const r = await readPdf({ texts, pdfs, focus });
      const combined = focus ? `${focus}\n\n— Del PDF (${r.files.join(", ")}) —\n${r.argument}` : r.argument;
      $("in-argument").value = combined.slice(0, MAX_ARGUMENT);
      updateArgCount();
      project.argument = $("in-argument").value;
      if (r.title && !project.title) project.title = r.title;
      await saveProject(project);
      await refreshList();
      const cut = combined.length > MAX_ARGUMENT ? ` Se recortó al límite de ${MAX_ARGUMENT.toLocaleString("es-MX")} caracteres.` : "";
      setStatus("pdf-status", `Listo: argumento escrito a partir de ${r.files.join(", ")}. Revísalo y luego genera el guion.${cut}${r.gaps ? ` Nota de Claude: ${r.gaps}` : ""}`);
    } catch (e) {
      alertStatus("pdf-status", e.message);
    }
  });
});

// ── Guion ──────────────────────────────────────────────────────────
$("btn-script").addEventListener("click", async () => {
  if (busy || !project) return;
  const argument = $("in-argument").value.trim();
  if (argument.length < 20) return alertStatus("script-status", "Escribe el argumento (al menos 20 caracteres).");
  if (allScenes().length && !confirmInline($("btn-script"))) return alertStatus("script-status", "Esto reemplaza el guion actual. Pulsa otra vez para confirmar.");
  if (isShort()) return generateShort(argument, false);
  if (project.scriptMode === "direct") return directMyScript(argument);
  await withBusy(async () => {
    try {
      setStatus("script-status", "Creando el esquema…");
      const { outline } = await makeOutline(argument, project.minutes, project.channel);
      project.outline = outline;
      project.title = outline.title;
      $("in-title").value = outline.title;
      project.sections = outline.sections.map((s) => ({ heading: s.heading, scenes: [] }));
      renderScript();
      for (let i = 0; i < outline.sections.length; i++) {
        checkStop();
        setStatus("script-status", `Escribiendo sección ${i + 1} de ${outline.sections.length}…`);
        project.sections[i].scenes = await retry(() => makeSection(argument, outline, i, project.minutes)).then((r) => r.scenes.map((s) => ({ ...s, id: uid(), audio: null, duration: 0 })));
        renderScript();
        await saveProject(project);
      }
      useDirectorMusic();
      setStatus("script-status", "Guion listo, con dirección por escena (voz, imagen, cámara y música). Revísalo y edítalo si quieres.");
    } catch (e) {
      alertStatus("script-status", e.message);
    }
    await saveProject(project);
    await refreshList();
  });
});

/** Si el director eligió música por escena y no has elegido otra, se usa la automática. */
function useDirectorMusic() {
  if (allScenes().some((x) => x.music) && (project.musicMode ?? "piano") === "piano") {
    project.musicMode = "auto";
    renderMusicOptions();
  }
}
/** Divide el texto en bloques por párrafos (igual que el servidor) para dirigirlo por partes. */
function splitBlocks(text, max = 2600) {
  const paras = String(text).replace(/\r/g, "").split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  let cur = "";
  for (const p of paras) {
    if (cur && cur.length + p.length + 2 > max) { out.push(cur); cur = ""; }
    if (p.length > max) {
      for (const x of p.match(/[^.!?…]+[.!?…]*\s*/g) ?? [p]) {
        if (cur && cur.length + x.length > max) { out.push(cur.trim()); cur = ""; }
        cur += x;
      }
    } else cur += (cur ? "\n\n" : "") + p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** 🎬 “Mi texto ya es el guion”: Claude lo divide en escenas y lo dirige sin cambiar las palabras. */
async function directMyScript(text) {
  await withBusy(async () => {
    try {
      const blocks = splitBlocks(text);
      project.outline = null;
      project.sections = blocks.map((_, i) => ({ heading: blocks.length > 1 ? `Parte ${i + 1}` : "Guion", scenes: [] }));
      renderScript();
      const notes = [];
      for (let i = 0; i < blocks.length; i++) {
        checkStop();
        setStatus("script-status", `🎬 Claude está dirigiendo tu guion… parte ${i + 1} de ${blocks.length} (voz, pausas, imágenes y música por escena)`);
        const r = await retry(() => directScript(blocks[i], i, blocks.length, project.title));
        if (i === 0 && r.title) { project.title = r.title; $("in-title").value = r.title; }
        if (r.scenes[0]?.titleText && blocks.length > 1) project.sections[i].heading = r.scenes[0].titleText.slice(0, 60);
        project.sections[i].scenes = r.scenes.map((x) => ({ ...x, id: uid(), audio: null, duration: 0 }));
        if (r.offline) notes.push(`parte ${i + 1}: Claude no respondió (${r.offline}); se armó con tu texto y sus etiquetas`);
        else if (!r.faithful) notes.push(`parte ${i + 1}: Claude cambió palabras (${r.coverage} % igual); se usó tu texto original`);
        renderScript();
        await saveProject(project);
      }
      useDirectorMusic();
      const n = allScenes().length;
      (notes.length ? alertStatus : setStatus)("script-status", `Guion dirigido: ${n} escenas con tu texto tal cual. Revisa la voz, la música y la cámara de cada escena.${notes.length ? ` Nota — ${notes.join("; ")}.` : ""}`);
    } catch (e) {
      alertStatus("script-status", e.message);
    }
    await saveProject(project);
    await refreshList();
  });
}

async function regenerateSection(i) {
  if (busy || !project?.outline) return;
  await withBusy(async () => {
    try {
      setStatus("script-status", `Reescribiendo sección ${i + 1}…`);
      const r = await makeSection(project.argument, project.outline, i, project.minutes);
      project.sections[i].scenes = r.scenes.map((s) => ({ ...s, id: uid(), audio: null, duration: 0 }));
      renderScript();
      await saveProject(project);
      setStatus("script-status", `Sección ${i + 1} reescrita.`);
    } catch (e) {
      alertStatus("script-status", e.message);
    }
  });
}

function renderScript() {
  const has = project && project.sections.length > 0;
  $("card-script").hidden = !has;
  $("short-promo").hidden = !has || isShort() || !allScenes().length;
  $("short-caption").hidden = !isShort() || !project?.caption;
  $("images-box").hidden = !allScenes().length;
  renderCredits();
  $("in-credits").checked = project?.showCredits !== false;
  if (isShort()) $("in-caption").value = project.caption ?? "";
  $("card-voice").hidden = !allScenes().length;
  const root = $("sections");
  root.innerHTML = "";
  if (!has) return updateMeta();
  let n = 0;
  root.append(specialBlock("greeting"));
  project.sections.forEach((sec, si) => {
    const el = document.createElement("div");
    el.className = "section";
    el.innerHTML = `<div class="section-head"><h3>${si + 1}. ${esc(sec.heading)}</h3>${project.outline ? `<button class="btn tiny" type="button">Reescribir sección</button>` : ""}</div>`;
    el.querySelector("button")?.addEventListener("click", () => regenerateSection(si));
    if (!sec.scenes.length) el.insertAdjacentHTML("beforeend", `<p class="muted small">Pendiente…</p>`);
    sec.scenes.forEach((sc, ci) => el.append(sceneEl(sc, ++n, si, ci)));
    root.append(el);
  });
  root.append(specialBlock("farewell"));
  updateMeta();
}

/** Bloque editable del saludo o la despedida, con voz e imagen como cualquier escena. */
function specialBlock(kind) {
  if (!project[kind]) project[kind] = specialScene(kind, isShort() ? "" : savedSpecial(kind));
  const sc = project[kind];
  const el = document.createElement("div");
  el.className = `section special ${kind}`;
  el.innerHTML = `<div class="section-head"><h3>${SPECIAL[kind].label}</h3><div class="row" style="margin:0"><button class="btn tiny sp-save" type="button" title="Usar este texto en todos tus videos nuevos">⭐ Guardar como predeterminado</button><button class="btn tiny sp-reset" type="button" title="Poner tu texto predeterminado">↺ Predeterminado</button></div></div><p class="muted small sp-hint">${kind === "greeting" ? "Va al inicio del video, antes del guion." : "Va al final del video, después del guion."} Déjalo vacío si no lo quieres en este video.</p>`;
  const node = sceneEl(sc, 0, -1, -1);
  node.querySelector(".scene-num").textContent = kind === "greeting" ? "Inicio" : "Final";
  node.querySelector(".scene-del").hidden = true;
  node.querySelector(".scene-text").placeholder = kind === "greeting" ? "Ej. Hola, bienvenidos a Filosofía Líquida…" : "Ej. Gracias por acompañarme… nos vemos en el próximo video.";
  el.append(node);
  const saveBtn = el.querySelector(".sp-save");
  saveBtn.addEventListener("click", () => {
    localStorage.setItem(`fv-${kind}`, sc.narration.trim());
    saveBtn.textContent = "✓ Guardado para todos tus videos";
    setTimeout(() => (saveBtn.textContent = "⭐ Guardar como predeterminado"), 2500);
  });
  el.querySelector(".sp-reset").addEventListener("click", () => {
    sc.narration = savedSpecial(kind);
    if (SYNTH.has(kindOf(sc))) { sc.audio = null; sc.duration = 0; }
    invalidatePreview();
    persist();
    renderScript();
  });
  return el;
}

const MUSIC_NAMES = Object.fromEntries(MUSIC_PRESETS.map((m) => [m.id, m.name]));
const EMO_LABEL = { reflexiva: "reflexiva", inspiradora: "inspiradora", triste: "triste", esperanzadora: "esperanzadora", intensa: "intensa", dramatica: "dramática", tranquila: "tranquila", misteriosa: "misteriosa" };
/** Controles de dirección de la escena: título en pantalla, voz, música, cámara y transición. */
function bindDirection(node, sc) {
  const t = node.querySelector(".dir-title"), v = node.querySelector(".dir-voice"), m = node.querySelector(".dir-music"), c = node.querySelector(".dir-camera"), tr = node.querySelector(".dir-transition");
  m.innerHTML = `<option value="">🎵 Música: la del video</option>` + MUSIC_PRESETS.map((x) => `<option value="${x.id}">🎵 ${esc(x.name)}</option>`).join("");
  t.value = sc.titleText ?? "";
  v.value = sc.voice ?? "normal";
  m.value = sc.music ?? "";
  c.value = sc.camera ?? "zoom lento";
  tr.value = sc.transition ?? "fundido";
  const vis = [sc.emotion ? `🎭 ${EMO_LABEL[sc.emotion] ?? sc.emotion}` : "", sc.visual ? `🖼 ${sc.visual}` : "", sc.pauseBefore ? `⏸ ${sc.pauseBefore} s antes` : "", sc.pauseAfter ? `⏸ ${sc.pauseAfter} s después` : ""].filter(Boolean);
  node.querySelector(".dir-visual").textContent = vis.join(" · ");
  t.addEventListener("input", () => { sc.titleText = t.value; invalidatePreview(); persist(); });
  v.addEventListener("change", () => { sc.voice = v.value; sc.intensity = { intensa: 85, suave: 30, dramatica: 70, inspiradora: 65, reflexiva: 40 }[v.value] ?? 50; persist(); scheduleRestyle(); });
  m.addEventListener("change", () => { sc.music = m.value; invalidatePreview(); persist(); });
  c.addEventListener("change", () => { sc.camera = c.value; invalidatePreview(); persist(); });
  tr.addEventListener("change", () => { sc.transition = tr.value; invalidatePreview(); persist(); });
}

function sceneEl(sc, n, si, ci) {
  const node = $("tpl-scene").content.firstElementChild.cloneNode(true);
  node.querySelector(".scene-num").textContent = `#${n}`;
  const key = node.querySelector(".scene-key"), mood = node.querySelector(".scene-mood"), text = node.querySelector(".scene-text");
  key.value = sc.onScreenText;
  mood.value = sc.mood;
  text.value = sc.narration;
  text.rows = Math.min(6, Math.max(2, Math.ceil(sc.narration.length / 90)));
  const audioInfo = node.querySelector(".scene-audio"), play = node.querySelector(".scene-play"), redo = node.querySelector(".scene-redo");
  const rec = node.querySelector(".scene-rec"), file = node.querySelector(".scene-file");
  const refresh = () => {
    audioInfo.textContent = sc.audio ? `${KIND_LABEL[kindOf(sc)]} · ${sc.duration.toFixed(1)} s` : "sin audio";
    play.hidden = !sc.audio || kindOf(sc) === "silent";
    // ↻ Regenerar solo esta escena con la voz y los cambios actuales.
    redo.hidden = !sc.audio || isMine(kindOf(sc)) || currentMethod() === "manual";
    redo.title = "Regenerar la voz de esta escena con los cambios";
    // Tu grabación con un texto que ya cambiaste: se avisa para que la repitas.
    const changed = isMine(kindOf(sc)) && sc.recordedText != null && sc.recordedText !== sc.narration;
    node.classList.toggle("text-changed", changed);
    if (changed) audioInfo.textContent += " · ✎ texto cambiado: vuelve a grabar (🎙)";
    node.classList.toggle("stale", !sc.audio && allScenes().some((x) => x.audio));
  };
  refresh();
  bindSceneImage(node, sc);
  bindDirection(node, sc);
  key.addEventListener("input", () => { sc.onScreenText = key.value; invalidatePreview(); persist(); });
  mood.addEventListener("change", () => { sc.mood = mood.value; invalidatePreview(); persist(); });
  text.addEventListener("input", () => {
    sc.narration = text.value;
    // La voz IA se vuelve a generar; la de "solo texto" se ajusta al nuevo largo; tu grabación o audio se conservan.
    if (SYNTH.has(kindOf(sc))) { sc.audio = null; sc.duration = 0; updateGenerateLabel(); }
    else if (kindOf(sc) === "silent") setAudio(sc, silentWav(readingSeconds(sc.narration)), "silent", readingSeconds(sc.narration));
    refresh();
    invalidatePreview();
    updateMeta();
    persist();
  });
  redo.addEventListener("click", async () => {
    if (busy) return;
    stopAllSounds();
    await recordVoice([sc]);
    refresh();
  });
  play.addEventListener("click", () => {
    if (play.textContent === "■") return stopOtherSounds();
    stopAllSounds();
    playClip(sc.audio, play);
  });
  rec.addEventListener("click", async () => {
    if (recorder?.scene === sc) return recorder.stop();
    if (recorder || busy) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      const t0 = Date.now();
      const tick = setInterval(() => (rec.textContent = `■ ${Math.round((Date.now() - t0) / 1000)} s`), 250);
      recorder = { scene: sc, stop: () => mr.stop() };
      rec.classList.add("recording");
      rec.title = "Terminar grabación";
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        clearInterval(tick);
        stream.getTracks().forEach((t) => t.stop());
        recorder = null;
        rec.classList.remove("recording");
        rec.textContent = "🎙";
        rec.title = "Grabar mi voz para esta escena";
        try {
          await useAudio(sc, new Blob(chunks, { type: mr.mimeType || "audio/webm" }), "mic");
        } catch (e) {
          alertStatus("voice-status", e.message);
        }
        refresh();
      };
      mr.start();
    } catch (e) {
      recorder = null;
      alertStatus("voice-status", e?.name === "NotAllowedError" ? "El navegador no dio permiso al micrófono. Permítelo en el candado de la barra de direcciones." : "No se pudo usar el micrófono.");
    }
  });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) return alertStatus("voice-status", "El audio supera 25 MB.");
    try {
      await useAudio(sc, f, "file");
    } catch (e) {
      alertStatus("voice-status", e.message);
    }
    refresh();
  });
  node.querySelector(".scene-del").addEventListener("click", (e) => {
    if (!confirmInline(e.currentTarget)) return;
    project.sections[si].scenes.splice(ci, 1);
    invalidatePreview();
    renderScript();
    persist();
  });
  return node;
}

function updateMeta() {
  updateGenerateLabel();
  updateStepper();
  const sc = allScenes();
  const w = sc.reduce((a, s) => a + words(s.narration), 0);
  const voiced = sc.filter((s) => s.audio);
  const real = voiced.reduce((a, s) => a + s.duration, 0);
  $("script-meta").textContent = sc.length ? `· ${sc.length} escenas · ${w} palabras · ≈ ${fmtTime((w / WPM) * 60)}${voiced.length === sc.length && sc.length ? ` (voz real: ${fmtTime(real)})` : ""}` : "";
  // Un short no debe pasar de 1 minuto (con título y cierre).
  if (isShort() && voiced.length === sc.length && sc.length) {
    const total = real + sc.length * 0.35 + 3;
    if (total > 60.5) $("script-meta").textContent += ` · ⚠ dura ${fmtTime(total)}: acorta o borra una escena para que quede en 1 minuto`;
  }
  $("voice-status").textContent = sc.length ? `${voiced.length} de ${sc.length} escenas con audio.` : "";
  $("voice-bar").style.width = sc.length ? `${(voiced.length / sc.length) * 100}%` : "0";
  // El paso 4 se ve siempre que haya guion; si faltan audios, ofrece producir sin voz.
  const missing = sc.length - voiced.length;
  $("card-preview").hidden = !sc.length;
  $("preview-ready").hidden = missing > 0;
  $("preview-missing").hidden = missing === 0;
  $("preview-missing-text").textContent = missing === sc.length
    ? "Todavía ninguna escena tiene audio. Para producir el video sin voz, el texto saldrá como subtítulos al ritmo de lectura:"
    : `Faltan ${missing} de ${sc.length} escenas con audio. Las que faltan pueden quedar como solo texto:`;
}

// ── Voz ────────────────────────────────────────────────────────────
function setAudio(sc, blob, kind, duration, voiceKey = null) {
  sc.audio = blob;
  sc.audioKind = kind;
  sc.voiceKey = voiceKey;
  sc.duration = duration;
  invalidatePreview();
  updateMeta();
  persist();
}
/** Grabación o archivo propio: se guarda el original y se aplica el estilo elegido para tu voz. */
async function useAudio(sc, blob, kind) {
  let buf;
  try {
    buf = await decode(blob);
  } catch {
    throw new Error("No se pudo leer ese audio. Usa MP3, WAV, M4A u OGG.");
  }
  if (buf.duration < 0.3) throw new Error("La grabación quedó vacía. Intenta de nuevo.");
  let raw = buf, rawBlob = blob;
  if (kind === "mic") {
    // Se quitan los silencios del principio y del final (al dar clic para empezar y terminar).
    const [a, b] = trimSilence(buf, 0.006);
    if (b - a < buf.sampleRate * 0.3) throw new Error("No se oyó tu voz. Revisa el micrófono e intenta de nuevo.");
    raw = new AudioBuffer({ numberOfChannels: 1, length: b - a, sampleRate: buf.sampleRate });
    raw.copyToChannel(buf.getChannelData(0).subarray(a, b), 0);
    rawBlob = encodeWav(raw);
  }
  sc.raw = rawBlob;
  let out = { wav: blob, duration: buf.duration };
  if (kind === "mic" || mineSettings() || hasDirection(sc)) {
    try { out = await styledFromRaw(raw, kind, sc); } catch (e) { console.warn("estilo", e); }
  }
  setAudio(sc, out.wav, kind, out.duration);
  sc.styleKey = fullKey(sc);
  sc.recordedText = kind === "mic" ? sc.narration : null;
  persist();
  const st = studio().mineStyle;
  setStatus("voice-status", `${kind === "mic" ? "Grabación guardada" : "Audio guardado"}${st ? ` con “${presetById(st).name.replace(/^🎙️\s*/, "")}”` : ""}.`);
}
// ── Tono de la voz ────────────────────────────────────────────────
function updateDeepLabel() {
  const d = Number($("in-deep").value);
  $("deep-label").textContent = d >= 0.99 ? "normal" : d >= 0.93 ? "un poco más grave" : d >= 0.86 ? "grave y pausada" : "muy grave (anciano)";
}
$("in-deep").addEventListener("input", () => {
  updateDeepLabel();
  if (!project) return;
  project.deep = Number($("in-deep").value);
  persist();
});

// ── Control de todos los sonidos (una sola cosa suena a la vez) ─────
let clip = null; // { audio, button }
function playClip(blob, button) {
  const a = new Audio(URL.createObjectURL(blob));
  clip = { audio: a, button };
  if (button) button.textContent = "■";
  $("btn-stop-sound").hidden = false;
  const end = () => { if (clip?.audio === a) stopOtherSounds(); };
  a.onended = end;
  a.play().catch(end);
}
/** Detiene muestras, voces de prueba y audios de escena (no la vista previa). */
function stopOtherSounds() {
  if (clip) {
    clip.audio.pause();
    URL.revokeObjectURL(clip.audio.src);
    if (clip.button) clip.button.textContent = "▶";
    clip = null;
  }
  stopMusicSample();
  try { speechSynthesis.cancel(); } catch {}
  $("btn-stop-sound").hidden = !player?.playing;
}
/** Detiene absolutamente todo, también la vista previa. */
function stopAllSounds() {
  if (player?.playing) { player.pause(); cancelAnimationFrame(raf); $("btn-play").textContent = "▶"; }
  stopOtherSounds();
  $("btn-stop-sound").hidden = true;
}
$("btn-stop-sound").addEventListener("click", stopAllSounds);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") stopAllSounds(); });

// ── Voces naturales del navegador (Edge) ───────────────────────────
let browserVoices = [];
async function fillBrowserVoices() {
  if (!browserVoiceSupported()) {
    $("browser-voice-box").hidden = true;
    return;
  }
  browserVoices = await spanishBrowserVoices();
  const sel = $("in-browser-voice");
  if (!browserVoices.length) {
    sel.innerHTML = `<option value="">No hay voces en español en este navegador</option>`;
    $("browser-voice-hint").textContent = "No hay voces en español en este navegador. Abre la app en Google Chrome (tiene “Google español”) o en Microsoft Edge.";
    return;
  }
  sel.innerHTML = browserVoices.map((v) => `<option value="${esc(v.id)}">${v.natural ? "⭐ " : ""}${esc(v.name)} (${esc(v.lang)})${/^google español$/i.test(v.name.trim()) ? " — predeterminada" : ""}</option>`).join("");
  if (project?.browserVoice && browserVoices.some((v) => v.id === project.browserVoice)) sel.value = project.browserVoice;
  updateGenerateLabel();
  if (!systemAudioPossible()) {
    $("browser-voice-hint").textContent = "⚠ En esta computadora (Mac/Linux) el navegador no puede grabar el audio del sistema. Usa la pestaña “🎙 Mi voz” para grabar tu voz o subir audios.";
    return;
  }
  const google = browserVoices.some((v) => /^google español$/i.test(v.name.trim()));
  $("browser-voice-hint").textContent = google
    ? `${browserVoices.length} voces en español. “Google español” es la predeterminada.`
    : `${browserVoices.length} voces en español. “Google español” solo existe en Google Chrome; aquí se usa la primera de la lista.`;
}
const pickedBrowserVoice = () => browserVoices.find((v) => v.id === $("in-browser-voice").value)?.voice ?? null;
$("in-browser-voice").addEventListener("change", () => {
  if (!project) return;
  project.browserVoice = $("in-browser-voice").value;
  persist();
});
$("btn-try-browser").addEventListener("click", async () => {
  if (styleSettings()) return tryStudioVoice();
  try {
    stopAllSounds();
    $("btn-stop-sound").hidden = false;
    setStatus("voice-status", "Escuchando la voz del navegador… (Esc para detener)");
    await say(tryText().replace(/\*/g, ""), pickedBrowserVoice(), 1, RAW_OPTS);
    setStatus("voice-status", "Así suena. Si te gusta, da clic en “Grabar con esta voz”.");
  } catch (e) {
    alertStatus("voice-status", e.message);
  }
});
/** Recorta el silencio de la grabación y la guarda como WAV. */
const SILENT_MSG = "La grabación quedó en silencio. Revisa: 1) que elegiste “Toda la pantalla” y activaste “Compartir también el audio del sistema”; 2) que el volumen de la computadora esté encendido (no en silencio), porque se graba lo que suena en las bocinas.";
async function trimmedWav(blob) {
  let buf;
  try {
    buf = await decode(blob);
  } catch {
    throw new Error(SILENT_MSG); // grabación vacía: no llegó ningún sonido
  }
  const [a, b] = trimSilence(buf);
  if (b - a < buf.sampleRate * 0.3 || loudness(buf) < 0.0015) throw new Error(SILENT_MSG);
  const ctx = new OfflineAudioContext(1, b - a, buf.sampleRate);
  const out = ctx.createBuffer(1, b - a, buf.sampleRate);
  out.copyToChannel(buf.getChannelData(0).subarray(a, b), 0);
  return { wav: encodeWav(out), duration: (b - a) / buf.sampleRate };
}
// ── Voces Estudio SAM (integrado en el paso 3) ─────────────────────
/** Lo que dice ▶ Probar: el texto de prueba, o la primera frase del guion, o una frase de muestra. */
function tryText() {
  const own = $("in-try-text").value.trim();
  if (own) return own;
  const first = allScenes().map((x) => x.narration).find(Boolean)?.match(/^[\s\S]{15,260}?[.!?…](\s|$)/)?.[0]?.trim();
  return first || SAMPLE_LINE;
}
try { $("in-try-text").value = localStorage.getItem("fv-try-text") ?? ""; } catch {}
$("in-try-text").addEventListener("input", () => { try { localStorage.setItem("fv-try-text", $("in-try-text").value); } catch {} });
const SAMPLE_LINE = "Desde los griegos, la filosofía comienza con el *asombro*. Y quizá pensar sea aprender a mirar de nuevo.";
function studioOf(p) {
  // Proyectos anteriores sin ajustes: voz natural, como estaban.
  const st = { ...DEFAULT_STUDIO, ...(p?.studio ?? { style: "" }) };
  if (p?.studio?.mine && !("mineStyle" in p.studio)) st.mineStyle = st.style; // casilla anterior
  return st;
}
const studio = () => studioOf(project);
/** Ajustes de voz del estilo elegido, o null si es la voz natural sin procesar. */
function styleSettings() {
  const st = studio();
  return st.style ? voiceSettings(st.style, st.emotion, st.speed) : null;
}
function studioLabels() {
  const st = studio();
  $("sam-style-desc").textContent = st.style ? presetById(st.style).desc : "Google español tal cual, sin estilo.";
  $("sam-speed-label").textContent = st.speed < 0.97 ? `más lenta (${Math.round(st.speed * 100)} %)` : st.speed > 1.03 ? `más rápida (${Math.round(st.speed * 100)} %)` : "normal";
  $("sam-pauses-label").textContent = st.pauses < 0.9 ? "cortas" : st.pauses > 1.4 ? "muy largas" : st.pauses > 1.1 ? "largas" : "normales";
  document.querySelectorAll(".studio-only").forEach((el) => (el.hidden = !st.style));
  document.querySelector(".field.tone").hidden = true; // el tono ahora lo da cada voz de estudio
}
$("in-sam-style").innerHTML = VOICE_PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("") + `<option value="">Natural (sin estilo)</option>`;
$("in-mine-style").innerHTML = `<option value="">Mi voz tal cual (solo limpieza)</option>` + VOICE_PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
$("in-sam-emotion").innerHTML = EMOTIONS.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join("");
const STUDIO_FIELDS = { style: "in-sam-style", emotion: "in-sam-emotion", speed: "in-sam-speed", pauses: "in-sam-pauses", auto: "in-sam-auto", emphasis: "in-sam-emphasis", breaths: "in-sam-breaths", variable: "in-sam-variable", mineStyle: "in-mine-style" };
function applyStudio() {
  const st = studio();
  for (const [k, id] of Object.entries(STUDIO_FIELDS)) {
    const el = $(id);
    if (el.type === "checkbox") el.checked = !!st[k];
    else el.value = String(st[k]);
  }
  studioLabels();
}
for (const [k, id] of Object.entries(STUDIO_FIELDS)) {
  $(id).addEventListener("input", () => {
    if (!project) return;
    const el = $(id);
    project.studio = { ...studio(), [k]: el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value };
    studioLabels();
    persist();
    scheduleRestyle();
    updateGenerateLabel();
  });
}
// La voz se graba UNA vez con Google español (natural) y el estilo se aplica después, al instante.
const styleOpts = () => { const st = studio(); return { pauses: st.pauses, autoPauses: st.auto, breaths: st.breaths, variable: st.variable }; };
const isMine = (kind) => kind === "mic" || kind === "file";
/** Ajustes para tu propia voz (o null = tal cual). Comparte emoción, velocidad y pausas. */
function mineSettings() {
  const st = studio();
  return st.mineStyle ? voiceSettings(st.mineStyle, st.emotion, st.speed) : null;
}
const mineKey = () => {
  const st = studio();
  return st.mineStyle ? `mine-${st.mineStyle}-${st.emotion}-${st.speed}-${st.pauses}-${+st.auto}${+st.breaths}${+st.variable}` : "mine-natural";
};
const keyFor = (kind) => (isMine(kind) ? mineKey() : styleKey());
// Dirección de la escena (de las etiquetas [VOZ INTENSA], [PAUSA]… o de Claude).
const hasDirection = (sc) => !!(sc && (sc.voice && sc.voice !== "normal" || sc.speed && sc.speed !== "normal" || sc.pauseBefore || sc.pauseAfter || (sc.intensity != null && sc.intensity !== 50)));
const dirKey = (sc) => (hasDirection(sc) ? `|${sc.voice}-${sc.intensity}-${sc.speed}-${sc.pauseBefore ?? 0}-${sc.pauseAfter ?? 0}` : "");
const fullKey = (sc) => `${keyFor(kindOf(sc))}${dirKey(sc)}|v2${sc.rawEmph?.length ? "e" : ""}`;
/** Ajusta el estilo a la interpretación pedida para la escena. */
function directed(settings, sc) {
  if (!settings || !hasDirection(sc)) return settings;
  const d = { ...settings };
  const v = sc.voice ?? "normal";
  // Diferencias claramente audibles: volumen (level), tono (tone), velocidad, brillo y pausas.
  const m = {
    intensa: { rate: 1.07, tone: 1.035, presence: 4, comp: 0.25, level: 0.175 },
    suave: { rate: 0.93, tone: 0.99, presence: -2, comp: -0.2, air: -2, reverb: 0.04, level: 0.09, lowpass: 8000 },
    reflexiva: { rate: 0.88, tone: 0.985, pause: 1.35, level: 0.115 },
    dramatica: { rate: 0.92, tone: 0.96, pause: 1.5, low: 2, reverb: 0.06, comp: 0.15, level: 0.145 },
    inspiradora: { rate: 1.04, tone: 1.03, presence: 2, air: 1.5, level: 0.15 },
  }[v] ?? {};
  const i = (Number(sc.intensity ?? 50) - 50) / 50; // −1 … +1
  d.rate *= (m.rate ?? 1) * ({ lenta: 0.9, rapida: 1.1 }[sc.speed] ?? 1);
  d.toneShift = (d.toneShift ?? d.shift) * (m.tone ?? 1) * (1 + i * 0.015);
  d.presence += (m.presence ?? 0) + i * 2;
  d.comp = Math.min(1, Math.max(0, d.comp + (m.comp ?? 0) + i * 0.1));
  d.air += m.air ?? 0;
  d.low += m.low ?? 0;
  if (m.lowpass) d.lowpass = Math.min(d.lowpass, m.lowpass);
  d.reverb = Math.max(0, d.reverb + (m.reverb ?? 0));
  d.pause *= m.pause ?? 1;
  d.level = (m.level ?? 0.125) * (1 + i * 0.2);
  return d;
}
/** Silencio antes y después (pausas de dirección). */
function padBuffer(buf, before = 0, after = 0) {
  if (!before && !after) return buf;
  const sr = buf.sampleRate, a = Math.round(before * sr);
  const out = new AudioBuffer({ numberOfChannels: 1, length: buf.length + a + Math.round(after * sr), sampleRate: sr });
  out.copyToChannel(buf.getChannelData(0), 0, a);
  return out;
}
/** Grabación original → audio con el estilo actual (o tal cual) y la dirección de la escena. */
async function styledFromRaw(raw, kind = "browser", sc = null) {
  const base = isMine(kind) ? mineSettings() : styleSettings();
  // Con voz natural pero con dirección (p. ej. [VOZ INTENSA]), se aplica un estilo neutro mínimo.
  const emph = raw.emph ?? sc?.rawEmph ?? [];
  const neutral = () => directed({ ...voiceSettings("documental", "neutral", 1), toneShift: 1, shift: 1, low: 0, warm: 0, presence: 0, air: 0, lowpass: 16000, comp: 0.35, reverb: 0, room: 0.5, rate: 1, pause: 1 }, sc);
  // Voz natural pero con dirección ([VOZ INTENSA]…) o con *énfasis*: estilo neutro mínimo para aplicarlos.
  const settings = base ? directed(base, sc) : (hasDirection(sc) && ((sc.voice ?? "normal") !== "normal" || (sc.speed && sc.speed !== "normal") || sc.intensity !== 50)) || emph.length ? neutral() : null;
  let out = settings ? await styleRaw(raw, settings, { ...styleOpts(), emph }) : raw;
  out = padBuffer(out, sc?.pauseBefore ?? 0, sc?.pauseAfter ?? 0);
  return { wav: encodeWav(out), duration: out.duration };
}
// Una sola autorización para compartir sirve para ▶ Probar y ⏺ Grabar voz.
let liveCap = null;
async function getCapture(msg) {
  if (liveCap?.active()) return liveCap;
  setStatus("voice-status", msg);
  liveCap = await startCapture();
  return liveCap;
}
function closeCapture() { try { liveCap?.stop(); } catch {} liveCap = null; }
let tryRaw = null; // { key, raw } — la frase de prueba ya grabada
/** ▶ Probar con estilo: graba la frase de prueba una vez; cambiar de estilo ya no vuelve a grabar. */
async function tryStudioVoice() {
  if (busy) return;
  const voice = pickedBrowserVoice();
  if (!voice) return alertStatus("voice-status", "Elige una voz base del navegador.");
  stopAllSounds();
  const text = tryText();
  const key = `${$("in-browser-voice").value}|${studio().emphasis}|${text}`;
  await withBusy(async () => {
    try {
      if (tryRaw?.key !== key) {
        if (!systemAudioPossible()) throw new Error("En Mac o Linux el navegador no puede grabar el audio del sistema. Usa la pestaña “🎙 Mi voz”.");
        const cap = await getCapture("Para probar: comparte “Toda la pantalla” con “Compartir también el audio del sistema” (solo una vez).");
        setStatus("voice-status", "Grabando la frase de prueba con Google español…");
        const raw = await recordRaw(cap, text, voice, { emphasis: studio().emphasis, silentMsg: SILENT_MSG, check: checkStop });
        tryRaw = { key, raw };
      }
      setStatus("voice-status", "Aplicando el estilo…");
      const { wav } = await styledFromRaw(tryRaw.raw);
      playClip(wav, null);
      setStatus("voice-status", `Así suena “${presetById(studio().style).name.replace(/^🎙️\s*/, "")}”. Cambia de voz o emoción y vuelve a dar ▶ Probar: ya no se graba de nuevo.`);
    } catch (e) {
      alertStatus("voice-status", e instanceof Stopped ? "Detenido." : e.message);
    } finally {
      try { speechSynthesis.cancel(); } catch {}
    }
  });
}
// Re-aplicar el estilo a las escenas ya grabadas (sin volver a grabar).
let restyleTimer = null, restyleRun = null, restyleGen = 0;
function scheduleRestyle() {
  clearTimeout(restyleTimer);
  restyleGen++;
  restyleTimer = setTimeout(() => restyleAll(), 450);
}
const needsRestyle = () => allScenes().filter((x) => x.raw && (kindOf(x) === "browser" || isMine(kindOf(x))) && x.styleKey !== fullKey(x));
function restyleAll() {
  if (restyleRun) return restyleRun.then(() => (needsRestyle().length ? restyleAll() : true));
  const todo = needsRestyle();
  if (!todo.length || !project) return Promise.resolve(true);
  const gen = restyleGen;
  const onlyMine = todo.every((x) => isMine(kindOf(x)));
  const pick = onlyMine ? studio().mineStyle : studio().style;
  const name = pick ? presetById(pick).name.replace(/^🎙️\s*/, "") : onlyMine ? "tu voz tal cual" : "voz natural";
  restyleRun = (async () => {
    let n = 0;
    for (const sc of todo) {
      if (gen !== restyleGen) break; // cambiaste otra vez el estilo: empieza de nuevo
      setStatus("voice-status", `🎨 Aplicando “${name}”… escena ${++n} de ${todo.length}`);
      try {
        const kind = kindOf(sc), key = fullKey(sc);
        const raw = await decode(sc.raw);
        const { wav, duration } = await styledFromRaw(raw, kind, sc);
        if (gen !== restyleGen) break;
        setAudio(sc, wav, kind, duration, sc.voiceKey);
        sc.styleKey = key;
      } catch (e) {
        console.warn("estilo", e);
      }
    }
    renderScript(); // (redibuja primero: el contador de escenas no debe tapar el mensaje)
    if (gen === restyleGen) setStatus("voice-status", `✓ Voz “${name}” aplicada a ${n} escena(s), sin volver a grabar.`);
  })().finally(() => (restyleRun = null));
  return restyleRun.then(() => (gen !== restyleGen ? restyleAll() : true));
}
// ↓ Narración completa: todas las escenas seguidas + la música del paso 4.
async function narrationBuffer() {
  const sc = allScenes().filter((x) => x.audio && kindOf(x) !== "silent");
  if (!sc.length) throw new Error("Primero graba la voz de las escenas.");
  const bufs = [];
  for (const x of sc) bufs.push(await decode(x.audio));
  const gap = 0.35;
  const total = bufs.reduce((t, b) => t + b.duration + gap, 0.3);
  const ctx = new OfflineAudioContext(1, Math.ceil(total * OUT_RATE), OUT_RATE);
  let t = 0.3;
  for (const b of bufs) {
    const src = new AudioBufferSourceNode(ctx, { buffer: b });
    src.connect(ctx.destination);
    src.start(t);
    t += b.duration + gap;
  }
  const voice = await ctx.startRendering();
  const music = await musicBuffer(musicMode(), Math.max(60, total), musicMode() === "auto" ? buildTimeline({ title: "", channel: "", scenes: sc.map((x, i) => ({ ...x, duration: bufs[i].duration })) }) : null);
  return { voice, music, volume: Math.min(0.35, (project.musicVolume ?? 0.12) * 1.2) };
}
const narrName = () => `narracion-${(project.title || "video").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "video"}`;
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
$("btn-narr-wav").addEventListener("click", () => {
  if (busy || !project) return;
  withBusy(async () => {
    try {
      setStatus("voice-status", "Uniendo la narración…");
      const { voice, music, volume } = await narrationBuffer();
      saveBlob(encodeStereoWav(voice, music, volume), `${narrName()}.wav`);
      setStatus("voice-status", "✓ Narración WAV descargada.");
    } catch (e) { alertStatus("voice-status", e.message); }
  });
});
$("btn-narr-mp3").addEventListener("click", () => {
  if (busy || !project) return;
  withBusy(async () => {
    try {
      setStatus("voice-status", "Uniendo la narración…");
      const { voice, music, volume } = await narrationBuffer();
      const mp3 = await encodeMp3(voice, music, volume, { signal: jobAbort.signal, onProgress: (f) => setStatus("voice-status", `Creando MP3… ${Math.round(f * 100)} %`) });
      saveBlob(mp3, `${narrName()}.mp3`);
      setStatus("voice-status", `✓ Narración MP3 descargada (${(mp3.size / 1048576).toFixed(1)} MB).`);
    } catch (e) { alertStatus("voice-status", e.name === "AbortError" ? "Detenido." : e.message); }
  });
});
$("btn-browser-voice").addEventListener("click", () => recordVoice(pendingFor("edge")));
/** Graba con la voz del navegador las escenas indicadas (pendientes, una sola o todas para regenerar). */
async function recordVoice(pending) {
  if (!project) return;
  if (busy) return alertStatus("voice-status", "Espera a que termine lo que se está haciendo (o usa ■ Detener) y vuelve a intentar.");
  const voice = pickedBrowserVoice();
  if (!voice) return alertStatus("voice-status", "Elige una voz del navegador.");
  if (!systemAudioPossible()) return alertStatus("voice-status", "En Mac o Linux el navegador no puede grabar el audio del sistema. Usa la pestaña “🎙 Mi voz” para grabar tu voz o subir audios.");
  if (!pending.length) return setStatus("voice-status", "Todas las escenas ya tienen tu voz o un audio subido.");
  const style = styleSettings();
  let allDone = false;
  await withBusy(async () => {
    let cap, done = 0, msg = null, failed = false;
    // Durante la grabación el botón principal se vuelve "■ Detener grabación".
    recordingVoice = true;
    $("btn-generate").disabled = false;
    $("btn-generate").textContent = "■ Detener grabación";
    $("btn-generate").classList.add("danger");
    try {
      cap = await getCapture("En el cuadro que se abre: elige “Toda la pantalla”, activa “Compartir también el audio del sistema” y da “Compartir”. Sube el volumen: la voz se oirá mientras graba.");
      for (const sc of pending) {
        checkStop();
        // Si pulsas “Dejar de compartir” en la barra de Chrome, se detiene como con ■.
        if (!cap.active()) throw new Error("Detenido. Dejaste de compartir la pantalla.");
        setStatus("voice-status", `Grabando con Google español… escena ${done + 1} de ${pending.length} (no hagas otros sonidos)`);
        const raw = await recordRaw(cap, sc.narration, voice, { emphasis: studio().emphasis, silentMsg: SILENT_MSG, check: checkStop });
        const { wav, duration } = await styledFromRaw(raw, "browser", sc);
        sc.raw = encodeWav(raw);
        sc.rawEmph = raw.emph ?? [];
        sc.styleKey = fullKey(sc);
        sc.recordedText = sc.narration;
        setAudio(sc, wav, "browser", duration, voiceKey("edge"));
        done++;
        $("voice-bar").style.width = `${(done / pending.length) * 100}%`;
      }
      msg = `Voz ${style ? "con estilo SAM" : "natural"} lista en ${done} escena(s). Baja al paso 4 para producir el video.`;
    } catch (e) {
      failed = true;
      msg = `${e.message} (${done} de ${pending.length} escenas quedaron con voz)`;
    } finally {
      recordingVoice = false;
      $("btn-generate").classList.remove("danger");
      closeCapture();
      speechSynthesis.cancel();
      await saveProject(project);
      renderScript();
    }
    // El mensaje va después de redibujar, para que no lo tape el contador de escenas.
    (failed ? alertStatus : setStatus)("voice-status", msg);
    allDone = done === pending.length && pending.length > 1;
  });
  // La vista previa se prepara fuera del “ocupado”: así puedes seguir regenerando o editando.
  if (allDone) {
    $("card-preview").scrollIntoView({ behavior: "smooth", block: "start" });
    preparePreview();
  }
}
/** Escenas que se pueden regenerar con la voz del navegador (no toca tus grabaciones ni audios subidos). */
const regenerable = () => allScenes().filter((s) => !isMine(kindOf(s)));

async function fillSilent() {
  if (busy || !project) return;
  const pending = allScenes().filter((s) => !s.audio);
  if (!pending.length) return setStatus("voice-status", "Todas las escenas ya tienen audio.");
  for (const sc of pending) setAudio(sc, silentWav(readingSeconds(sc.narration)), "silent", readingSeconds(sc.narration));
  await saveProject(project);
  renderScript();
  setStatus("voice-status", `${pending.length} escena(s) quedaron como solo texto. Elige la música de fondo en el paso 4.`);
  await preparePreview();
  $("card-preview").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("btn-silent").addEventListener("click", fillSilent);
$("btn-silent-2").addEventListener("click", fillSilent);

// ── Mi voz: teleprompter (grabar todas las escenas seguidas con el micrófono) ──
let prompter = null;
async function startPrompter() {
  if (busy || prompter || !project) return;
  const all = allScenes().filter((x) => (x.narration ?? "").trim());
  if (!all.length) return alertStatus("voice-status", "Primero genera el guion.");
  const missing = all.filter((x) => !x.audio || kindOf(x) === "silent");
  const list = missing.length ? missing : all;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    return alertStatus("voice-status", e?.name === "NotAllowedError" ? "El navegador no dio permiso al micrófono. Permítelo en el candado de la barra de direcciones." : "No se encontró un micrófono.");
  }
  stopAllSounds();
  const ac = new AudioContext();
  const an = ac.createAnalyser();
  an.fftSize = 1024;
  ac.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  let raf = 0;
  const meter = () => {
    an.getFloatTimeDomainData(buf);
    let m = 0;
    for (const x of buf) m = Math.max(m, Math.abs(x));
    $("prompter-level").style.width = `${Math.min(100, m * 140)}%`;
    raf = requestAnimationFrame(meter);
  };
  meter();
  const saving = [];
  prompter = { i: 0, list, mr: null, chunks: [], t0: 0, tick: 0, discard: false };
  $("prompter").hidden = false;
  $("btn-mine-record").disabled = true;
  $("prompter").scrollIntoView({ behavior: "smooth", block: "center" });

  const begin = () => {
    const sc = list[prompter.i];
    $("prompter-pos").textContent = `Escena ${prompter.i + 1} de ${list.length}`;
    $("prompter-text").textContent = sc.narration.replace(/\*/g, "").replace(/\[pausa[^\]]*\]/gi, "…");
    $("prompter-next").textContent = prompter.i === list.length - 1 ? "✓ Terminar y guardar" : "✓ Siguiente escena";
    const mr = new MediaRecorder(stream);
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    prompter.mr = mr;
    prompter.t0 = Date.now();
    clearInterval(prompter.tick);
    prompter.tick = setInterval(() => ($("prompter-state").textContent = `● Grabando ${Math.round((Date.now() - prompter.t0) / 1000)} s`), 250);
    mr.onstop = () => {
      if (mr._discard) return;
      const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
      // Se guarda en segundo plano mientras ya lees la siguiente escena.
      saving.push(useAudio(sc, blob, "mic").catch((e) => alertStatus("voice-status", `Escena ${list.indexOf(sc) + 1}: ${e.message}`)));
    };
    mr.start();
  };
  const finishRecorder = () => new Promise((r) => {
    const mr = prompter.mr;
    if (!mr || mr.state === "inactive") return r();
    const prev = mr.onstop;
    mr.onstop = () => { prev?.(); r(); };
    // pequeño margen para no cortar la última palabra
    setTimeout(() => mr.state !== "inactive" && mr.stop(), 350);
  });
  const close = async () => {
    clearInterval(prompter.tick);
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    try { ac.close(); } catch {}
    document.removeEventListener("keydown", keys, true);
    $("prompter").hidden = true;
    $("btn-mine-record").disabled = false;
    const n = prompter.list.length;
    prompter = null;
    setStatus("voice-status", "Guardando tus grabaciones…");
    await Promise.all(saving);
    renderScript();
    const done = list.filter((x) => kindOf(x) === "mic").length;
    setStatus("voice-status", `✓ ${done} de ${n} escena(s) con tu voz. Puedes cambiar “Después, transformar mi voz en” sin volver a grabar.`);
    updateGenerateLabel();
  };
  const next = async () => {
    if (!prompter || prompter.busy) return;
    prompter.busy = true;
    await finishRecorder();
    prompter.busy = false;
    if (!prompter) return;
    if (++prompter.i >= list.length) return close();
    begin();
  };
  const redo = () => {
    if (!prompter?.mr) return;
    prompter.mr._discard = true;
    if (prompter.mr.state !== "inactive") prompter.mr.stop();
    begin();
  };
  const end = async () => {
    if (!prompter || prompter.busy) return;
    prompter.busy = true;
    // Lo que llevas de la escena actual se guarda si dura más de 1 s.
    if (Date.now() - prompter.t0 < 1000 && prompter.mr) { prompter.mr._discard = true; prompter.mr.stop(); }
    else await finishRecorder();
    close();
  };
  const keys = (e) => {
    if (!prompter || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? "")) return;
    if (e.code === "Space") { e.preventDefault(); e.stopPropagation(); next(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); }
  };
  document.addEventListener("keydown", keys, true);
  prompter.next = next; prompter.redo = redo; prompter.end = end;
  begin();
}
$("btn-mine-record").addEventListener("click", startPrompter);
$("prompter-next").addEventListener("click", () => prompter?.next());
$("prompter-redo").addEventListener("click", () => prompter?.redo());
$("prompter-end").addEventListener("click", () => prompter?.end());
function markAllStale() {
  updateGenerateLabel();
}

// ── Barra de pasos ─────────────────────────────────────────────────
function updateStepper() {
  if (!project) return;
  const sc = allScenes();
  const voiced = sc.filter((s) => s.audio).length;
  const imgs = sc.filter((s) => s.image).length;
  const hasIdea = (project.argument ?? "").trim().length >= 20 || sc.length > 0;
  const state = [
    [hasIdea, hasIdea ? (isShort() ? "Short vertical" : `Video de ${project.minutes} min`) : "Escribe el tema"],
    [sc.length > 0, sc.length ? `${sc.length} escenas${imgs ? ` · ${imgs} imágenes` : ""}` : "Pendiente"],
    [sc.length > 0 && voiced === sc.length, sc.length ? `${voiced}/${sc.length} con audio` : "Pendiente"],
    [!!$("download").querySelector("a"), $("download").querySelector("a") ? "MP4 listo" : voiced === sc.length && sc.length ? "Listo para producir" : "Pendiente"],
  ];
  const current = state.findIndex(([ok]) => !ok);
  document.querySelectorAll(".st").forEach((b, i) => {
    b.classList.toggle("done", state[i][0]);
    b.classList.toggle("current", i === current);
    b.disabled = $(b.dataset.go).hidden;
    $(`st-${i + 1}`).textContent = state[i][1];
  });
}
document.querySelectorAll(".st").forEach((b) => b.addEventListener("click", () => $(b.dataset.go).scrollIntoView({ behavior: "smooth", block: "start" })));

// ── Todo automático: guion → imágenes → voz → vista previa ─────────
/** Pulsa un botón y espera a que termine su trabajo. */
async function runAndWait(btn) {
  btn.click();
  await new Promise((r) => setTimeout(r, 50));
  while (busy) await new Promise((r) => setTimeout(r, 250));
}
$("btn-auto").addEventListener("click", async () => {
  if (busy || !project) return;
  const say = (t) => setStatus("script-status", `⚡ ${t}`);
  autoRunning = true;
  autoStop = false;
  $("btn-stop-job").hidden = false;
  $("btn-stop-job").textContent = "■ Detener";
  const halt = () => {
    if (!autoStop) return false;
    alertStatus("script-status", "Detenido. Lo que ya estaba hecho se conservó; puedes seguir paso a paso.");
    return true;
  };
  try {
    if (!allScenes().length) {
      if ($("in-argument").value.trim().length < 20) return alertStatus("script-status", "Escribe primero el tema o argumento (al menos 20 caracteres), o sube un PDF.");
      say("1/4 · Claude está escribiendo el guion…");
      await runAndWait($("btn-script"));
      if (halt() || !allScenes().length) return; // el error ya quedó a la vista
    }
    if (allScenes().some((x) => !x.image)) {
      say("2/4 · Buscando imágenes…");
      await runAndWait($("btn-images"));
      if (halt()) return;
    }
    // La voz del navegador se graba compartiendo “Toda la pantalla” con audio del sistema.
    const m = "edge";
    project.voiceMethod = m;
    applyMethod();
    if (pendingFor(m).length) {
      say(`3/4 · Grabando la voz${styleSettings() ? ` con ${presetById(studio().style).name.replace(/^🎙️\s*/, "")}` : ""}: comparte “Toda la pantalla” con el audio del sistema…`);
      await runAndWait($("btn-generate"));
      if (halt()) return;
    }
    if (allScenes().every((x) => x.audio)) {
      await preparePreview();
      $("card-preview").scrollIntoView({ behavior: "smooth", block: "start" });
      if ((await supportsExport()).ok) {
        // Todo junto: voz con estilo + imágenes + música + intro y despedida → MP4.
        say("4/4 · Fusionando voz, imágenes, música, intro y despedida en el video MP4…");
        await runAndWait($("btn-export"));
        if (halt()) return;
        say($("download").querySelector("a") ? "Listo: tu video MP4 está en el paso 4 (puedes cambiar la música y volver a producirlo)." : "Revisa el paso 4: no se terminó de producir el video.");
      } else say("Listo: revisa la vista previa, elige la música y pulsa 🎬 Producir video MP4.");
    } else {
      alertStatus("script-status", "⚡ Faltó la voz en algunas escenas: revisa el paso 3.");
    }
  } catch (e) {
    alertStatus("script-status", e.message);
  } finally {
    autoRunning = false;
    autoStop = false;
    if (!busy) $("btn-stop-job").hidden = true;
  }
});

// ── Método de voz (pestañas) y botón principal ─────────────────────
// Solo dos formas de voz: la del navegador (grabada) y la tuya (🎙 / 📁 por escena).
const methodVoice = (m) => (m === "edge" ? $("in-browser-voice").value : "");
/** Identifica voz + tono: si cambias cualquiera, esas escenas se vuelven a generar. */
// Qué estilo tiene el audio de la escena (cambiarlo NO obliga a grabar de nuevo).
const styleKey = () => {
  const st = studio();
  return st.style ? `sam-${st.style}-${st.emotion}-${st.speed}-${st.pauses}-${+st.auto}${+st.breaths}${+st.variable}` : "natural";
};
// Qué grabación natural tiene la escena (voz base y énfasis): esto sí pide grabar.
const voiceKey = (m) => `${m}:${methodVoice(m)}:raw${studio().emphasis ? "e" : ""}`;
/** Escenas que necesitan voz con el método elegido: sin audio, solo texto o hechas con otra voz/tono.
 *  Tu grabación (🎙) y tus audios subidos (📁) siempre se respetan. */
function pendingFor(m) {
  const key = voiceKey(m);
  return allScenes().filter((s) => !s.audio || kindOf(s) === "silent" || (SYNTH.has(kindOf(s)) && s.voiceKey !== key));
}
const currentMethod = () => (project?.voiceMethod === "manual" ? "manual" : "edge");
function applyMethod() {
  const m = currentMethod();
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.method === m);
    t.setAttribute("aria-selected", String(t.dataset.method === m));
  });
  document.querySelectorAll(".tab-panel").forEach((p) => (p.hidden = p.dataset.panel !== m));
  $("voice-controls").hidden = m === "manual";
  $("field-try-text").hidden = m === "manual";
  updateGenerateLabel();
}
function updateGenerateLabel() {
  if (!project) return;
  const m = currentMethod();
  const sc = allScenes();
  const voiced = sc.filter((s) => s.audio).length;
  $("voice-meta").textContent = sc.length ? `· ${voiced} de ${sc.length} escenas con audio` : "";
  $("narration-dl").hidden = !sc.some((x) => x.audio && kindOf(x) !== "silent");
  if (m === "manual") return;
  const n = pendingFor(m).length;
  if (recordingVoice) return;
  const verb = "⏺ Grabar voz";
  if ($("btn-generate").dataset.armed) return;
  $("btn-generate").textContent = !n ? "↻ Regenerar toda la voz" : n === sc.length ? `${verb} (${n} escenas)` : `${verb} (${n} de ${sc.length} escenas)`;
  $("btn-generate").classList.toggle("primary", n > 0);
}
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    if (!project || busy) return;
    stopAllSounds();
    project.voiceMethod = t.dataset.method;
    applyMethod();
    persist();
  }),
);
$("in-browser-voice").addEventListener("change", updateGenerateLabel);
$("in-deep").addEventListener("change", updateGenerateLabel);
$("btn-try").addEventListener("click", () => {
  if (clip || musicSample || player?.playing) return stopAllSounds();
  $("btn-try-browser").click();
});
$("btn-generate").addEventListener("click", () => {
  // Mientras graba, el mismo botón detiene la grabación (lo ya grabado se conserva).
  if (recordingVoice) return $("btn-stop-job").click();
  if (!pendingFor("edge").length) {
    // Todo tiene voz: regenerar todas con los cambios (pide confirmar con un segundo clic).
    if (!confirmInline($("btn-generate"))) return setStatus("voice-status", "Vuelve a dar clic para regenerar la voz de todas las escenas con los cambios. (Tus grabaciones y audios subidos no se tocan; para una sola escena usa su botón ↻.)");
    return recordVoice(regenerable());
  }
  $("btn-browser-voice").click();
});

// ── Vista previa ───────────────────────────────────────────────────
let previewGen = 0;
function invalidatePreview() {
  stopPreview();
  timeline = null;
  mixed = null;
  previewGen++;
}
let preparing = null, wantPlay = false;
/** Prepara la vista previa una sola vez aunque se pulse ▶ varias veces mientras carga. */
async function preparePreview() {
  if (needsRestyle().length) await restyleAll();
  if (timeline && mixed && player) return true;
  if (!preparing) preparing = buildPreview().finally(() => (preparing = null));
  return preparing;
}
async function buildPreview() {
  if (timeline && mixed) { if (!player) player = createPlayer(mixed); return true; }
  // Si algo cambia mientras se prepara (música, volumen, texto…), se vuelve a empezar con lo nuevo.
  for (let attempt = 0; attempt < 5; attempt++) {
    const my = previewGen;
    const sc = allScenes();
    if (!sc.length || sc.some((s) => !s.audio)) return false;
    setStatus("export-status", "Preparando audio…");
    await document.fonts.ready;
    const voices = await Promise.all(sc.map((s) => decode(s.audio)));
    sc.forEach((s, i) => (s.duration = voices[i].duration));
    const imgs = await Promise.all(sc.map((s) => bitmapFor(s.image)));
    const withImg = sc.map((s, i) => ({ ...s, img: imgs[i], credit: s.imageMeta?.own ? "" : shortCredit(s.imageMeta) }));
    const tl = buildTimeline({ title: project.title || "Sin título", channel: project.channel || "Filosofía", scenes: withImg, ...(isShort() ? { titleSec: 2.2, outroSec: 2.5 } : {}) });
    tl.aiVoice = sc.some((s) => SYNTH.has(kindOf(s)));
    tl.showCredits = project.showCredits !== false;
    if (musicMode() !== "none" && musicMode() !== "file") setStatus("export-status", "Generando la música de fondo…");
    if (musicMode() === "auto") setStatus("export-status", "Generando la música de cada parte (puede tardar un poco la primera vez)…");
    const music = await musicBuffer(musicMode(), tl.total, tl);
    const mx = await mix(tl, voices, music, project.musicVolume ?? 0.12);
    if (my !== previewGen) continue;
    timeline = tl;
    mixed = mx;
    player?.stop();
    player = createPlayer(mixed);
    $("time").textContent = `0:00 / ${fmtTime(timeline.total)}`;
    drawPreview(0);
    setStatus("export-status", "");
    return true;
  }
  return false;
}
function drawPreview(t) {
  const c = $("preview");
  drawFrame(c.getContext("2d"), c.width, c.height, timeline, t);
  $("seek").value = String(Math.round((t / timeline.total) * 1000));
  $("time").textContent = `${fmtTime(t)} / ${fmtTime(timeline.total)}`;
}
function loop() {
  if (!player?.playing) { $("btn-play").textContent = "▶"; if (!clip && !musicSample) $("btn-stop-sound").hidden = true; return; }
  $("btn-stop-sound").hidden = false;
  drawPreview(Math.min(player.time(), timeline.total));
  raf = requestAnimationFrame(loop);
}
function stopPreview() {
  cancelAnimationFrame(raf);
  player?.stop();
  player = null;
  $("btn-play").textContent = "▶";
}
$("btn-play").addEventListener("click", async () => {
  if (player?.playing) { player.pause(); cancelAnimationFrame(raf); $("btn-play").textContent = "▶"; return; }
  if (wantPlay) return; // ya hay un ▶ esperando a que termine de preparar
  wantPlay = true;
  $("btn-play").textContent = "…";
  const ok = await preparePreview().finally(() => (wantPlay = false));
  $("btn-play").textContent = "▶";
  if (!ok || !player || player.playing) return;
  stopOtherSounds();
  const t = player.time() >= timeline.total - 0.05 ? 0 : player.time();
  await player.play(t);
  $("btn-play").textContent = "❚❚";
  cancelAnimationFrame(raf);
  loop();
});
$("seek").addEventListener("input", async () => {
  if (!(await preparePreview())) return;
  const t = (Number($("seek").value) / 1000) * timeline.total;
  player.seek(t);
  drawPreview(t);
});

// ── Exportación ────────────────────────────────────────────────────
$("btn-export").addEventListener("click", async () => {
  if (busy || !(await preparePreview())) return;
  stopPreview();
  player = createPlayer(mixed);
  exportAbort = new AbortController();
  $("btn-cancel").hidden = false;
  $("download").innerHTML = "";
  await withBusy(async () => {
    const t0 = performance.now();
    try {
      setStatus("export-status", "Preparando intro y despedida…");
      const [intro, outro] = [await clipFor("intro"), await clipFor("outro")];
      const full = intro || outro ? await assemble(mixed, intro, outro) : mixed;
      const [width, height] = isShort() ? [1080, 1920] : [1280, 720];
      const blob = await exportMp4({
        tl: timeline,
        audio: full,
        intro,
        outro,
        width,
        height,
        signal: exportAbort.signal,
        onProgress: (p) => {
          $("export-bar").style.width = `${p * 100}%`;
          const el = (performance.now() - t0) / 1000;
          const eta = p > 0.02 ? el / p - el : 0;
          setStatus("export-status", `Exportando… ${Math.round(p * 100)}%${eta ? ` · faltan ≈ ${fmtTime(eta)}` : ""}`);
        },
      });
      const name = `${slug(project.title || "video-filosofia")}${isShort() ? "-short" : ""}.mp4`;
      const url = URL.createObjectURL(blob);
      $("download").innerHTML = `<a class="download" href="${url}" download="${esc(name)}">⬇ Descargar ${esc(name)} (${(blob.size / 1048576).toFixed(1)} MB)</a>`;
      updateStepper();
      setStatus("export-status", `Listo en ${fmtTime((performance.now() - t0) / 1000)}.`);
    } catch (e) {
      alertStatus("export-status", e.name === "AbortError" ? "Exportación cancelada." : `No se pudo exportar: ${e.message}`);
    }
    $("btn-cancel").hidden = true;
  });
});
$("btn-cancel").addEventListener("click", () => exportAbort?.abort());

// ── Utilidades ─────────────────────────────────────────────────────
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function slug(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "video";
}
function setStatus(id, text) {
  $(id).textContent = text;
  $(id).classList.remove("error");
}
function alertStatus(id, text) {
  // Si el usuario pulsó "■ Detener" no es un error: se avisa con calma.
  if (String(text).startsWith("Detenido.")) {
    $(id).textContent = `⏹ ${text.replace(/^Detenido\.\s*/, "Detenido. Lo que ya estaba hecho se conservó. ")}`.trim();
    $(id).classList.remove("error");
    return;
  }
  $(id).textContent = text;
  $(id).classList.add("error");
}
function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
async function retry(fn, tries = 2) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      // 429: el servidor pidió una pausa: espera y vuelve a intentar hasta 5 veces.
      if (e instanceof Stopped || stopped()) throw new Stopped();
      if (e.status === 429 && i < 5) {
        setStatus("script-status", "El servidor pidió una pausa. Reintentando en 20 s…");
        for (let w = 0; w < 80 && !stopped(); w++) await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (i >= tries || e.status === 401 || e.status === 400 || e.status === 422 || e.status === 429) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}
// ── Trabajo en curso y botón "■ Detener" ───────────────────────────
let jobAbort = null, autoRunning = false, autoStop = false, recordingVoice = false;
const stopped = () => !!jobAbort?.signal.aborted || autoStop;
function checkStop() {
  if (stopped()) throw new Stopped();
}
$("btn-stop-job").addEventListener("click", () => {
  autoStop = autoRunning;
  jobAbort?.abort();
  exportAbort?.abort();
  try { speechSynthesis.cancel(); } catch {}
  $("btn-stop-job").textContent = "Deteniendo…";
});
async function withBusy(fn) {
  busy = true;
  jobAbort = new AbortController();
  setJobSignal(jobAbort.signal);
  $("btn-stop-job").hidden = false;
  $("btn-stop-job").textContent = "■ Detener";
  document.querySelectorAll("button").forEach((b) => { if (!["btn-cancel", "btn-stop-sound", "btn-stop-job"].includes(b.id)) b.disabled = true; });
  try {
    await fn();
  } finally {
    busy = false;
    setJobSignal(null);
    if (!autoRunning) $("btn-stop-job").hidden = true;
    document.querySelectorAll("button").forEach((b) => (b.disabled = false));
    updateStepper();
  }
}
window.addEventListener("beforeunload", (e) => { if (busy) e.preventDefault(); });

boot();
