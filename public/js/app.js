// Controlador de la app: proyectos, guion, voz, vista previa y exportación.
import { getConfig, getPassword, imageQueries, setJobSignal, Stopped, makeOutline, makeSection, makeShort, makeVoice, readPdf, setPassword } from "./api.js";
import { creditLine, downloadImage, searchImages, shortCredit } from "./images.js";
import { assemble, createPlayer, decode, mix, silentWav } from "./audio.js";
import { LEGACY_MUSIC, MUSIC_PRESETS, renderMusic } from "./music.js";
import { extractText, MAX_PDF_BYTES, MAX_SCANNED_BYTES, toBase64 } from "./pdf.js";
import { DEFAULT_VOICE, encodeWav, spanishVoices, speak } from "./localtts.js";
import { loudness, say, spanishBrowserVoices, startCapture, supported as browserVoiceSupported, systemAudioPossible, trimSilence } from "./browservoice.js";
import { exportMp4, supportsExport } from "./export.js";
import { drawFrame } from "./render.js";
import { deleteAsset, deleteProject, getAsset, getProject, listProjects, saveProject, setAsset } from "./store.js";
import { buildTimeline, fmtTime } from "./timeline.js";

const $ = (id) => document.getElementById(id);
const WPM = 130;

let config = null;
let project = null;
let player = null;
let timeline = null;
let mixed = null;
let raf = 0;
let exportAbort = null;
let busy = false;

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
const KIND_LABEL = { ai: "voz IA", local: "voz gratis", browser: "voz natural", mic: "tu voz", file: "audio", silent: "solo texto" };
const SYNTH = new Set(["ai", "local", "browser"]);
/** Escena sin voz: dura lo que tarda en leerse el subtítulo. */
const readingSeconds = (t) => Math.max(2.5, (words(t) / WPM) * 60 + 0.8);
let recorder = null;

