// SAM VOICE STUDIO — pantalla: guion → voz → emoción → velocidad/pausas → narración → MP3/WAV.
import { decode } from "./audio.js";
import { MUSIC_PRESETS } from "./music.js";
import { spanishBrowserVoices, startCapture, supported, systemAudioPossible } from "./browservoice.js";
import {
  EMOTIONS, VOICE_PRESETS, cleanTake, encodeMp3, encodeStereoWav, planScript, prepareMusic,
  presetById, renderNarration, speechCount, speechOpts, styleRecording, voiceSettings,
} from "./voicestudio.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const KEY = "sam-voice-studio";
const MAX_TEXT = 20000;
const SAMPLE = "Desde los griegos, la filosofía comienza con el *asombro*. Y quizá, todavía hoy, pensar sea aprender a mirar de nuevo.";
const SILENT_MSG = "La grabación quedó en silencio. Revisa: 1) que elegiste “Toda la pantalla” y activaste “Compartir también el audio del sistema”; 2) que el volumen de la computadora esté encendido.";

let voices = [];
let abort = null;
let result = null; // { voice: AudioBuffer, name }
let musicCache = { id: null, buf: null };
let url = null;

const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
function status(text, error = false) {
  $("vs-status").textContent = text;
  $("vs-status").classList.toggle("error", error);
}
function bar(f) { $("vs-bar").style.width = `${Math.round(f * 100)}%`; }

function saveSettings() {
  const s = {};
  for (const id of ["vs-voice", "vs-emotion", "vs-speed", "vs-pauses", "vs-music", "vs-music-vol", "vs-base"]) s[id] = $(id).value;
  for (const id of ["vs-auto-pauses", "vs-emphasis", "vs-breaths", "vs-variable"]) s[id] = $(id).checked;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}
function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
  for (const [id, v] of Object.entries(s)) {
    const el = $(id);
    if (!el || id === "vs-base") continue;
    if (el.type === "checkbox") el.checked = !!v;
    else if ([...(el.options ?? [])].length ? [...el.options].some((o) => o.value === v) : true) el.value = v;
  }
  return s;
}

function labels() {
  const sp = Number($("vs-speed").value), pa = Number($("vs-pauses").value);
  $("vs-speed-label").textContent = sp < 0.97 ? `más lenta (${Math.round(sp * 100)} %)` : sp > 1.03 ? `más rápida (${Math.round(sp * 100)} %)` : "normal";
  $("vs-pauses-label").textContent = pa < 0.9 ? "cortas" : pa > 1.4 ? "muy largas" : pa > 1.1 ? "largas" : "normales";
  $("vs-vol-label").textContent = `${Math.round(Number($("vs-music-vol").value) * 100)} %`;
  $("vs-voice-desc").textContent = presetById($("vs-voice").value).desc;
  const n = $("vs-text").value.length;
  $("vs-count").textContent = `${n.toLocaleString("es-MX")} / ${MAX_TEXT.toLocaleString("es-MX")} caracteres`;
}

function currentSettings() {
  return voiceSettings($("vs-voice").value, $("vs-emotion").value, Number($("vs-speed").value));
}
function planOptions(settings) {
  return {
    pauses: Number($("vs-pauses").value),
    pauseMul: settings.pause,
    autoPauses: $("vs-auto-pauses").checked,
    emphasis: $("vs-emphasis").checked,
    breaths: $("vs-breaths").checked,
    variable: $("vs-variable").checked,
  };
}
const baseVoice = () => voices.find((v) => v.id === $("vs-base").value)?.voice ?? voices[0]?.voice ?? null;

async function fillBaseVoices(saved) {
  if (!supported()) {
    $("vs-base").innerHTML = `<option value="">Este navegador no tiene voces</option>`;
    return;
  }
  voices = await spanishBrowserVoices();
  $("vs-base").innerHTML = voices.length
    ? voices.map((v) => `<option value="${esc(v.id)}">${esc(v.name)} (${esc(v.lang)})${/^google español$/i.test(v.name.trim()) ? " — predeterminada" : ""}</option>`).join("")
    : `<option value="">No hay voces en español (usa Chrome o Edge)</option>`;
  if (saved && voices.some((v) => v.id === saved)) $("vs-base").value = saved;
}

function setGenerating(on) {
  const g = $("vs-generate");
  g.textContent = on ? "■ Detener" : "GENERAR NARRACIÓN";
  g.classList.toggle("danger", on);
  for (const id of ["vs-try", "vs-file", "vs-from-project", "vs-back", "vs-mp3"]) $(id).disabled = on;
  $("vs-wav").classList.toggle("disabled", on);
}

