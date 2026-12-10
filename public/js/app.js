// Controlador de la app: proyectos, guion, voz, vista previa y exportación.
import { getConfig, getPassword, makeOutline, makeSection, makeVoice, setPassword } from "./api.js";
import { createPlayer, decode, mix } from "./audio.js";
import { exportMp4, supportsExport } from "./export.js";
import { drawFrame } from "./render.js";
import { deleteProject, getProject, listProjects, saveProject } from "./store.js";
import { buildTimeline, fmtTime } from "./timeline.js";

const $ = (id) => document.getElementById(id);
const WPM = 130;
const DEFAULT_INSTRUCTIONS =
  "Voz de un anciano sabio de unos 75 años: grave, ligeramente ronca y cálida, serena y segura. Habla despacio, con pausas reflexivas entre frases y al final de las preguntas, como un narrador de documentales de filosofía. Español latinoamericano neutro, pronunciación clara, sin sonar teatral.";
const VOICE_LABEL = { onyx: "Onyx (grave, recomendada)", cedar: "Cedar (natural, alta calidad)", ash: "Ash", echo: "Echo", fable: "Fable", sage: "Sage", ballad: "Ballad", verse: "Verse", marin: "Marin (alta calidad)", alloy: "Alloy", coral: "Coral", nova: "Nova", shimmer: "Shimmer" };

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
const allScenes = () => (project?.sections ?? []).flatMap((s) => s.scenes);

function newProject() {
  return { id: uid(), createdAt: Date.now(), updatedAt: Date.now(), argument: "", minutes: 10, channel: "", voice: config?.voices?.[0] ?? "onyx", instructions: DEFAULT_INSTRUCTIONS, title: "", outline: null, sections: [], music: null, musicName: "" };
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
  if (!config.tts) warn.push("Falta configurar la voz: OPENAI_API_KEY (o ELEVENLABS_API_KEY y ELEVENLABS_VOICE_ID) en Netlify.");
  if (config.ttsDeprecation) warn.push(config.ttsDeprecation);
  const support = await supportsExport();
  if (!support.ok) warn.push(support.reason);
  $("config-warning").hidden = !warn.length;
  $("config-warning").innerHTML = warn.map((w) => `<div>• ${esc(w)}</div>`).join("");
  fillVoices();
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
  const voices = config?.tts === "openai" ? config.voices : config?.tts === "elevenlabs" ? ["elevenlabs"] : [];
  $("in-voice").innerHTML = voices.length
    ? voices.map((v) => `<option value="${v}">${v === "elevenlabs" ? "Voz configurada en ElevenLabs" : esc(VOICE_LABEL[v] ?? v)}</option>`).join("")
    : `<option value="">(sin proveedor de voz)</option>`;
  $("in-instructions").disabled = config?.tts !== "openai";
}

// ── Proyectos ──────────────────────────────────────────────────────
async function refreshList() {
  const list = await listProjects();
  $("project-list").innerHTML = list.length
    ? list
        .map((p) => `<li><button class="open ${p.id === project?.id ? "active" : ""}" data-id="${p.id}" title="${esc(p.title || "Sin título")}">${esc(p.title || p.argument.slice(0, 40) || "Video nuevo")}</button><button class="btn tiny del" data-id="${p.id}" title="Eliminar">✕</button></li>`)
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
  } else await openProject(b.dataset.id);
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
  $("in-instructions").value = project.instructions || DEFAULT_INSTRUCTIONS;
  $("music-name").textContent = project.musicName ? `Música: ${project.musicName}` : "";
  $("in-title").value = project.title;
  $("download").innerHTML = "";
  renderScript();
  await refreshList();
}

const persist = debounce(() => project && saveProject(project).then(refreshList), 500);
for (const [id, key, num] of [["in-argument", "argument"], ["in-minutes", "minutes", true], ["in-channel", "channel"], ["in-voice", "voice"], ["in-instructions", "instructions"], ["in-title", "title"]]) {
  $(id).addEventListener("input", () => {
    if (!project) return;
    project[key] = num ? Number($(id).value) : $(id).value;
    if (key === "voice" || key === "instructions") markAllStale();
    if (key === "title" || key === "channel") invalidatePreview();
    persist();
  });
}
$("in-music").addEventListener("change", () => {
  const f = $("in-music").files?.[0];
  if (!f || !project) return;
  if (f.size > 20 * 1024 * 1024) return alertStatus("export-status", "La música supera 20 MB.");
  project.music = f;
  project.musicName = f.name;
  $("music-name").textContent = `Música: ${f.name}`;
  invalidatePreview();
  persist();
});

