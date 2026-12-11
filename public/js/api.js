// Llamadas a las funciones de Netlify. La contraseña de la app viaja en una cabecera.
const KEY = "fv-password";
export const getPassword = () => localStorage.getItem(KEY) ?? "";
export const setPassword = (p) => localStorage.setItem(KEY, p);

async function call(path, body, { asBlob = false, method = "POST" } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { "x-app-password": getPassword(), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Sin conexión con el servidor.");
  }
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    const err = new Error(j?.error ?? `Error del servidor (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return asBlob ? res.blob() : res.json();
}

export const getConfig = () => call("/api/config", null, { method: "GET" });
export const makeOutline = (argument, minutes, channel) => call("/api/outline", { argument, minutes, channel });
export const makeSection = (argument, outline, index, minutes) => call("/api/section", { argument, outline, index, minutes });
export const makeVoice = (text, voice, instructions, deep) => call("/api/tts", { text, voice, instructions, deep }, { asBlob: true });
export const readPdf = (payload) => call("/api/pdf", payload);
export const makeShort = (payload) => call("/api/short", payload);
export const imageQueries = (title, scenes) => call("/api/image-queries", { title, scenes });