/** Graba cada frase con la voz base y arma la narración con el estilo. */
async function narrate(text, { preview = false } = {}) {
  const settings = currentSettings();
  const plan = planScript(text, planOptions(settings));
  const total = speechCount(plan);
  if (!total) throw new Error("El guion no tiene texto para narrar.");
  const voice = baseVoice();
  if (!voice) throw new Error("No hay voces en español en este navegador. Abre la app en Google Chrome o Microsoft Edge.");
  if (!systemAudioPossible()) throw new Error("En Mac o Linux el navegador no puede grabar el audio del sistema. Graba tu voz con cualquier grabadora y usa “🎙 Dar estilo a una grabación mía”.");
  abort = new AbortController();
  setGenerating(true);
  let cap, done = 0, stoppedEarly = false;
  try {
    status("En el cuadro que se abre: elige “Toda la pantalla”, activa “Compartir también el audio del sistema” y da “Compartir”.");
    cap = await startCapture();
    for (const seg of plan) {
      if (seg.type !== "speech") continue;
      if (abort.signal.aborted) { stoppedEarly = true; break; }
      if (!cap.active()) { stoppedEarly = true; break; }
      status(`${preview ? "Probando" : "Grabando"} frase ${done + 1} de ${total}… (no hagas otros sonidos)`);
      const rec = await cap.record(seg.text, voice, 0.9, speechOpts(settings, seg.mul));
      if (abort.signal.aborted) { stoppedEarly = true; break; }
      seg.take = await cleanTake(rec, SILENT_MSG);
      done++;
      bar((done / total) * 0.9);
    }
  } finally {
    cap?.stop();
    try { speechSynthesis.cancel(); } catch {}
  }
  if (!done) throw new Error(stoppedEarly ? "Detenido. No se alcanzó a grabar ninguna frase." : SILENT_MSG);
  status(`Dando estilo “${presetById($("vs-voice").value).name}”…`);
  const out = await renderNarration(plan, settings);
  bar(1);
  return { voice: out, done, total, stoppedEarly };
}

async function musicBuffer(seconds) {
  const id = $("vs-music").value;
  if (!id || id === "none") return null;
  if (musicCache.id !== id) musicCache = { id, buf: await prepareMusic(id, Math.max(96, seconds)) };
  return musicCache.buf;
}

/** Mezcla voz + música en WAV y la deja lista para escuchar. */
async function showResult(voice, name) {
  result = { voice, name };
  const music = await musicBuffer(voice.duration);
  const wav = encodeStereoWav(voice, music, Number($("vs-music-vol").value));
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(wav);
  result.wav = wav;
  $("vs-audio").src = url;
  $("vs-wav").href = url;
  $("vs-wav").download = `${name}.wav`;
  $("vs-result").hidden = false;
  $("vs-info").textContent = `Duración ${fmt(voice.duration)} · ${presetById($("vs-voice").value).name.replace(/^🎙️\s*/, "")}${music ? " · con música" : ""}`;
}

