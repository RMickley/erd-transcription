// Eigenständiger Node-Server (Konzept 9.2). Kein Vite-Plugin, kein Python,
// keine Verbindung nach außen. Statische Auslieferung des Bündels plus die
// /api-Routen.

import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PORT, HOST, DATA_DIR, OUT_DIR, USERS } from "./config.js";
import { sendJson, sendText, serveStatic, sendFile } from "./http.js";
import { ensureOutDirs } from "./store.js";
import { routes } from "./routes.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Erst das gebaute Frontend-Bündel, sonst die Platzhalterseite aus public/.
const WEB_ROOT = process.env.WEB_ROOT || path.resolve(HERE, "../web/dist");
const FALLBACK_ROOT = path.resolve(HERE, "../public");

async function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  // `sendBeacon` — womit der Browser den letzten Entwurf beim Zugehen des
  // Tabs noch loswird — kann keine eigenen Kopfzeilen setzen. Deshalb gilt
  // `?erfasser=` als Ersatz für `x-erfasser`. Sicherheitsrelevant ist das
  // nicht: der Kopf ist genauso ungeprüft, die Anmeldung ist eine
  // Namensauswahl ohne Passwort (Konzept 9.3).
  if (!req.headers["x-erfasser"] && url.searchParams.has("erfasser")) {
    req.headers["x-erfasser"] = url.searchParams.get("erfasser");
  }
  for (const [method, pattern, fn] of routes) {
    if (req.method !== method) continue;
    const m = pattern.exec(url.pathname);
    if (!m) continue;
    try {
      await fn(req, res, { m, url });
    } catch (ex) {
      if (!res.headersSent) sendJson(res, 500, { error: ex.message });
      else res.end();
    }
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/img/")) {
    sendJson(res, 404, { error: "unbekannte Route" });
    return;
  }
  // core/ läuft unverändert im Browser (es ist genau dafür React-frei
  // gehalten) und wird deshalb direkt ausgeliefert statt gebündelt: kein
  // Bauschritt, keine zweite Kopie derselben Logik. Das Muster lässt nur
  // flache Dateinamen zu, damit hier kein Pfad nach draußen führt.
  if (/^\/core\/[a-z]+\.js$/.test(url.pathname)) {
    sendFile(res, path.resolve(HERE, "..", url.pathname.slice(1)), "text/javascript; charset=utf-8");
    return;
  }
  if (serveStatic(WEB_ROOT, url.pathname, res)) return;
  if (serveStatic(FALLBACK_ROOT, url.pathname, res)) return;
  sendText(res, 404, "nicht gefunden");
}

await ensureOutDirs();

http.createServer(handle).listen(PORT, HOST, () => {
  console.log(`ERD-Erfassung auf http://${HOST}:${PORT}`);
  console.log(`  DATA_DIR ${DATA_DIR} (read-only)`);
  console.log(`  OUT_DIR  ${OUT_DIR}`);
  console.log(`  Erfasser ${USERS.join(", ")}`);
});
