// Dateizugriff. `/data` wird nur gelesen, `/out` nur geschrieben — die
// Trennung ist der ganze Sinn der beiden Volumes (Konzept 3).
//
// Der Benutzername ist ein Pfadsegment. Zwei Erfassungen derselben
// Einsendung liegen dadurch ohne Sonderlogik nebeneinander; das Werkzeug
// lädt grundsätzlich nur den eigenen Entwurf und zeigt fremde Ergebnisse
// nie an.

import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  DATA_DIR, OUT_DIR, STATE_DIR, INDEX_PATH, POINTS_PATH, PRESENCE_PATH,
  ANOMALY_PATH, RENAMES_PATH, SHOP_DIR, TASK_RE, ID_RE, USER_RE, PRESENCE_TTL_MS,
} from "./config.js";
import { leererBestand } from "../core/shop.js";

// ------------------------------------------------------------------ Pfade ---

export const validTask = (t) => typeof t === "string" && TASK_RE.test(t);
export const validId = (i) => typeof i === "string" && ID_RE.test(i);
export const validUser = (u) => typeof u === "string" && USER_RE.test(u);

export const referencePath = (task) => path.join(DATA_DIR, task, "reference.json");
export const imagePath = (task, id) => path.join(DATA_DIR, task, id, "submission.png");
export const outDir = (task, id, user) => path.join(OUT_DIR, task, id, user);
export const draftPath = (task, id, user) => path.join(outDir(task, id, user), "draft.json");
export const metaPath = (task, id, user) => path.join(outDir(task, id, user), "meta.json");
export const journalPath = (task, id, user) => path.join(outDir(task, id, user), "journal.jsonl");
export const profilePath = (user) => path.join(STATE_DIR, `profile.${user}.json`);

// --------------------------------------------------------------- Primitive ---

export async function readJsonOrNull(p) {
  if (!existsSync(p)) return null;
  try { return JSON.parse(await fs.readFile(p, "utf-8")); } catch { return null; }
}

export async function readTextOrNull(p) {
  if (!existsSync(p)) return null;
  try { return await fs.readFile(p, "utf-8"); } catch { return null; }
}

