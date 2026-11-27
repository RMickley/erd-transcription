// Der Shop als eigener Dienst (Konzept 8.2, 9.1).
//
// ENTKOPPLUNG, und zwar erzwungen statt versprochen:
//
//   * Er liest `points.jsonl` read-only und schreibt nie dorthin.
//   * Er schreibt ausschließlich `bestand.<user>.json` in sein eigenes
//     Verzeichnis. Genau ein Schreiber je Datei, in beide Richtungen nur
//     lesend — deshalb braucht es keine Sperre zwischen den Diensten.
//   * Er kennt vom übrigen Bestand drei Dateien, und alle drei sind reine
//     Funktionen ohne Dateizugriff: `core/shop.js` (die Artikelliste),
//     `core/avatar.js` (die Figur) und aus `core/points.js` einzig den
//     Kontostand. Nichts aus `server/`, nichts aus `public/`.
//   * Fällt er aus, läuft die Erfassung weiter: sie liest den Bestand als
//     Datei, statt hier zu fragen, und merkt deshalb gar nicht, ob dieser
//     Dienst überhaupt läuft.
//
// `node:http` reicht, kein Framework — wie nebenan.

import http from "node:http";
import fs from "node:fs/promises";
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ARTIKEL, KATEGORIEN, artikel, leererBestand, ausgegeben, ausstattung,
  pruefeKauf, pruefeAnlegen, mitKauf, mitAnlegen, mitAblegen,
  SUMME_ZIERRAT, ANZAHL_ZIERRAT,
} from "../core/shop.js";
import { kontostand } from "../core/points.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WURZEL = path.resolve(HERE, "..");

const LEDGER_DIR = path.resolve(process.env.LEDGER_DIR || "./out/_state");
const SHOP_DIR = path.resolve(process.env.SHOP_DIR || "./shop-data");
const PORT = Number(process.env.PORT || 8081);
const HOST = process.env.HOST || "0.0.0.0";
const USERS = (process.env.ERFASSER || "max,anna")
  .split(",").map((s) => s.trim()).filter(Boolean);

const USER_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const gueltig = (u) => typeof u === "string" && USER_RE.test(u) && USERS.includes(u);

// ------------------------------------------------------------- Dateien ---

const bestandPfad = (user) => path.join(SHOP_DIR, `bestand.${user}.json`);

async function leseBestand(user) {
  try {
    return { ...leererBestand(user), ...JSON.parse(await fs.readFile(bestandPfad(user), "utf-8")) };
  } catch {
    return leererBestand(user);
  }
}

// Temp + rename wie nebenan: ein abgebrochener Prozess hinterlässt keine
// halbe Datei. Bewusst hier nachgebaut statt aus `server/store.js`
// importiert — der Shop soll von dort nichts kennen.
async function schreibeBestand(bestand) {
  await fs.mkdir(SHOP_DIR, { recursive: true });
  const ziel = bestandPfad(bestand.user);
  const tmp = `${ziel}.tmp.${process.pid}.${Date.now()}`;
  await fs.writeFile(tmp, JSON.stringify(bestand, null, 2) + "\n", "utf-8");
  await fs.rename(tmp, ziel);
}

// Das Punkteprotokoll ist die einzige Quelle für das Verdiente. Fehlt es,
// hat noch niemand etwas verdient — das ist kein Fehler, sondern der
// erste Tag.
async function leseLedger() {
  const p = path.join(LEDGER_DIR, "points.jsonl");
  if (!existsSync(p)) return [];
  const text = await fs.readFile(p, "utf-8");
  return text.split("\n").map((l) => l.trim()).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

async function stand(user) {
  const bestand = await leseBestand(user);
  const verdient = kontostand(await leseLedger(), user);
  const weg = ausgegeben(bestand);
  return { bestand, verdient, ausgegeben: weg, stand: verdient - weg };
}

// ---------------------------------------------------------------- HTTP ---

const json = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
};

const rumpf = (req) => new Promise((ok, weg) => {
  let text = "";
  req.on("data", (c) => { text += c; if (text.length > 64 * 1024) { req.destroy(); weg(new Error("zu groß")); } });
  req.on("end", () => { try { ok(text ? JSON.parse(text) : {}); } catch (ex) { weg(ex); } });
  req.on("error", weg);
});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function statisch(res, voll) {
  if (!existsSync(voll) || statSync(voll).isDirectory()) return false;
  res.writeHead(200, { "content-type": MIME[path.extname(voll)] || "application/octet-stream" });
  createReadStream(voll).pipe(res);
  return true;
}

