import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
const root = process.argv[2], port = Number(process.argv[3] ?? 4173);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".mp3": "audio/mpeg" };
createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.join(root, p === "/" ? "index.html" : p);
  try { const b = await readFile(file); res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end("no"); }
}).listen(port, () => console.log("listening", port));
