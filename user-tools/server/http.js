// HTTP-Kleinkram. `node:http` reicht, kein Framework nötig (Konzept 9.2).

import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

export function sendText(res, status, text, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "content-type": type });
  res.end(text);
}

export function readBody(req, limitBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limitBytes) { reject(new Error("Body zu groß")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

export async function readJsonBody(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  return JSON.parse(raw);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

// Statische Auslieferung des Bündels. Pfad-Traversal wird über
// `path.resolve` + Präfix-Prüfung ausgeschlossen.
export function serveStatic(root, urlPath, res) {
  const rel = decodeURIComponent(urlPath.replace(/^\/+/, "")) || "index.html";
  const full = path.resolve(root, rel);
  if (!full.startsWith(path.resolve(root))) { sendText(res, 403, "verboten"); return true; }
  let target = full;
  if (!existsSync(target) || statSync(target).isDirectory()) {
    target = path.join(root, "index.html");
    if (!existsSync(target)) return false;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream" });
  createReadStream(target).pipe(res);
  return true;
}

export function sendFile(res, full, type) {
  if (!existsSync(full)) { sendText(res, 404, "nicht gefunden"); return; }
  res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=3600" });
  createReadStream(full)
    .on("error", () => { try { res.destroy(); } catch { /* egal */ } })
    .pipe(res);
}