function download(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const fileBase = () => `narracion-sam-${$("vs-voice").value}-${$("vs-emotion").value}`;

export function initStudio({ getProjectText, show, hide }) {
  $("vs-voice").innerHTML = VOICE_PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
  $("vs-voice").value = "filosofica";
  $("vs-emotion").innerHTML = EMOTIONS.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join("");
  $("vs-music").innerHTML = `<option value="none">Sin música</option>` + MUSIC_PRESETS.map((m) => `<option value="${m.id}">🎹 ${esc(m.name)}</option>`).join("");
  const saved = loadSettings();
  labels();
  let voicesLoaded = false;

  $("btn-studio").addEventListener("click", async () => {
    show();
    if (!voicesLoaded) { voicesLoaded = true; await fillBaseVoices(saved["vs-base"]); }
  });
  $("vs-back").addEventListener("click", () => {
    $("vs-audio").pause();
    hide();
  });

  document.querySelectorAll("#view-studio select, #view-studio input[type=range], #view-studio input[type=checkbox]").forEach((el) =>
    el.addEventListener("input", () => { labels(); saveSettings(); }),
  );
  $("vs-text").addEventListener("input", labels);
  // Cambiar la música o su volumen vuelve a mezclar sin volver a grabar.
  let remixT;
  for (const id of ["vs-music", "vs-music-vol"]) {
    $(id).addEventListener("change", () => {
      if (!result || abort) return;
      clearTimeout(remixT);
      remixT = setTimeout(async () => {
        status("Mezclando de nuevo con la música…");
        await showResult(result.voice, result.name);
        status("Listo. Escucha la nueva mezcla.");
      }, 150);
    });
  }

  $("vs-from-project").addEventListener("click", () => {
    const t = getProjectText();
    if (!t) return status("Abre un video con guion en “Mis videos” (o pega tu texto aquí).", true);
    $("vs-text").value = t.slice(0, MAX_TEXT);
    labels();
    status(t.length > MAX_TEXT ? `Se copió el guion (recortado a ${MAX_TEXT.toLocaleString("es-MX")} caracteres).` : "Se copió el guion del video abierto.");
  });

  async function run(text, preview) {
    try {
      bar(0);
      const r = await narrate(text, { preview });
      await showResult(r.voice, fileBase());
      if (preview) {
        $("vs-audio").play().catch(() => {});
        status("Así suena el estilo. Si te gusta, da clic en GENERAR NARRACIÓN.");
      } else if (r.stoppedEarly) status(`⏹ Detenido. Se conservaron ${r.done} de ${r.total} frases: puedes escucharlas y descargarlas.`);
      else status(`✓ Narración lista (${r.done} frases). Escúchala y descárgala en MP3 o WAV.`);
    } catch (e) {
      status(String(e.message).startsWith("Detenido.") ? `⏹ ${e.message}` : e.message, !String(e.message).startsWith("Detenido."));
    } finally {
      abort = null;
      setGenerating(false);
    }
  }

  $("vs-generate").addEventListener("click", () => {
    if (abort) {
      abort.abort();
      try { speechSynthesis.cancel(); } catch {}
      $("vs-generate").textContent = "Deteniendo…";
      return;
    }
    const text = $("vs-text").value.trim();
    if (text.length < 3) return status("Pega primero tu guion.", true);
    run(text, false);
  });
  $("vs-try").addEventListener("click", () => {
    if (abort) return;
    const first = $("vs-text").value.trim().match(/^[\s\S]{0,260}?[.!?…](\s|$)/)?.[0] ?? "";
    run(first.trim().length > 15 ? first.trim() : SAMPLE, true);
  });

  $("vs-file").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || abort) return;
    if (f.size > 200 * 1024 * 1024) return status("El audio supera 200 MB.", true);
    try {
      setGenerating(true);
      abort = new AbortController();
      bar(0.2);
      status(`Dando estilo a “${f.name}”…`);
      const buf = await decode(f);
      // En una grabación propia no se cambia el tono (cambiaría también la velocidad):
      // se aplican ecualización, compresión, sala y nivel del estilo.
      const out = await styleRecording(buf, { ...currentSettings(), shift: 1 });
      bar(1);
      await showResult(out, `${fileBase()}-mi-voz`);
      status("✓ Tu grabación quedó con el estilo elegido. Escúchala y descárgala.");
    } catch (err) {
      status(`No se pudo leer el audio (${err.message}). Prueba con MP3, WAV o M4A.`, true);
    } finally {
      abort = null;
      setGenerating(false);
    }
  });

  $("vs-play").addEventListener("click", () => {
    const a = $("vs-audio");
    if (a.paused) a.play().catch(() => {}); else a.pause();
  });
  $("vs-audio").addEventListener("play", () => ($("vs-play").textContent = "❚❚ Pausa"));
  $("vs-audio").addEventListener("pause", () => ($("vs-play").textContent = "▶ Escuchar"));
  $("vs-wav").addEventListener("click", (e) => { if (!result || abort) e.preventDefault(); });
  $("vs-mp3").addEventListener("click", async () => {
    if (!result || abort) return;
    abort = new AbortController();
    setGenerating(true);
    try {
      status("Preparando el MP3…");
      const music = await musicBuffer(result.voice.duration);
      const mp3 = await encodeMp3(result.voice, music, Number($("vs-music-vol").value), {
        signal: abort.signal,
        onProgress: (f) => { bar(f); status(`Creando MP3… ${Math.round(f * 100)} %`); },
      });
      download(mp3, `${result.name}.mp3`);
      status(`✓ MP3 descargado (${(mp3.size / 1048576).toFixed(1)} MB).`);
    } catch (e) {
      status(e.name === "AbortError" ? "⏹ Se detuvo la creación del MP3." : e.message, e.name !== "AbortError");
    } finally {
      abort = null;
      setGenerating(false);
    }
  });
}
