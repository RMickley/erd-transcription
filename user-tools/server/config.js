// Konfiguration. Alles über Umgebungsvariablen — es gibt keine
// settings.json an dritter Stelle (Konzept 2, 9.1). Die Eingabe ist
// read-only gemountet; das Werkzeug kann die Quelldaten prinzipiell nicht
// beschädigen.

import path from "node:path";

// Default: the shared data folder of the repo, read only.
export const DATA_DIR = path.resolve(process.env.DATA_DIR || "../data/fernuni");
export const OUT_DIR = path.resolve(process.env.OUT_DIR || "./out");
export const PORT = Number(process.env.PORT || 8080);
export const HOST = process.env.HOST || "0.0.0.0";

// Namensliste für die Anmeldung ohne Passwort (Konzept 9.3).
export const USERS = (process.env.ERFASSER || "max,anna")
  .split(",").map((s) => s.trim()).filter(Boolean);

// Der Bestand des Shops (Konzept 8.2, 9.1). Der Shop ist ein eigener
// Dienst; er liest `_state/points.jsonl` read-only und schreibt
// ausschließlich hierhin. Umgekehrt liest die Erfassung dieses
// Verzeichnis read-only, um zu wissen, was jemand trägt.
//
// Genau ein Schreiber je Datei, in beide Richtungen nur lesend: damit
// braucht es keine Sperren, und ein ausgefallener Shop macht diese Datei
// nur alt, nicht kaputt (design.md §5.3).
export const SHOP_DIR = path.resolve(process.env.SHOP_DIR || "./shop-data");
export const SHOP_URL = process.env.SHOP_URL || "";

export const STATE_DIR = path.join(OUT_DIR, "_state");
export const INDEX_PATH = path.join(OUT_DIR, "index.json");
export const POINTS_PATH = path.join(STATE_DIR, "points.jsonl");
export const PRESENCE_PATH = path.join(STATE_DIR, "presence.json");
export const ANOMALY_PATH = path.join(STATE_DIR, "anomalien.jsonl");
export const RENAMES_PATH = path.join(STATE_DIR, "umbenennungen.jsonl");

export const TASK_RE = /^[a-z][a-z0-9_-]*$/;
export const ID_RE = /^\d{3}$/;
export const USER_RE = /^[a-z][a-z0-9_-]{0,31}$/;

// Wie lange gilt jemand als "arbeitet gerade" (Konzept 9.3).
export const PRESENCE_TTL_MS = 10 * 60 * 1000;
