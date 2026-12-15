// Limpieza del texto que se pega desde otras páginas, PDF, Word, ChatGPT…: quita saltos y
// espacios de sobra para no tener que borrarlos a mano. Tus propios saltos (Enter) no se tocan.

export const PASTE_MODES = {
  clean: "Limpio: sin renglones vacíos; une las líneas cortadas",
  single: "Todo seguido en un solo párrafo",
  paragraphs: "Párrafos separados por una línea en blanco",
  raw: "Tal cual (sin limpiar)",
};

// Líneas que deben quedar en su propio renglón: etiquetas de producción y encabezados.
const OWN_LINE = /^(\[[^\]]+\]|ESCENA\s+\d+|[A-ZÁÉÍÓÚÑ_ ]{3,30}:|#{1,6}\s|[-*•·]\s|\d+[.)]\s)/;
const ENDS_SENTENCE = /[.!?…:;»”")\]]$/;

/** Limpia el texto pegado según el modo. */
export function cleanPasted(text, mode = "clean") {
  let t = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f\t]/g, " ") // espacios raros → espacio normal
    .replace(/[\u200b-\u200d\ufeff]/g, "") // caracteres invisibles
    .replace(/[\u2028\u2029]/g, "\n");
  if (mode === "raw") return t;
  const lines = t.split("\n").map((l) => l.replace(/ {2,}/g, " ").trim());
  if (mode === "single") return lines.filter(Boolean).join(" ").replace(/ {2,}/g, " ").replace(/\s+([.,;:!?…])/g, "$1").trim();

  // Párrafos: bloques separados por renglones vacíos; dentro de cada uno se unen las líneas
  // cortadas a la mitad de una frase (típico de PDF y páginas web).
  const paras = [];
  let cur = [];
  const flush = () => { if (cur.length) paras.push(cur); cur = []; };
  for (const l of lines) (l ? cur.push(l) : flush());
  flush();
  const joined = paras.map((p) => {
    const out = [];
    for (const l of p) {
      const prev = out.at(-1);
      if (prev !== undefined && !OWN_LINE.test(l) && !OWN_LINE.test(prev) && !ENDS_SENTENCE.test(prev)) out[out.length - 1] = `${prev} ${l}`;
      else out.push(l);
    }
    return out;
  });
  if (mode === "paragraphs") return joined.map((p) => p.join("\n")).join("\n\n").trim();
  // "clean": sin renglones vacíos. Frases sueltas seguidas se unen en un mismo párrafo;
  // las etiquetas y encabezados quedan en su propio renglón.
  const out = [];
  for (const p of joined) {
    p.forEach((l, k) => {
      const prev = out.at(-1);
      // Un párrafo corto sin punto final (p. ej. un título) se queda en su propio renglón.
      const titleBefore = k === 0 && prev !== undefined && !ENDS_SENTENCE.test(prev) && prev.length < 90;
      if (prev !== undefined && !titleBefore && !OWN_LINE.test(l) && !OWN_LINE.test(prev)) out[out.length - 1] = `${prev} ${l}`;
      else out.push(l);
    });
  }
  return out.join("\n").replace(/ {2,}/g, " ").trim();
}

/** Inserta texto en la posición del cursor (respeta el límite de caracteres; Ctrl+Z lo deshace). */
export function insertAtCursor(el, text) {
  const max = Number(el.getAttribute("maxlength")) || Infinity;
  const room = max - (el.value.length - (el.selectionEnd - el.selectionStart));
  const cut = text.length > room;
  const t = cut ? text.slice(0, Math.max(0, room)) : text;
  el.focus();
  // insertText conserva el "deshacer" del navegador; si no existe, se inserta directo.
  const ok = document.execCommand?.("insertText", false, t);
  if (!ok) {
    el.setRangeText(t, el.selectionStart, el.selectionEnd, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  return cut;
}

/** Limpia el texto pegado en los cuadros marcados con data-clean-paste. `getMode()` da el modo elegido. */
export function enableCleanPaste(getMode, onCleaned) {
  document.addEventListener("paste", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLTextAreaElement) || !el.hasAttribute("data-clean-paste")) return;
    const mode = getMode();
    if (mode === "raw") return;
    const text = e.clipboardData?.getData("text/plain");
    if (!text) return;
    const clean = cleanPasted(text, mode);
    if (clean === text) return;
    e.preventDefault();
    const cut = insertAtCursor(el, clean);
    onCleaned?.(el, { before: text, after: clean, cut });
  });
}

/** Qué se quitó (para el aviso): saltos de línea y espacios de sobra. */
export function savedSummary(before, after) {
  const nl = (t) => (String(t).match(/\n/g) ?? []).length;
  const sp = (t) => (String(t).match(/ {2,}|[\u00a0\t]/g) ?? []).length;
  const lines = nl(before) - nl(after), spaces = sp(before) - sp(after);
  const parts = [lines > 0 ? `${lines} salto${lines === 1 ? "" : "s"} de línea` : "", spaces > 0 ? `${spaces} espacio${spaces === 1 ? "" : "s"} de sobra` : ""].filter(Boolean);
  return parts.length ? `se quitaron ${parts.join(" y ")}` : "";
}
