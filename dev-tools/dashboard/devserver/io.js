import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { CACHE_PATH, DRAFT_DIR, FEHLERKLASSEN_PATH, NOTATION_PATH, NOTATION_SEED } from "./paths.js";

// FS-Helfer: atomare JSON-Writes, Draft-/Manifest-Pfade, Request-Body,
// Notations-/Fehlerklassen-Library, Overview-Cache-Invalidierung.

// Draft-Datei pro UID. <task>__<id>.json -- ein Underscore-Paar, damit der
// Dateiname keine Pfadtrenner enthaelt und auf jedem OS lebt.
export function draftPath(task, id) {
  return path.join(DRAFT_DIR, `${task}__${id}.json`);
}

// Atomare Schreib-Routine: temp + rename, damit ein abgebrochener Vite-Server
// nicht halbe JSON-Dateien in 06-jsoned hinterlaesst.
export async function writeJsonAtomic(target, payload) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = target + ".tmp." + process.pid + "." + Date.now();
  await fs.writeFile(tmp, JSON.stringify(payload, null, 2) + "\n", "utf-8");
  await fs.rename(tmp, target);
}

// Greenlit-Auto-Invalidierung nach Save: wenn der Reviewer eine der vier
// Inhalts-Dateien (submission/correction/additive/meta) ueberschreibt, wird
// der zugehoerige Stage-Manifest-Eintrag auf {status: "offen", greenlit_at:
// null} zurueckgesetzt -- der Abnick ist durch den Edit stale. Andere
// Manifest-Felder (ausschlusskriterien, verification, check_result, ...)
// bleiben unangetastet. Bewusst KEINE Kaskade: submission-Save invalidiert
// nur submission_check_manifest, NICHT correction/additive. Inkonsistente
// Greenlit-Kombinationen sind im Alltag tolerierbar (User-Wahl).
// final_greenlight_manifest.json wird NIEMALS auto-invalidiert -- der formale
// Abnick bleibt manuell.
export async function resetStageStatus(uid, manifestPath) {
  try {
    const manifest = (await readJsonOrNull(manifestPath)) || {};
    const prev = manifest[uid];
    if (!prev || typeof prev !== "object") return;
    if (prev.status === "offen" && prev.greenlit_at == null) return;
    manifest[uid] = { ...prev, status: "offen", greenlit_at: null };
    await writeJsonAtomic(manifestPath, manifest);
  } catch {
    /* Best-Effort: Reset darf den Save-Endpunkt nicht failen lassen. */
  }
}

// Cache-Invalidierung nach Save: das Overview liest pro UID aus
// overview_nx_cache.json -- ohne Eintrag fuehrt der naechste Scan zum
// frischen Befund. Fehler im Cache-Pfad sind nicht fatal.
export async function invalidateOverviewCacheFor(uid) {
  try {
    const cache = await readJsonOrNull(CACHE_PATH);
    if (!cache || typeof cache !== "object") return;
    let dirty = false;
    if (cache.items && Object.prototype.hasOwnProperty.call(cache.items, uid)) {
      delete cache.items[uid];
      dirty = true;
    }
    if (cache.entries && Object.prototype.hasOwnProperty.call(cache.entries, uid)) {
      delete cache.entries[uid];
      dirty = true;
    }
    if (dirty) await writeJsonAtomic(CACHE_PATH, cache);
  } catch {
    /* Cache ist Best-Effort */
  }
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

export function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

export async function readJsonOrNull(p) {
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(await fs.readFile(p, "utf-8"));
  } catch {
    return null;
  }
}

// Lib-Loader/Saver fuer Notationen und Fehlerklassen-Bausteine. Selbe Form
// wie im jsx-Server: Array von {label, text}; doppelte Labels werden beim
// Speichern entfernt, leere Labels verworfen. Beim Lesen fehlender Dateien
// liefern wir bei Notationen einen Seed, bei Fehlerklassen die leere Liste.
export async function loadNotations() {
  const data = await readJsonOrNull(NOTATION_PATH);
  if (!Array.isArray(data)) {
    return NOTATION_SEED.map((label) => ({ label, text: "" }));
  }
  const out = [];
  const seen = new Set();
  for (const n of data) {
    if (!n || typeof n !== "object") continue;
    const label = (n.label || "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, text: (n.text || "").trim() });
  }
  return out;
}

export async function saveNotations(input) {
  const cleaned = [];
  const seen = new Set();
  for (const n of Array.isArray(input) ? input : []) {
    const label = (n?.label || "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    cleaned.push({ label, text: (n?.text || "").trim() });
  }
  await writeJsonAtomic(NOTATION_PATH, cleaned);
  return cleaned;
}

export async function loadFehlerklassen() {
  const data = await readJsonOrNull(FEHLERKLASSEN_PATH);
  if (!Array.isArray(data)) return [];
  const out = [];
  const seen = new Set();
  for (const b of data) {
    if (!b || typeof b !== "object") continue;
    const label = (b.label || "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, text: (b.text || "").trim() });
  }
  return out;
}

export async function saveFehlerklassen(input) {
  const cleaned = [];
  const seen = new Set();
  for (const b of Array.isArray(input) ? input : []) {
    const label = (b?.label || "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    cleaned.push({ label, text: (b?.text || "").trim() });
  }
  await writeJsonAtomic(FEHLERKLASSEN_PATH, cleaned);
  return cleaned;
}
