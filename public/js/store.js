// Proyectos guardados en el navegador (IndexedDB), incluido el audio de cada escena.
const DB = "filovideo", STORE = "projects";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
  });
}
export const listProjects = async () => ((await tx("readonly", (s) => s.getAll())) ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
export const getProject = (id) => tx("readonly", (s) => s.get(id));
export const saveProject = (p) => tx("readwrite", (s) => s.put({ ...p, updatedAt: Date.now() }));
export const deleteProject = (id) => tx("readwrite", (s) => s.delete(id));