function newProject() {
  return { id: uid(), createdAt: Date.now(), updatedAt: Date.now(), argument: "", minutes: 10, channel: "", voice: "", title: "", outline: null, sections: [], music: null, musicName: "", musicMode: "piano", musicVolume: 0.12, useIntro: true, useOutro: true, format: "horizontal", shortSeconds: 60, greeting: specialScene("greeting", savedSpecial("greeting")), farewell: specialScene("farewell", savedSpecial("farewell")) };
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
  fillVoices();
  fillLocalVoices();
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

function fillVoices() {
  // Sin proveedor de voz en el servidor se oculta el recuadro de voces de servidor.
  $("server-voice-box").hidden = !config?.tts;
  const azure = config?.tts === "azure";
  $("server-voice-box").querySelector("p b").textContent = azure ? "🎤 Voces de Microsoft (las de TikTok y narraciones en línea):" : "🎤 Voz de ElevenLabs:";
  const voices = azure ? config.voices.map((v) => [v.id, v.label]) : config?.tts === "elevenlabs" ? [["elevenlabs", "Voz configurada en ElevenLabs"]] : [];
  $("in-voice").innerHTML = voices.length ? voices.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join("") : `<option value="">(no se cargaron las voces)</option>`;
  $("server-voice-hint").textContent = config?.voiceError ? `⚠ ${config.voiceError}` : azure ? `${voices.length} voces en español disponibles.` : "";
  if (project?.voice && voices.some(([id]) => id === project.voice)) $("in-voice").value = project.voice;
  applyMethod();
}
$("btn-try-server").addEventListener("click", async () => {
  if (busy) return;
  await withBusy(async () => {
    try {
      setStatus("voice-status", "Generando muestra…");
      const blob = await makeVoice("Desde los griegos, la filosofía comienza con el asombro. ¿Por qué hay algo, y no más bien nada?", $("in-voice").value, Number($("in-deep").value));
      stopAllSounds();
      playClip(blob, null);
      setStatus("voice-status", "Así suena. Si te gusta, da clic en “Generar voz”. (Para detener, pulsa ■ Detener sonido o Esc.)");
    } catch (e) {
      alertStatus("voice-status", e.message);
    }
  });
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
  $("in-minutes").value = String(project.minutes);
  $("in-channel").value = project.channel;
  if ([...$("in-voice").options].some((o) => o.value === project.voice)) $("in-voice").value = project.voice;
  $("in-local-voice").value = project.localVoice || DEFAULT_VOICE;
  $("in-deep").value = String(project.deep ?? 0.9);
  updateDeepLabel();
  applyFormat();
  renderMusicOptions();
  renderClips();
  $("in-title").value = project.title;
  $("download").innerHTML = "";
  renderScript();
  applyMethod();
  await refreshList();
}

const persist = debounce(() => project && saveProject(project).then(refreshList), 500);
for (const [id, key, num] of [["in-argument", "argument"], ["in-minutes", "minutes", true], ["in-channel", "channel"], ["in-voice", "voice"], ["in-title", "title"]]) {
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
  const opts = [{ id: "none", name: "Sin música", desc: "Solo la voz." }, ...MUSIC_PRESETS];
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
async function musicBuffer(mode, seconds) {
  if (mode === "none") return null;
  if (mode === "file") return project.music ? decode(project.music).catch(() => null) : null;
  // Las muestras (menos de un minuto) se generan aparte; el video usa el bucle completo.
  const key = seconds < 60 ? `${mode}:sample` : mode;
  if (!musicCache.has(key)) musicCache.set(key, renderMusic(mode, seconds < 60 ? seconds : Infinity));
  return musicCache.get(key);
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
    argument: `Resumen en short del video “${parent.title || "sin título"}”.\n\n${parent.argument}`.slice(0, 8000),
    channel: parent.channel,
    musicMode: parent.musicMode ?? "piano",
    music: parent.music ?? null,
    musicName: parent.musicName ?? "",
    musicVolume: parent.musicVolume ?? 0.12,
    localVoice: parent.localVoice,
    browserVoice: parent.browserVoice,
    deep: parent.deep,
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
      setStatus("images-status", "Claude está eligiendo qué imagen va en cada escena…");
      const { queries } = await imageQueries(project.title, pending.map((x) => ({ narration: x.narration, onScreenText: x.onScreenText })));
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
      $("in-argument").value = combined.slice(0, 8000);
      project.argument = $("in-argument").value;
      if (r.title && !project.title) project.title = r.title;
      await saveProject(project);
      await refreshList();
      const cut = combined.length > 8000 ? " Se recortó al límite de 8000 caracteres." : "";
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
      setStatus("script-status", "Guion listo. Revísalo y edítalo si quieres.");
    } catch (e) {
      alertStatus("script-status", e.message);
    }
    await saveProject(project);
    await refreshList();
  });
});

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
    redo.hidden = !config?.tts;
    node.classList.toggle("stale", !sc.audio && allScenes().some((x) => x.audio));
  };
  refresh();
  bindSceneImage(node, sc);
  key.addEventListener("input", () => { sc.onScreenText = key.value; invalidatePreview(); persist(); });
  mood.addEventListener("change", () => { sc.mood = mood.value; invalidatePreview(); persist(); });
  text.addEventListener("input", () => {
    sc.narration = text.value;
    // La voz IA se vuelve a generar; la de "solo texto" se ajusta al nuevo largo; tu grabación o audio se conservan.
    if (SYNTH.has(kindOf(sc))) { sc.audio = null; sc.duration = 0; refresh(); }
    else if (kindOf(sc) === "silent") { setAudio(sc, silentWav(readingSeconds(sc.narration)), "silent", readingSeconds(sc.narration)); refresh(); }
    invalidatePreview();
    updateMeta();
    persist();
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
  redo.addEventListener("click", async () => {
    if (busy) return;
    await withBusy(async () => {
      try {
        await voiceFor(sc);
        refresh();
        await saveProject(project);
      } catch (e) {
        alertStatus("voice-status", e.message);
      }
    });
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
/** Grabación o archivo propio: se decodifica para conocer su duración. */
async function useAudio(sc, blob, kind) {
  let buf;
  try {
    buf = await decode(blob);
  } catch {
    throw new Error("No se pudo leer ese audio. Usa MP3, WAV, M4A u OGG.");
  }
  if (buf.duration < 0.3) throw new Error("La grabación quedó vacía. Intenta de nuevo.");
  setAudio(sc, blob, kind, buf.duration);
  setStatus("voice-status", kind === "mic" ? "Grabación guardada." : "Audio guardado.");
}
async function voiceFor(sc) {
  const voice = $("in-voice").value || project.voice;
  const blob = await retry(() => makeVoice(sc.narration, voice, Number($("in-deep").value)));
  const buf = await decode(blob);
  setAudio(sc, blob, "ai", buf.duration, voiceKey("ms"));
}
// ── Voz gratis en el navegador (Piper) ──────────────────────────────
async function fillLocalVoices() {
  try {
    const list = await spanishVoices();
    const current = project?.localVoice || DEFAULT_VOICE;
    $("in-local-voice").innerHTML = list.map((v) => `<option value="${esc(v.id)}">${esc(v.label)}${v.stored ? " ✓ descargada" : ""}</option>`).join("");
    $("in-local-voice").value = list.some((v) => v.id === current) ? current : list[0]?.id ?? DEFAULT_VOICE;
    updateGenerateLabel();
  } catch {
    /* queda la opción por defecto */
  }
}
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
$("in-local-voice").addEventListener("change", () => {
  if (!project) return;
  project.localVoice = $("in-local-voice").value;
  persist();
});
const downloadMsg = (f) => setStatus("voice-status", `Descargando la voz por única vez… ${Math.round(f * 100)} %`);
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
$("btn-try-voice").addEventListener("click", async () => {
  if (busy) return;
  await withBusy(async () => {
    try {
      setStatus("voice-status", "Preparando la voz…");
      const blob = await speak("Desde los griegos, la filosofía comienza con el asombro. Preguntarse por qué hay algo y no más bien nada.", $("in-local-voice").value, Number($("in-deep").value), downloadMsg);
      stopAllSounds();
      playClip(blob, null);
      setStatus("voice-status", "Así suena. Si te gusta, da clic en “Generar voz gratis”. (Para detener, pulsa ■ Detener sonido o Esc.)");
      fillLocalVoices();
    } catch (e) {
      alertStatus("voice-status", e.message);
    }
  });
});
$("btn-local-voice").addEventListener("click", async () => {
  if (busy || !project) return;
  // Se narran las escenas sin audio y las de "solo texto"; tu voz y tus audios se respetan.
  const pending = pendingFor("free");
  if (!pending.length) return setStatus("voice-status", "Todas las escenas ya tienen tu voz o un audio subido.");
  const voice = $("in-local-voice").value, deep = Number($("in-deep").value);
  await withBusy(async () => {
    let done = 0;
    try {
      for (const sc of pending) {
        checkStop();
        setStatus("voice-status", `Generando voz… escena ${done + 1} de ${pending.length}`);
        const blob = await speak(sc.narration, voice, deep, downloadMsg);
        const buf = await decode(blob);
        setAudio(sc, blob, "local", buf.duration, voiceKey("free"));
        done++;
        $("voice-bar").style.width = `${(done / pending.length) * 100}%`;
      }
      await saveProject(project);
      renderScript();
      setStatus("voice-status", `Voz lista en ${done} escena(s). Baja al paso 4 para producir el video.`);
      fillLocalVoices();
      await preparePreview();
      $("card-preview").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      await saveProject(project);
      renderScript();
      alertStatus("voice-status", `${e.message} (${done} de ${pending.length} escenas quedaron con voz)`);
    }
  });
});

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
    $("browser-voice-hint").textContent = "Abre la app en Microsoft Edge para tener voces naturales en español.";
    return;
  }
  sel.innerHTML = browserVoices.map((v) => `<option value="${esc(v.id)}">${v.natural ? "⭐ " : ""}${esc(v.name)} (${esc(v.lang)})</option>`).join("");
  if (project?.browserVoice && browserVoices.some((v) => v.id === project.browserVoice)) sel.value = project.browserVoice;
  updateGenerateLabel();
  if (!systemAudioPossible()) {
    $("browser-voice-hint").textContent = "⚠ En esta computadora (Mac/Linux) el navegador no puede grabar el audio del sistema. Usa las voces de Microsoft o la voz gratis.";
    return;
  }
  const naturals = browserVoices.filter((v) => v.natural).length;
  $("browser-voice-hint").textContent = naturals
    ? `${naturals} voz(es) natural(es) ⭐ disponibles.`
    : "Aquí no hay voces naturales ⭐; en Microsoft Edge sí las hay (Jorge, Dalia…).";
}
const pickedBrowserVoice = () => browserVoices.find((v) => v.id === $("in-browser-voice").value)?.voice ?? null;
$("in-browser-voice").addEventListener("change", () => {
  if (!project) return;
  project.browserVoice = $("in-browser-voice").value;
  persist();
});
$("btn-try-browser").addEventListener("click", async () => {
  try {
    stopAllSounds();
    $("btn-stop-sound").hidden = false;
    setStatus("voice-status", "Escuchando la voz del navegador… (Esc para detener)");
    await say("Desde los griegos, la filosofía comienza con el asombro.", pickedBrowserVoice(), Number($("in-deep").value));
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
$("btn-browser-voice").addEventListener("click", async () => {
  if (busy || !project) return;
  const voice = pickedBrowserVoice();
  if (!voice) return alertStatus("voice-status", "Elige una voz del navegador.");
  if (!systemAudioPossible()) return alertStatus("voice-status", "En Mac o Linux el navegador no puede grabar el audio del sistema. Usa las voces de Microsoft (recuadro 🎤) o la voz gratis (🗣).");
  const pending = pendingFor("edge");
  if (!pending.length) return setStatus("voice-status", "Todas las escenas ya tienen tu voz o un audio subido.");
  const deep = Number($("in-deep").value);
  await withBusy(async () => {
    let cap, done = 0, msg = null, failed = false;
    try {
      setStatus("voice-status", "En el cuadro que se abre: elige “Toda la pantalla”, activa “Compartir también el audio del sistema” y da “Compartir”. Sube el volumen: la voz se oirá mientras graba.");
      cap = await startCapture();
      for (const sc of pending) {
        checkStop();
        if (!cap.active()) throw new Error("Se dejó de compartir el audio.");
        setStatus("voice-status", `Grabando voz natural… escena ${done + 1} de ${pending.length} (no hagas otros sonidos)`);
        const rec = await cap.record(sc.narration, voice, deep);
        checkStop();
        const { wav, duration } = await trimmedWav(rec);
        setAudio(sc, wav, "browser", duration, voiceKey("edge"));
        done++;
        $("voice-bar").style.width = `${(done / pending.length) * 100}%`;
      }
      msg = `Voz natural lista en ${done} escena(s). Baja al paso 4 para producir el video.`;
    } catch (e) {
      failed = true;
      msg = `${e.message} (${done} de ${pending.length} escenas quedaron con voz)`;
    } finally {
      cap?.stop();
      speechSynthesis.cancel();
      await saveProject(project);
      renderScript();
    }
    // El mensaje va después de redibujar, para que no lo tape el contador de escenas.
    (failed ? alertStatus : setStatus)("voice-status", msg);
    if (done === pending.length) {
      await preparePreview();
      $("card-preview").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
});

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
      say("1/3 · Claude está escribiendo el guion…");
      await runAndWait($("btn-script"));
      if (halt() || !allScenes().length) return; // el error ya quedó a la vista
    }
    if (allScenes().some((x) => !x.image)) {
      say("2/3 · Buscando imágenes…");
      await runAndWait($("btn-images"));
      if (halt()) return;
    }
    // La voz del navegador (Edge) pide compartir pantalla: en automático se usa Microsoft o la voz gratis.
    let m = currentMethod();
    if (m === "edge" || m === "manual") m = config?.tts ? "ms" : "free";
    project.voiceMethod = m;
    applyMethod();
    if (pendingFor(m).length) {
      say("3/3 · Generando la voz…");
      await runAndWait($("btn-generate"));
      if (halt()) return;
    }
    if (allScenes().every((x) => x.audio)) {
      await preparePreview();
      $("card-preview").scrollIntoView({ behavior: "smooth", block: "start" });
      say("Listo: revisa la vista previa, elige la música y pulsa 🎬 Producir video MP4.");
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
const METHOD_KIND = { ms: "ai", free: "local", edge: "browser" };
const methodVoice = (m) => (m === "ms" ? $("in-voice").value : m === "free" ? $("in-local-voice").value : m === "edge" ? $("in-browser-voice").value : "");
/** Identifica voz + tono: si cambias cualquiera, esas escenas se vuelven a generar. */
const voiceKey = (m) => `${m}:${methodVoice(m)}:${Number($("in-deep").value).toFixed(2)}`;
/** Escenas que necesitan voz con el método elegido: sin audio, solo texto o hechas con otra voz/tono.
 *  Tu grabación (🎙) y tus audios subidos (📁) siempre se respetan. */
function pendingFor(m) {
  const key = voiceKey(m);
  return allScenes().filter((s) => !s.audio || kindOf(s) === "silent" || (SYNTH.has(kindOf(s)) && s.voiceKey !== key));
}
const currentMethod = () => {
  const m = project?.voiceMethod;
  if (m === "ms" && config?.tts) return "ms";
  if (m && m !== "ms") return m;
  return config?.tts ? "ms" : "free";
};
function applyMethod() {
  const m = currentMethod();
  $("tab-ms").hidden = !config?.tts;
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.method === m);
    t.setAttribute("aria-selected", String(t.dataset.method === m));
  });
  document.querySelectorAll(".tab-panel").forEach((p) => (p.hidden = p.dataset.panel !== m));
  $("voice-controls").hidden = m === "manual";
  updateGenerateLabel();
}
function updateGenerateLabel() {
  if (!project) return;
  const m = currentMethod();
  const sc = allScenes();
  const voiced = sc.filter((s) => s.audio).length;
  $("voice-meta").textContent = sc.length ? `· ${voiced} de ${sc.length} escenas con audio` : "";
  if (m === "manual") return;
  const n = pendingFor(m).length;
  const verb = m === "edge" ? "⏺ Grabar voz" : "Generar voz";
  $("btn-generate").textContent = !n ? "✓ Voz lista" : n === sc.length ? `${verb} (${n} escenas)` : `${verb} (${n} de ${sc.length} escenas)`;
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
for (const id of ["in-voice", "in-local-voice", "in-browser-voice"]) $(id).addEventListener("change", updateGenerateLabel);
$("in-deep").addEventListener("change", updateGenerateLabel);
$("btn-try").addEventListener("click", () => {
  if (clip || musicSample || player?.playing) return stopAllSounds();
  ({ ms: $("btn-try-server"), free: $("btn-try-voice"), edge: $("btn-try-browser") })[currentMethod()]?.click();
});
$("btn-generate").addEventListener("click", () => {
  const m = currentMethod();
  if (!pendingFor(m).length) return setStatus("voice-status", "Todas las escenas ya tienen esta voz. Cambia la voz o el tono para volver a generar.");
  ({ ms: $("btn-voice"), free: $("btn-local-voice"), edge: $("btn-browser-voice") })[m]?.click();
});

$("btn-voice").addEventListener("click", async () => {
  if (busy || !project) return;
  const pending = pendingFor("ms");
  if (!pending.length) return setStatus("voice-status", "Todas las escenas ya tienen voz.");
  // El nivel gratuito de Microsoft admite ~20 peticiones por minuto: una a la vez, cada 3.2 s.
  const azure = config?.tts === "azure";
  let last = 0;
  await withBusy(async () => {
    let done = 0, failed = 0;
    const queue = [...pending];
    const worker = async () => {
      while (queue.length && !stopped()) {
        const sc = queue.shift();
        try {
          if (azure) {
            while (Date.now() < last + 3200 && !stopped()) await new Promise((r) => setTimeout(r, 100));
            checkStop();
            last = Date.now();
          }
          await voiceFor(sc);
        } catch (e) {
          if (e instanceof Stopped || stopped()) return;
          failed++;
          alertStatus("voice-status", e.message);
          if (e.status === 401 || e.status === 503) { queue.length = 0; return; }
        }
        done++;
        $("voice-bar").style.width = `${(done / pending.length) * 100}%`;
        setStatus("voice-status", `Generando voz… ${done} de ${pending.length}`);
      }
    };
    await Promise.all(azure ? [worker()] : [worker(), worker()]);
    await saveProject(project);

    renderScript();
    if (stopped()) return alertStatus("voice-status", `Detenido. ${done - failed} de ${pending.length} escenas quedaron con voz.`);
    if (!failed) setStatus("voice-status", "Voz lista.");
    else alertStatus("voice-status", `${$("voice-status").textContent} — La voz IA no funcionó. Usa 🎙 grabar, 📁 subir audio o “Completar con solo texto”.`);
    if (!$("card-preview").hidden) await preparePreview();
  });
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
function preparePreview() {
  if (timeline && mixed && player) return Promise.resolve(true);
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
    const music = await musicBuffer(musicMode(), tl.total);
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
      // 429: límite por minuto (Microsoft gratis): espera y vuelve a intentar hasta 5 veces.
      if (e instanceof Stopped || stopped()) throw new Stopped();
      if (e.status === 429 && i < 5) {
        setStatus("voice-status", `Microsoft pidió una pausa (límite gratuito por minuto). Reintentando en 20 s…`);
        for (let w = 0; w < 80 && !stopped(); w++) await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (i >= tries || e.status === 401 || e.status === 400 || e.status === 422 || e.status === 429) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}
// ── Trabajo en curso y botón "■ Detener" ───────────────────────────
let jobAbort = null, autoRunning = false, autoStop = false;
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
