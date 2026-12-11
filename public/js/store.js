// Proyectos guardados en el navegador (IndexedDB), incluido el audio de cada escena.
const DB = "filovideo", STORE = "projects", ASSETS = "assets";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      // Intro y despedida del canal: se guardan una vez y sirven para todos los videos.
      if (!db.objectStoreNames.contains(ASSETS)) db.createObjectStore(ASSETS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(mode, fn, store = STORE) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
  });
}
export const listProjects = async () => ((await tx("readonly", (s) => s.getAll())) ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
export const getProject = (id) => tx("readonly", (s) => s.get(id));
export const saveProject = (p) => tx("readwrite", (s) => s.put({ ...p, updatedAt: Date.now() }));
export const deleteProject = (id) => tx("readwrite", (s) => s.delete(id));
export const getAsset = (key) => tx("readonly", (s) => s.get(key), ASSETS);
export const setAsset = (key, value) => tx("readwrite", (s) => s.put(value, key), ASSETS);
export const deleteAsset = (key) => tx("readwrite", (s) => s.delete(key), ASSETS);
