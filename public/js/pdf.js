// Lectura de PDF en el navegador con pdf.js (Mozilla). Si el PDF no tiene texto
// (escaneado) o pdf.js no carga, se manda el archivo a Claude para que lo lea.
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
export const MAX_PDF_BYTES = 40 * 1024 * 1024;
export const MAX_SCANNED_BYTES = 4 * 1024 * 1024;

let lib;
async function pdfjs() {
  if (!lib) {
    lib = await import(PDFJS);
    lib.GlobalWorkerOptions.workerSrc = WORKER;
  }
  return lib;
}

/** Texto del PDF, o null si no se pudo leer o casi no tiene texto (escaneado). */
export async function extractText(file, onPage) {
  let doc;
  try {
    const { getDocument } = await pdfjs();
    doc = await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (e) {
    if (e?.name === "PasswordException") throw new Error(`“${file.name}” tiene contraseña. Quítasela y vuelve a subirlo.`);
    return null;
  }
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    pages.push(tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("").replace(/[ \t]+/g, " ").trim());
    onPage?.(i, doc.numPages);
  }
  await doc.destroy();
  const text = pages.filter(Boolean).join("\n\n");
  // Menos de ~40 caracteres por página suele ser un escaneo sin capa de texto.
  return text.replace(/\s/g, "").length < 40 * doc.numPages ? null : text;
}

export function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(new Error(`No se pudo leer “${file.name}”.`));
    r.readAsDataURL(file);
  });
}