// Temp + rename: ein abgebrochener Prozess hinterlässt keine halbe Datei.
export async function writeAtomic(target, text) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp.${process.pid}.${Date.now()}`;
  await fs.writeFile(tmp, text, "utf-8");
  await fs.rename(tmp, target);
}

export const writeJsonAtomic = (target, payload) =>
  writeAtomic(target, JSON.stringify(payload, null, 2) + "\n");

export async function appendLine(target, line) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.appendFile(target, line + "\n", "utf-8");
}

export async function readJsonl(target) {
  const text = await readTextOrNull(target);
  if (!text) return [];
  return text.split("\n").map((l) => l.trim()).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

// ------------------------------------------------------------------ /data ---

export async function listTasks() {
  if (!existsSync(DATA_DIR)) return [];
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory() && validTask(e.name))
    .map((e) => e.name)
    .sort();
}

export async function listItems(task) {
  const dir = path.join(DATA_DIR, task);
  if (!existsSync(dir)) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory() && validId(e.name))
    .map((e) => e.name)
    .sort();
}

export const readReference = (task) => readJsonOrNull(referencePath(task));

// ------------------------------------------------------------------- /out ---

export async function readProfile(user) {
  return (await readJsonOrNull(profilePath(user))) || { user, deferred: {}, shop: {} };
}

export async function writeProfile(user, profile) {
  await writeJsonAtomic(profilePath(user), profile);
}

// Zustand einer Einsendung aus Sicht eines Erfassers (Konzept 6.5):
// offen · in Arbeit · zurückgestellt · abgeschlossen.
export async function itemState(task, id, user, profile) {
  const meta = await readJsonOrNull(metaPath(task, id, user));
  if (meta?.status === "abgeschlossen") {
    return { state: "abgeschlossen", meta };
  }
  const uid = `${task}/${id}`;
  if (profile?.deferred?.[uid]) return { state: "zurueckgestellt", meta };
  if (existsSync(draftPath(task, id, user))) return { state: "in_arbeit", meta };
  return { state: "offen", meta };
}

// Warteschlange. Zurückgestellte Einsendungen wandern ans Ende (Konzept 6.5).
export async function buildQueue(user) {
  const profile = await readProfile(user);
  const tasks = await listTasks();
  const items = [];
  for (const task of tasks) {
    const hasRef = existsSync(referencePath(task));
    for (const id of await listItems(task)) {
      const { state, meta } = await itemState(task, id, user, profile);
      items.push({
        uid: `${task}/${id}`, task, id, state,
        has_reference: hasRef,
        has_image: existsSync(imagePath(task, id)),
        deferred_reason: profile.deferred?.[`${task}/${id}`]?.grund || null,
        erfasst_am: meta?.erfasst_am || null,
        verifiziert: meta?.verifiziert ?? null,
      });
    }
  }
  const rank = { offen: 0, in_arbeit: 0, abgeschlossen: 1, zurueckgestellt: 2 };
  items.sort((a, b) => (rank[a.state] - rank[b.state]) || a.uid.localeCompare(b.uid, "en"));
  return items;
}

// Alle abgeschlossenen Diffs EINES Erfassers zu einer Aufgabe. Bewusst nur
// die eigenen (Konzept 6.4: "Schnellergänzung aus dem eigenen Bestand"):
// zöge die Auszählung auch fremde Erfassungen heran, wäre die Zweiterfassung
// nicht mehr unbeeinflusst — und genau deren Unabhängigkeit ist der Grund,
// warum der Benutzername überhaupt ein Pfadsegment ist (Konzept 3).
export async function readOwnDiffs(task, user) {
  const dir = path.join(OUT_DIR, task);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !validId(e.name)) continue;
    const diff = await readJsonOrNull(path.join(dir, e.name, user, "diff.json"));
    if (diff) out.push({ id: e.name, diff });
  }
  return out;
}

// index.json — alle Einsendungen, wer sie erfasst hat, Status, Dauer.
// Wird bei jedem Abschluss mitgeschrieben, damit die Auswertung möglich ist,
// ohne den Baum zu durchlaufen (Konzept 4.5).
export async function updateIndex(uid, user, entry) {
  const index = (await readJsonOrNull(INDEX_PATH)) || { schema: "erfassung.index.v1", items: {} };
  const forUid = index.items[uid] || {};
  // Zusammenführen, nicht ersetzen: der Rückfluss aus der Verifikation
  // (Konzept 8.4) schickt nur `verifiziert` mit und hat vorher `ops` und
  // `unsicher` aus dem Eintrag geworfen — womit die Vitrine nach der
  // Verifikation weniger wusste als davor.
  forUid[user] = { ...(forUid[user] || {}), ...entry };
  index.items[uid] = forUid;
  index.aktualisiert = new Date().toISOString();
  await writeJsonAtomic(INDEX_PATH, index);
  return index;
}

// ------------------------------------------------------------- Anwesenheit ---

export async function touchPresence(user, uid) {
  const now = Date.now();
  const p = (await readJsonOrNull(PRESENCE_PATH)) || {};
  const prev = p[user];
  // `seit` bleibt stehen, solange derselbe Nutzer an derselben Einsendung
  // sitzt — die Übersicht zeigt "arbeitet seit 4 min an …", nicht "seit 0 s".
  p[user] = {
    uid,
    seit: prev && prev.uid === uid ? prev.seit : new Date(now).toISOString(),
    zuletzt: new Date(now).toISOString(),
  };
  await writeJsonAtomic(PRESENCE_PATH, p);
}

export async function readPresence() {
  const p = (await readJsonOrNull(PRESENCE_PATH)) || {};
  const now = Date.now();
  return Object.entries(p)
    .filter(([, v]) => now - new Date(v.zuletzt).getTime() < PRESENCE_TTL_MS)
    .map(([user, v]) => ({
      user, uid: v.uid,
      seit_min: Math.max(0, Math.round((now - new Date(v.seit).getTime()) / 60000)),
    }));
}

// ------------------------------------------------------------------ Punkte ---

export const readLedger = () => readJsonl(POINTS_PATH);
export const appendLedger = (line) => appendLine(POINTS_PATH, line);

// ---------------------------------------------------------- Shop-Bestand ---
// NUR LESEN. Geschrieben wird diese Datei allein vom Shop-Dienst
// (Konzept 8.2, 9.1); die Erfassung braucht daraus einzig, was jemand
// trägt — Avatar, Konfettivariante, Stift, Titel.
//
// Fehlt die Datei oder das ganze Verzeichnis, trägt der Nutzer eben die
// Standardausstattung. Das ist der Fall "Shop läuft nicht" und darf die
// Erfassung nicht aufhalten: sie liest hier, statt zu fragen, und merkt
// deshalb gar nicht, ob der Dienst überhaupt läuft.
export const shopBestandPath = (user) => path.join(SHOP_DIR, `bestand.${user}.json`);

export async function readShopBestand(user) {
  return (await readJsonOrNull(shopBestandPath(user))) || leererBestand(user);
}

export const readIndex = () => readJsonOrNull(INDEX_PATH);

// ------------------------------------------------------ Umbenennungen ---
// Eigene Spur neben dem Punkteprotokoll: Musterlösungswort -> Studentenwort.
// Wächst über alle Einsendungen hinweg zu einer Sammlung von
// Bezeichnervarianten; wird nur angehängt, nie umgeschrieben.

export const readRenames = () => readJsonl(RENAMES_PATH);
export const appendRenames = async (entries) => {
  for (const e of entries || []) await appendLine(RENAMES_PATH, JSON.stringify(e));
};

// Stumme Notbremse (Konzept 9.2): der Server prüft beim Schreiben nur die
// Grundform und protokolliert Auffälligkeiten, ohne den Erfasser zu
// behelligen. Keine inhaltliche Prüfung.
export async function checkShape(uid, user, wire) {
  const problems = [];
  if (!wire || typeof wire !== "object") problems.push("kein Objekt");
  if (!Array.isArray(wire?.nodes)) problems.push("nodes fehlt");
  if (!Array.isArray(wire?.edges)) problems.push("edges fehlt");
  if (Array.isArray(wire?.nodes) && Array.isArray(wire?.edges)) {
    const ids = new Set(wire.nodes.map((n) => n?.id));
    for (const e of wire.edges) {
      for (const ep of e?.endpoints || []) {
        if (!ids.has(ep?.id)) problems.push(`Kante ins Leere: ${ep?.id}`);
      }
    }
  }
  if (problems.length) {
    await appendLine(ANOMALY_PATH, JSON.stringify({
      t: new Date().toISOString(), uid, user, problems: problems.slice(0, 10),
    }));
  }
  return problems;
}

export async function ensureOutDirs() {
  await fs.mkdir(STATE_DIR, { recursive: true });
}
