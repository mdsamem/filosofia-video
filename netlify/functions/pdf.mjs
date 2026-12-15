// POST /api/pdf — Claude lee el material en PDF y lo convierte en el argumento del video.
// El navegador manda el texto ya extraído; si el PDF es escaneado (sin texto), manda el PDF y Claude lo lee como documento.
import { AiError, checkAuth, claudeJson, fail, json, readJson } from "../lib/common.mjs";
import { buildPdfRequest, normalizePdfResult, PDF_RULES, pdfSchema } from "../lib/pdf.mjs";

export default async (req) => {
  if (req.method !== "POST") return fail(405, "Método no permitido.");
  const denied = checkAuth(req);
  if (denied) return denied;
  const built = buildPdfRequest(await readJson(req));
  if (built.error) return fail(400, built.error);
  try {
    const raw = await claudeJson({ system: PDF_RULES, user: built.content, schema: pdfSchema, maxTokens: 12000 });
    return json({ ...normalizePdfResult(raw), files: built.files });
  } catch (e) {
    return fail(e instanceof AiError ? e.status : 500, e.message || "Error inesperado.");
  }
};

export const config = { path: "/api/pdf" };