// ── Guion ──────────────────────────────────────────────────────────
$("btn-script").addEventListener("click", async () => {
  if (busy || !project) return;
  const argument = $("in-argument").value.trim();
  if (argument.length < 20) return alertStatus("script-status", "Escribe el argumento (al menos 20 caracteres).");
  if (allScenes().length && !confirmInline($("btn-script"))) return alertStatus("script-status", "Esto reemplaza el guion actual. Pulsa otra vez para confirmar.");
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
  $("card-voice").hidden = !allScenes().length;
  const root = $("sections");
  root.innerHTML = "";
  if (!has) return updateMeta();
  let n = 0;
  project.sections.forEach((sec, si) => {
    const el = document.createElement("div");
    el.className = "section";
    el.innerHTML = `<div class="section-head"><h3>${si + 1}. ${esc(sec.heading)}</h3>${project.outline ? `<button class="btn tiny" type="button">Reescribir sección</button>` : ""}</div>`;
    el.querySelector("button")?.addEventListener("click", () => regenerateSection(si));
    if (!sec.scenes.length) el.insertAdjacentHTML("beforeend", `<p class="muted small">Pendiente…</p>`);
    sec.scenes.forEach((sc, ci) => el.append(sceneEl(sc, ++n, si, ci)));
    root.append(el);
  });
  updateMeta();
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
  const refresh = () => {
    audioInfo.textContent = sc.audio ? `${sc.duration.toFixed(1)} s` : "sin voz";
    play.hidden = redo.hidden = !sc.audio;
    node.classList.toggle("stale", !sc.audio && allScenes().some((x) => x.audio));
  };
  refresh();
  key.addEventListener("input", () => { sc.onScreenText = key.value; invalidatePreview(); persist(); });
  mood.addEventListener("change", () => { sc.mood = mood.value; invalidatePreview(); persist(); });
  text.addEventListener("input", () => {
    sc.narration = text.value;
    if (sc.audio) { sc.audio = null; sc.duration = 0; refresh(); }
    invalidatePreview();
    updateMeta();
    persist();
  });
  play.addEventListener("click", async () => {
    const a = new Audio(URL.createObjectURL(sc.audio));
    a.play();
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
  const sc = allScenes();
  const w = sc.reduce((a, s) => a + words(s.narration), 0);
  const voiced = sc.filter((s) => s.audio);
  const real = voiced.reduce((a, s) => a + s.duration, 0);
  $("script-meta").textContent = sc.length ? `· ${sc.length} escenas · ${w} palabras · ≈ ${fmtTime((w / WPM) * 60)}${voiced.length === sc.length && sc.length ? ` (voz real: ${fmtTime(real)})` : ""}` : "";
  $("voice-status").textContent = sc.length ? `${voiced.length} de ${sc.length} escenas con voz.` : "";
  $("voice-bar").style.width = sc.length ? `${(voiced.length / sc.length) * 100}%` : "0";
  $("card-preview").hidden = !(sc.length && voiced.length === sc.length);
}

// ── Voz ────────────────────────────────────────────────────────────
async function voiceFor(sc) {
  const blob = await retry(() => makeVoice(sc.narration, project.voice, project.instructions));
  const buf = await decode(blob);
  sc.audio = blob;
  sc.duration = buf.duration;
  invalidatePreview();
}
function markAllStale() {
  // Cambiar voz o estilo no borra el audio existente; solo avisa.
  setStatus("voice-status", "Cambiaste la voz: usa ↻ en cada escena o “Regenerar toda la voz”.");
  $("btn-voice").textContent = "Regenerar toda la voz";
  $("btn-voice").dataset.all = "1";
}

$("btn-voice").addEventListener("click", async () => {
  if (busy || !project) return;
  const all = $("btn-voice").dataset.all === "1";
  const pending = allScenes().filter((s) => all || !s.audio);
  if (!pending.length) return setStatus("voice-status", "Todas las escenas ya tienen voz.");
  await withBusy(async () => {
    let done = 0, failed = 0;
    const queue = [...pending];
    const worker = async () => {
      while (queue.length) {
        const sc = queue.shift();
        try {
          await voiceFor(sc);
        } catch (e) {
          failed++;
          alertStatus("voice-status", e.message);
          if (e.status === 401 || e.status === 503) { queue.length = 0; return; }
        }
        done++;
        $("voice-bar").style.width = `${(done / pending.length) * 100}%`;
        setStatus("voice-status", `Generando voz… ${done} de ${pending.length}`);
      }
    };
    await Promise.all([worker(), worker()]);
    await saveProject(project);
    delete $("btn-voice").dataset.all;
    $("btn-voice").textContent = "Generar voz";
    renderScript();
    if (!failed) setStatus("voice-status", "Voz lista.");
    if (!$("card-preview").hidden) await preparePreview();
  });
});

// ── Vista previa ───────────────────────────────────────────────────
function invalidatePreview() {
  stopPreview();
  timeline = null;
  mixed = null;
}
async function preparePreview() {
  if (timeline && mixed) return true;
  const sc = allScenes();
  if (!sc.length || sc.some((s) => !s.audio)) return false;
  setStatus("export-status", "Preparando audio…");
  await document.fonts.ready;
  const voices = await Promise.all(sc.map((s) => decode(s.audio)));
  sc.forEach((s, i) => (s.duration = voices[i].duration));
  timeline = buildTimeline({ title: project.title || "Sin título", channel: project.channel || "Filosofía", scenes: sc });
  const music = project.music ? await decode(project.music).catch(() => null) : null;
  mixed = await mix(timeline, voices, music);
  player = createPlayer(mixed);
  $("time").textContent = `0:00 / ${fmtTime(timeline.total)}`;
  drawPreview(0);
  setStatus("export-status", "");
  return true;
}
function drawPreview(t) {
  const c = $("preview");
  drawFrame(c.getContext("2d"), c.width, c.height, timeline, t);
  $("seek").value = String(Math.round((t / timeline.total) * 1000));
  $("time").textContent = `${fmtTime(t)} / ${fmtTime(timeline.total)}`;
}
function loop() {
  if (!player?.playing) { $("btn-play").textContent = "▶"; return; }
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
  if (!(await preparePreview())) return;
  if (player.playing) { player.pause(); $("btn-play").textContent = "▶"; return; }
  const t = player.time() >= timeline.total - 0.05 ? 0 : player.time();
  await player.play(t);
  $("btn-play").textContent = "❚❚";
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
      const blob = await exportMp4({
        tl: timeline,
        audio: mixed,
        signal: exportAbort.signal,
        onProgress: (p) => {
          $("export-bar").style.width = `${p * 100}%`;
          const el = (performance.now() - t0) / 1000;
          const eta = p > 0.02 ? el / p - el : 0;
          setStatus("export-status", `Exportando… ${Math.round(p * 100)}%${eta ? ` · faltan ≈ ${fmtTime(eta)}` : ""}`);
        },
      });
      const name = `${slug(project.title || "video-filosofia")}.mp4`;
      const url = URL.createObjectURL(blob);
      $("download").innerHTML = `<a class="download" href="${url}" download="${esc(name)}">⬇ Descargar ${esc(name)} (${(blob.size / 1048576).toFixed(1)} MB)</a>`;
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
      if (i >= tries || e.status === 401 || e.status === 400 || e.status === 422) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}
async function withBusy(fn) {
  busy = true;
  document.querySelectorAll("button").forEach((b) => { if (b.id !== "btn-cancel") b.disabled = true; });
  try {
    await fn();
  } finally {
    busy = false;
    document.querySelectorAll("button").forEach((b) => (b.disabled = false));
  }
}
window.addEventListener("beforeunload", (e) => { if (busy) e.preventDefault(); });

boot();
