// Imágenes libres de Wikimedia Commons (el banco de imágenes de Wikipedia). Sin claves:
// la búsqueda y la descarga se hacen desde el navegador (Wikimedia permite CORS con origin=*).
// Solo se aceptan licencias que permiten reutilizar con crédito: dominio público, CC0, CC BY y CC BY-SA.

const API = "https://commons.wikimedia.org/w/api.php";
const THUMB_WIDTH = 1280; // tamaño estándar de miniatura de Wikimedia

const FREE = /public domain|^pd\b|^pd-|cc0|cc[ -]by(-sa)?([ -][\d.]+)?$|cc[ -]by(-sa)?[ -][\d.]+/i;
const NOT_FREE = /\bnc\b|non[- ]?commercial|\bnd\b|no[- ]?deriv|fair use|non-free/i;

const stripHtml = (h) => String(h ?? "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

export function isFreeLicense(name) {
  const n = String(name ?? "").trim();
  return !!n && FREE.test(n) && !NOT_FREE.test(n);
}

/** Convierte una página de la API en un candidato utilizable (o null). */
export function toCandidate(page) {
  const ii = page?.imageinfo?.[0];
  if (!ii?.thumburl || !/^image\/(jpeg|png|webp)$/.test(ii.mime ?? "")) return null;
  const meta = ii.extmetadata ?? {};
  const license = stripHtml(meta.LicenseShortName?.value);
  if (!isFreeLicense(license)) return null;
  if ((ii.width ?? 0) < 700 || (ii.height ?? 0) < 400) return null;
  const author = stripHtml(meta.Artist?.value).slice(0, 80) || "Autor desconocido";
  return {
    thumb: ii.thumburl,
    width: ii.thumbwidth ?? ii.width,
    height: ii.thumbheight ?? ii.height,
    title: String(page.title ?? "").replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, ""),
    author,
    license,
    page: ii.descriptionurl ?? "",
  };
}

/** Busca imágenes libres. `portrait` favorece imágenes verticales (shorts). */
export async function searchImages(query, { portrait = false, limit = 20, signal } = {}) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: `filetype:bitmap ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(limit),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: String(THUMB_WIDTH),
    iiextmetadatafilter: "LicenseShortName|Artist",
  });
  let res;
  try {
    res = await fetch(`${API}?${params}`, { signal });
  } catch {
    throw new Error("No se pudo conectar con Wikimedia Commons. Revisa tu internet.");
  }
  if (!res.ok) throw new Error(`Wikimedia Commons respondió con error (${res.status}).`);
  const data = await res.json();
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const list = pages.map(toCandidate).filter(Boolean);
  // Primero las que encajan con la forma del video.
  const fits = (c) => (portrait ? c.height >= c.width * 0.9 : c.width >= c.height * 1.1);
  return [...list.filter(fits), ...list.filter((c) => !fits(c))];
}

export async function downloadImage(c) {
  let res;
  try {
    res = await fetch(c.thumb);
  } catch {
    throw new Error("No se pudo descargar la imagen.");
  }
  if (!res.ok) throw new Error(`No se pudo descargar la imagen (${res.status}).`);
  return res.blob();
}

/** Texto de crédito que piden las licencias CC BY / BY-SA. */
export const creditLine = (c) => (c ? `${c.title} — ${c.author} · ${c.license} · Wikimedia Commons` : "");
export const shortCredit = (c) => (c ? `${c.author.slice(0, 40)} · ${c.license} · Wikimedia Commons` : "");