async function behandle(req, res) {
  const url = new URL(req.url, "http://localhost");
  const pfad = url.pathname;

  // ---- Bestand, Artikelliste, Kontostand in einer Antwort -------------
  if (req.method === "GET" && pfad === "/api/bestand") {
    const user = url.searchParams.get("user") || USERS[0];
    if (!gueltig(user)) { json(res, 400, { error: "unbekannter Name" }); return; }
    const s = await stand(user);
    json(res, 200, {
      user, users: USERS,
      ...s,
      ausstattung: ausstattung(s.bestand),
      artikel: ARTIKEL,
      kategorien: KATEGORIEN,
      summe_zierrat: SUMME_ZIERRAT,
      anzahl_zierrat: ANZAHL_ZIERRAT,
    });
    return;
  }

  // ---- Kaufen ---------------------------------------------------------
  if (req.method === "POST" && pfad === "/api/kauf") {
    const body = await rumpf(req);
    const user = String(body.user || "");
    if (!gueltig(user)) { json(res, 400, { error: "unbekannter Name" }); return; }
    const s = await stand(user);
    const pruef = pruefeKauf(s.bestand, s.stand, body.id);
    if (!pruef.ok) { json(res, 409, { error: pruef.grund }); return; }

    const neu = mitKauf(s.bestand, body.id);
    await schreibeBestand(neu);
    const danach = await stand(user);
    json(res, 200, {
      ok: true,
      gekauft: artikel(body.id),
      vorher: ausstattung(s.bestand),
      nachher: ausstattung(neu),
      ...danach,
      ausstattung: ausstattung(neu),
    });
    return;
  }

  // ---- Anlegen und Ablegen — kostet nichts, gibt nichts zurück --------
  if (req.method === "POST" && pfad === "/api/anlegen") {
    const body = await rumpf(req);
    const user = String(body.user || "");
    if (!gueltig(user)) { json(res, 400, { error: "unbekannter Name" }); return; }
    const bestand = await leseBestand(user);
    const pruef = pruefeAnlegen(bestand, body.id);
    if (!pruef.ok) { json(res, 409, { error: pruef.grund }); return; }
    const neu = mitAnlegen(bestand, body.id);
    await schreibeBestand(neu);
    json(res, 200, { ok: true, ausstattung: ausstattung(neu) });
    return;
  }

  if (req.method === "POST" && pfad === "/api/ablegen") {
    const body = await rumpf(req);
    const user = String(body.user || "");
    if (!gueltig(user)) { json(res, 400, { error: "unbekannter Name" }); return; }
    const neu = mitAblegen(await leseBestand(user), String(body.slot || ""));
    await schreibeBestand(neu);
    json(res, 200, { ok: true, ausstattung: ausstattung(neu) });
    return;
  }

  // ---- Anträge (Konzept 8.2: echte Belohnungen) -----------------------
  // Eine Einlösung erzeugt ohnehin nur einen Antrag, der bestätigt wird —
  // deshalb steht neben dem Zierrat eine Zeile "Kaffee geht auf mich",
  // und deshalb genügt hier ein Statuswechsel. Wer ablehnt, gibt die
  // Punkte zurück, indem der Antrag aus der Rechnung fällt.
  if (req.method === "POST" && pfad === "/api/antrag") {
    const body = await rumpf(req);
    const user = String(body.user || "");
    if (!gueltig(user)) { json(res, 400, { error: "unbekannter Name" }); return; }
    const bestand = await leseBestand(user);
    const i = Number(body.nr);
    if (!Number.isInteger(i) || !bestand.antraege?.[i]) { json(res, 404, { error: "kein solcher Antrag" }); return; }
    const wohin = body.aktion === "ablehnen" ? "abgelehnt"
      : body.aktion === "einloesen" ? "eingelöst" : null;
    if (!wohin) { json(res, 400, { error: "unbekannte Aktion" }); return; }
    const antraege = bestand.antraege.map((a, n) => (n === i ? { ...a, status: wohin } : a));
    await schreibeBestand({ ...bestand, antraege });
    json(res, 200, { ok: true, ...(await stand(user)) });
    return;
  }

  if (pfad.startsWith("/api/")) { json(res, 404, { error: "unbekannte Route" }); return; }

  // ---- Oberfläche ------------------------------------------------------
  // `core/` wird unverändert ausgeliefert, damit die Vorschau im Browser
  // dieselbe Figur zeichnet wie die Erfassung nebenan — nicht eine, die
  // ihr ähnlich sieht.
  if (/^\/core\/(shop|avatar|points)\.js$/.test(pfad)) {
    if (statisch(res, path.join(WURZEL, pfad.slice(1)))) return;
  }
  const datei = pfad === "/" ? "index.html" : pfad.replace(/^\/+/, "");
  const voll = path.resolve(HERE, datei);
  if (voll.startsWith(HERE) && statisch(res, voll)) return;

  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  res.end("nicht gefunden");
}

http.createServer((req, res) => {
  behandle(req, res).catch((ex) => {
    if (!res.headersSent) json(res, 500, { error: ex.message });
    else res.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`Shop auf http://${HOST}:${PORT}`);
  console.log(`  LEDGER_DIR ${LEDGER_DIR} (read-only)`);
  console.log(`  SHOP_DIR   ${SHOP_DIR}`);
  console.log(`  ${ANZAHL_ZIERRAT} Artikel, zusammen ${SUMME_ZIERRAT} Punkte`);
});
