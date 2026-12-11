// Imágenes libres: filtro de licencias de Wikimedia, candidatos y búsquedas de Claude (sin red).
import { test } from "node:test";
import assert from "node:assert/strict";
import { creditLine, isFreeLicense, toCandidate } from "../public/js/images.js";
import { imagePrompt, normalizeQueries } from "../netlify/lib/images.mjs";

test("licencias: solo dominio público, CC0, CC BY y CC BY-SA", () => {
  for (const ok of ["Public domain", "PD-old", "CC0", "CC BY 4.0", "CC BY-SA 3.0", "CC BY-SA 2.5", "CC BY 2.0"]) assert.ok(isFreeLicense(ok), ok);
  for (const no of ["CC BY-NC 2.0", "CC BY-ND 4.0", "CC BY-NC-SA 3.0", "Fair use", "", "Copyrighted"]) assert.ok(!isFreeLicense(no), no);
});

test("candidato: toma miniatura, autor sin HTML y descarta lo que no sirve", () => {
  const page = { title: "File:Spinoza portrait.jpg", imageinfo: [{ thumburl: "https://upload.wikimedia.org/t.jpg", thumbwidth: 1280, thumbheight: 1600, width: 2000, height: 2500, mime: "image/jpeg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Spinoza.jpg", extmetadata: { LicenseShortName: { value: "Public domain" }, Artist: { value: '<a href="x">Anónimo</a> (siglo XVII)' } } }] };
  const c = toCandidate(page);
  assert.equal(c.title, "Spinoza portrait");
  assert.equal(c.author, "Anónimo (siglo XVII)");
  assert.equal(creditLine(c), "Spinoza portrait — Anónimo (siglo XVII) · Public domain · Wikimedia Commons");
  assert.equal(toCandidate({ ...page, imageinfo: [{ ...page.imageinfo[0], extmetadata: { LicenseShortName: { value: "CC BY-NC 2.0" } } }] }), null);
  assert.equal(toCandidate({ ...page, imageinfo: [{ ...page.imageinfo[0], mime: "image/svg+xml" }] }), null);
  assert.equal(toCandidate({ ...page, imageinfo: [{ ...page.imageinfo[0], width: 300 }] }), null);
});

test("búsquedas de Claude: una por escena, limpias, con respaldo", () => {
  const scenes = [{ narration: "Spinoza…", onScreenText: "Conatus" }, { narration: "La piedra…", onScreenText: "Todo insiste" }];
  assert.match(imagePrompt({ title: "T", scenes }), /exactamente 2 búsquedas/);
  assert.deepEqual(normalizeQueries({ queries: ["Baruch Spinoza portrait!", ""] }, 2, scenes), ["Baruch Spinoza portrait", "Todo insiste"]);
});
