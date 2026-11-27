// Die Routen aus Konzept 9.2. Ein Handler pro Zeile der Tabelle, in
// derselben Reihenfolge.

import { existsSync } from "node:fs";
import { USERS, DATA_DIR, SHOP_URL } from "./config.js";
import { sendJson, readJsonBody, sendFile } from "./http.js";
import * as store from "./store.js";
import { normalizeFromWire, allElements } from "../core/model.js";
import { serializeCanonical, canonicalWire, assignCanonicalIds } from "../core/canonical.js";
import { buildDiff } from "../core/diff.js";
import { collectRenames, summarizeRenames } from "../core/renames.js";
import { journalLine, isEvent } from "../core/journal.js";
import { graphToDot } from "../core/dot.js";
import {
  grundpunkte, schwierigkeitsfaktor, serienTag, serienbonus, serieSchonGezahlt,
  kontostand, aufschluesselung, ledgerLine, PUNKTE_VERIFIKATION,
} from "../core/points.js";
import { ausgegeben, ausstattung } from "../core/shop.js";
import { verdienteAbzeichen, besteSerie } from "../core/abzeichen.js";

const user = (req) => {
  const name = String(req.headers["x-erfasser"] || "").trim().toLowerCase();
  return store.validUser(name) && USERS.includes(name) ? name : null;
};

const requireUser = (req, res) => {
  const u = user(req);
  if (!u) { sendJson(res, 401, { error: "kein gültiger Erfasser im Kopf x-erfasser" }); return null; }
  return u;
};

// Elementzahl der Musterlösung — Grundlage des Schwierigkeitsfaktors.
const refElementCount = (ref, task) =>
  ref ? allElements(normalizeFromWire(ref, task)).length : 0;

// --------------------------------------------------------------- Spiel ---
// Etappe 4 hängt an genau einer Datei, die es ohnehin gibt: `index.json`
// wurde gebaut, damit die Auswertung möglich ist, ohne den Baum zu
// durchlaufen (Konzept 4.5) — die Vitrine ist genau so eine Auswertung.

async function statistik(u, ledger) {
  const index = await store.readIndex();
  const eintraege = Object.entries(index?.items || {})
    .map(([uid, proUser]) => [uid, proUser?.[u]])
    .filter(([, e]) => e && e.status === "abgeschlossen");

  const sets = {};
  for (const task of await store.listTasks()) {
    sets[task] = {
      gesamt: (await store.listItems(task)).length,
      fertig: eintraege.filter(([uid]) => uid.startsWith(`${task}/`)).length,
    };
  }

  // Median statt Mittelwert: eine einzige Einsendung, bei der jemand
  // mittendrin Mittagessen war, verzieht den Mittelwert für immer.
  const dauern = eintraege.map(([, e]) => Number(e.dauer_s)).filter((n) => n > 0).sort((a, b) => a - b);

  return {
    abschluesse: eintraege.length,
    sets,
    sets_komplett: Object.values(sets).filter((s) => s.gesamt > 0 && s.fertig >= s.gesamt).length,
    dauer_median: dauern.length ? dauern[Math.floor(dauern.length / 2)] : null,
    unsicher: eintraege.reduce((s, [, e]) => s + (Number(e.unsicher) || 0), 0),
    verifiziert_passt: eintraege.filter(([, e]) => e.verifiziert === "passt").length,
    tage: new Set(eintraege.map(([, e]) => String(e.erfasst_am || "").slice(0, 10)).filter(Boolean)).size,
    serie_best: besteSerie(ledger, u),
  };
}

// Der ganze Spielstand in einer Antwort: die Vitrine braucht ihn
// vollständig, und die Warteschlange braucht dasselbe noch einmal. Zwei
// Endpunkte dafür wären zwei Gelegenheiten, verschiedene Zahlen zu zeigen.
async function spielstand(u) {
  const ledger = await store.readLedger();
  const bestand = await store.readShopBestand(u);
  const profile = await store.readProfile(u);

  const verdient = kontostand(ledger, u);
  const weg = ausgegeben(bestand);
  const stat = await statistik(u, ledger);

  // Die zweite Welle der Auszahlung (Konzept 8.1): Verifikationsboni
  // kommen später und in Schüben. Werden im Hauptrepo acht Stück am Stück
  // bestätigt, soll beim nächsten Anmelden "8 Einsendungen bestätigt:
  // +120" dastehen — dafür genügt zu wissen, bis wohin schon geschaut
  // wurde. Der Zeitstempel steht im Profil, nicht im Punkteprotokoll: das
  // wird nur angehängt, nie umgeschrieben.
  const gesehenBis = profile.punkte_gesehen || null;
  const frisch = ledger.filter((l) =>
    l.user === u && l.anlass === "verifikation" && (!gesehenBis || l.t > gesehenBis));

  return {
    user: u,
    stand: verdient - weg,
    verdient,
    ausgegeben: weg,
    aufschluesselung: aufschluesselung(ledger, u),
    verlauf: ledger.filter((l) => l.user === u).slice(-50).reverse(),
    ausstattung: ausstattung(bestand),
    gekauft: bestand.gekauft || {},
    antraege: bestand.antraege || [],
    // Leer, solange der Shop nicht läuft — dann bleibt es bei der
    // Standardausstattung, und die Erfassung merkt davon nichts.
    shop_url: SHOP_URL || null,
    schub: frisch.length
      ? {
        anzahl: frisch.length,
        summe: frisch.reduce((s, l) => s + (Number(l.punkte) || 0), 0),
        uids: frisch.map((l) => l.uid).filter(Boolean),
        bis: frisch[frisch.length - 1].t,
      }
      : null,
    statistik: stat,
    abzeichen: verdienteAbzeichen(stat),
  };
}

export const routes = [

// GET/POST /api/session — wer bin ich, Namensliste (Konzept 9.3).
["GET", /^\/api\/session$/, async (req, res) => {
  sendJson(res, 200, { user: user(req), users: USERS });
}],

["POST", /^\/api\/session$/, async (req, res) => {
  const body = await readJsonBody(req);
  const name = String(body.user || "").trim().toLowerCase();
  if (!USERS.includes(name)) { sendJson(res, 400, { error: "unbekannter Name" }); return; }
  sendJson(res, 200, { user: name, users: USERS });
}],

// GET /api/queue — Warteschlange, gefiltert nach Zustand.
["GET", /^\/api\/queue$/, async (req, res, { url }) => {
  const u = requireUser(req, res); if (!u) return;
  const wanted = url.searchParams.get("state");
  let items = await store.buildQueue(u);
  if (wanted) items = items.filter((i) => i.state === wanted);
  const counts = items.reduce((acc, i) => ({ ...acc, [i.state]: (acc[i.state] || 0) + 1 }), {});
  sendJson(res, 200, { items, counts, total: items.length });
}],

// GET /api/item/:task/:id — Entwurf, Musterlösung, Bild-URL, Zustand.
["GET", /^\/api\/item\/([^/]+)\/([^/]+)$/, async (req, res, { m }) => {
  const u = requireUser(req, res); if (!u) return;
  const [, task, id] = m;
  if (!store.validTask(task) || !store.validId(id)) { sendJson(res, 400, { error: "ungültige uid" }); return; }
  if (!existsSync(`${DATA_DIR}/${task}/${id}`)) { sendJson(res, 404, { error: `nicht gefunden: ${task}/${id}` }); return; }

  const reference = await store.readReference(task);
  const draft = await store.readJsonOrNull(store.draftPath(task, id, u));
  const profile = await store.readProfile(u);
  const { state, meta } = await store.itemState(task, id, u, profile);
  await store.touchPresence(u, `${task}/${id}`);

  sendJson(res, 200, {
    uid: `${task}/${id}`, task, id, state, meta, draft,
    reference,
    reference_available: !!reference,
    png_url: existsSync(store.imagePath(task, id)) ? `/img/${task}/${id}/submission.png` : null,
    schwierigkeit: schwierigkeitsfaktor(refElementCount(reference, task)),
  });
}],

// POST /api/item/:task/:id/draft — Zwischenstand. Nimmt zusätzlich die
// Journal-Ereignisse seit dem letzten Push entgegen; der Zeitstempel kommt
// vom Server, nicht aus dem Browser.
["POST", /^\/api\/item\/([^/]+)\/([^/]+)\/draft$/, async (req, res, { m }) => {
  const u = requireUser(req, res); if (!u) return;
  const [, task, id] = m;
  if (!store.validTask(task) || !store.validId(id)) { sendJson(res, 400, { error: "ungültige uid" }); return; }
  const body = await readJsonBody(req);
  if (!body.state || typeof body.state !== "object") { sendJson(res, 400, { error: "state fehlt" }); return; }

  await store.writeJsonAtomic(store.draftPath(task, id, u), {
    state: body.state,
    gespeichert_am: new Date().toISOString(),
  });
  for (const ev of Array.isArray(body.events) ? body.events : []) {
    if (!isEvent(ev?.ev)) continue;
    await store.appendLine(store.journalPath(task, id, u), journalLine(ev.ev, ev));
  }
  await store.touchPresence(u, `${task}/${id}`);
  sendJson(res, 200, { ok: true, gespeichert_am: new Date().toISOString() });
}],

// POST /api/item/:task/:id/defer — zurückstellen, Entwurf bleibt erhalten.
["POST", /^\/api\/item\/([^/]+)\/([^/]+)\/defer$/, async (req, res, { m }) => {
  const u = requireUser(req, res); if (!u) return;
  const [, task, id] = m;
  if (!store.validTask(task) || !store.validId(id)) { sendJson(res, 400, { error: "ungültige uid" }); return; }
  const body = await readJsonBody(req);
  const uid = `${task}/${id}`;
  const profile = await store.readProfile(u);
  if (body.undo) delete profile.deferred[uid];
  else profile.deferred[uid] = { grund: String(body.grund || "").slice(0, 500), t: new Date().toISOString() };
  await store.writeProfile(u, profile);
  await store.appendLine(store.journalPath(task, id, u),
    journalLine("defer", { uid, grund: body.grund || undefined }));
  sendJson(res, 200, { ok: true, deferred: !body.undo });
}],

// POST /api/item/:task/:id/finish — abschließen: alle vier Dateien.
["POST", /^\/api\/item\/([^/]+)\/([^/]+)\/finish$/, async (req, res, { m }) => {
  const u = requireUser(req, res); if (!u) return;
  const [, task, id] = m;
  if (!store.validTask(task) || !store.validId(id)) { sendJson(res, 400, { error: "ungültige uid" }); return; }
  const uid = `${task}/${id}`;
  const body = await readJsonBody(req);
  const state = body.state;
  if (!state || typeof state !== "object") { sendJson(res, 400, { error: "state fehlt" }); return; }

  const reference = await store.readReference(task);
  const refState = reference ? normalizeFromWire(reference, uid) : { entities: [], relationships: [], isa: [] };
  const dir = store.outDir(task, id, u);

  // Vor dem ersten Schreiben festhalten, wie es aussah — nur so lässt sich
  // hinterher sagen, welches Abzeichen GERADE dazugekommen ist. Ein
  // Abzeichen wird nirgends gespeichert (core/abzeichen.js), also gibt es
  // auch keine Liste, die man vergleichen könnte.
  const vorher = await statistik(u, await store.readLedger());

  // 1. submission.json — kanonisch, ohne Zeitstempel oder Benutzernamen.
  const wireText = serializeCanonical(state);
  await store.checkShape(uid, u, canonicalWire(state));
  await store.writeAtomic(`${dir}/submission.json`, wireText);

  // 2. diff.json — die Korrektur.
  const diff = buildDiff(refState, state, { uid, referencePath: `${task}/reference.json` });
  await store.writeJsonAtomic(`${dir}/diff.json`, diff);

  // 3. journal.jsonl — Abschlussereignis anhängen.
  const dauer = Number(body.dauer_s) || null;
  await store.appendLine(store.journalPath(task, id, u),
    journalLine("finish", { uid, duration_s: dauer ?? undefined }));

  // 5. Umbenennungen — eigene Spur, nicht Teil der Korrektur. Nach dem
  // Kanonisieren gebildet, damit die IDs die endgültigen sind.
  await store.appendRenames(
    collectRenames(refState, assignCanonicalIds(state), { uid, user: u, task }));

  // 4. meta.json — auf das Nötigste eingedampft.
  const final = assignCanonicalIds(state);
  const unsicher = allElements(final).filter((i) => i.uncertain).map((i) => i.id).sort();
  const meta = {
    user: u,
    status: "abgeschlossen",
    kommentar: String(body.kommentar || ""),
    unsicher,
    erfasst_am: new Date().toISOString(),
    dauer_s: dauer,
    verifiziert: null,
  };
  await store.writeJsonAtomic(store.metaPath(task, id, u), meta);

  // Entwurf und Zurückstellung räumen.
  try { await (await import("node:fs/promises")).unlink(store.draftPath(task, id, u)); } catch { /* optional */ }
  const profile = await store.readProfile(u);
  if (profile.deferred?.[uid]) { delete profile.deferred[uid]; await store.writeProfile(u, profile); }

  await store.updateIndex(uid, u, {
    status: "abgeschlossen", erfasst_am: meta.erfasst_am, dauer_s: dauer,
    ops: diff.counts, unsicher: unsicher.length, verifiziert: null,
  });

  // Grundpunkte sofort, Verifikationsboni später (Konzept 8.1).
  const punkte = grundpunkte(refElementCount(reference, task));
  await store.appendLedger(ledgerLine({ user: u, punkte, anlass: "abschluss", uid }));

  const heute = new Date().toISOString().slice(0, 10);
  const ledger = await store.readLedger();
  let serie = 0;
  const tag = serienTag(ledger, u, heute);
  if (tag >= 2 && !serieSchonGezahlt(ledger, u, heute)) {
    serie = serienbonus(tag);
    if (serie) await store.appendLedger(ledgerLine({ user: u, punkte: serie, anlass: "serie", uid }));
  }

  // Alles, was die Übergangskarte zwischen zwei Diagrammen braucht
  // (Konzept 8.3): die einzeln aufploppenden Posten, der Stand danach und
  // der Set-Balken, der sichtbar vorrücken soll. In einer Antwort, damit
  // die Karte nicht erst nachfragen muss, während sie schon steht.
  const nachher = await store.readLedger();
  const stat = await statistik(u, nachher);
  const vorherAbzeichen = new Set(verdienteAbzeichen(vorher).filter((a) => a.verdient).map((a) => a.id));

  sendJson(res, 200, {
    ok: true, uid, diff_counts: diff.counts, unsicher,
    punkte: {
      grund: punkte,
      serie,
      serientag: tag,
      stand: kontostand(nachher, u) - ausgegeben(await store.readShopBestand(u)),
    },
    set: { task, fertig: 0, gesamt: 0, ...(stat.sets[task] || {}) },
    abzeichen_neu: verdienteAbzeichen(stat).filter((a) => a.verdient && !vorherAbzeichen.has(a.id)),
  });
}],

// GET /api/haeufig/:task — Schnellergänzung (Konzept 6.4). Reines Auszählen
// dessen, was in den eigenen bereits abgeschlossenen Erfassungen derselben
// Aufgabe ergänzt wurde. Keine Vorhersage, keine Vorbelegung, keine Hinweise
// der Art "fehlt vermutlich" — nur Tippkürzel für Namen, die man in diesem
// Set schon mehrfach getippt hat.
["GET", /^\/api\/haeufig\/([^/]+)$/, async (req, res, { m, url }) => {
  const u = requireUser(req, res); if (!u) return;
  const [, task] = m;
  if (!store.validTask(task)) { sendJson(res, 400, { error: "ungültige Aufgabe" }); return; }
  const ausser = url.searchParams.get("ausser");   // die laufende Einsendung

  const zaehler = new Map();
  const diffs = await store.readOwnDiffs(task, u);
  for (const { id, diff } of diffs) {
    if (ausser && id === ausser) continue;
    // Ein Name zählt je Einsendung höchstens einmal — sonst schlüge eine
    // einzelne Erfassung mit fünf gleichnamigen Ergänzungen die Statistik.
    const gesehen = new Set();
    for (const op of diff.ops || []) {
      if (op.op !== "add" || !op.label) continue;
      const key = `${op.kind}\u0000${op.label}`;
      if (gesehen.has(key)) continue;
      gesehen.add(key);
      const hit = zaehler.get(key) || { kind: op.kind, label: op.label, n: 0 };
      hit.n += 1;
      zaehler.set(key, hit);
    }
  }

  const kandidaten = [...zaehler.values()]
    .filter((k) => k.n >= 2)
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "de"))
    .slice(0, 8);

  sendJson(res, 200, { task, grundlage: diffs.length, kandidaten });
}],

// GET /api/reference/:task — Musterlösung.
["GET", /^\/api\/reference\/([^/]+)$/, async (req, res, { m }) => {
  const [, task] = m;
  if (!store.validTask(task)) { sendJson(res, 400, { error: "ungültige Aufgabe" }); return; }
  const ref = await store.readReference(task);
  if (!ref) { sendJson(res, 404, { error: `keine reference.json für ${task}` }); return; }
  sendJson(res, 200, ref);
}],

// GET /img/:task/:id/submission.png — Bild.
["GET", /^\/img\/([^/]+)\/([^/]+)\/submission\.png$/, async (req, res, { m }) => {
  const [, task, id] = m;
  if (!store.validTask(task) || !store.validId(id)) { sendJson(res, 400, { error: "ungültige uid" }); return; }
  sendFile(res, store.imagePath(task, id), "image/png");
}],

// POST /api/dot — Graph -> DOT. Ersetzt den Python-Endpunkt /api/render-dot;
// gerendert wird weiterhin im Browser über wasm-graphviz.
["POST", /^\/api\/dot$/, async (req, res) => {
  const body = await readJsonBody(req);
  const wire = body?.nodes ? body : canonicalWire(body?.state || {});
  sendJson(res, 200, { dot: graphToDot(wire) });
}],

// GET /api/umbenennungen — die gesammelten Bezeichnervarianten. Optional
// ?task= filtert auf eine Aufgabe. Liefert die Auswertung (welches Wort wurde
// wie oft wodurch ersetzt) und die Rohzeilen dahinter.
["GET", /^\/api\/umbenennungen$/, async (req, res, { url }) => {
  const u = requireUser(req, res); if (!u) return;
  const task = url.searchParams.get("task");
  let eintraege = await store.readRenames();
  if (task) eintraege = eintraege.filter((e) => e.task === task);
  sendJson(res, 200, {
    anzahl: eintraege.length,
    paare: summarizeRenames(eintraege),
    eintraege,
  });
}],

// GET /api/points — Stand, Verlauf, Ausstattung, Abzeichen, Schub.
// Die Freischaltungen kommen aus dem Bestand des Shop-Dienstes, der
// read-only danebenliegt (Konzept 8.2). Geschrieben wird hier nichts
// davon — die Erfassung kauft nicht ein.
["GET", /^\/api\/points$/, async (req, res) => {
  const u = requireUser(req, res); if (!u) return;
  sendJson(res, 200, await spielstand(u));
}],

// POST /api/points/gesehen — den Verifikationsschub abhaken. Danach ist
// er weg; er soll einmal auffallen und nicht bei jedem Anmelden wieder.
["POST", /^\/api\/points\/gesehen$/, async (req, res) => {
  const u = requireUser(req, res); if (!u) return;
  const body = await readJsonBody(req);
  const bis = String(body.bis || new Date().toISOString());
  const profile = await store.readProfile(u);
  profile.punkte_gesehen = bis;
  await store.writeProfile(u, profile);
  sendJson(res, 200, { ok: true, bis });
}],

// POST /api/verify-import — Rückfluss aus dem Hauptrepo (Konzept 8.4).
// Erwartet Zeilen `uid;ergebnis;notiz`.
["POST", /^\/api\/verify-import$/, async (req, res) => {
  const raw = await (await import("./http.js")).readBody(req);
  const zeilen = String(raw || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const ergebnisse = [];
  for (const zeile of zeilen) {
    const [uid, ergebnis, ...rest] = zeile.split(";");
    const notiz = rest.join(";").trim();
    const [task, id] = String(uid || "").split("/");
    if (!store.validTask(task) || !store.validId(id)) { ergebnisse.push({ uid, ok: false, grund: "ungültige uid" }); continue; }

    for (const u of USERS) {
      const mp = store.metaPath(task, id, u);
      const meta = await store.readJsonOrNull(mp);
      if (!meta) continue;
      meta.verifiziert = { ergebnis: String(ergebnis || "").trim(), notiz, t: new Date().toISOString() };
      await store.writeJsonAtomic(mp, meta);
      await store.updateIndex(`${task}/${id}`, u, {
        status: meta.status, erfasst_am: meta.erfasst_am, dauer_s: meta.dauer_s,
        verifiziert: meta.verifiziert.ergebnis,
      });
      if (meta.verifiziert.ergebnis === "passt") {
        const ledger = await store.readLedger();
        const schonGezahlt = ledger.some((l) =>
          l.user === u && l.anlass === "verifikation" && l.uid === `${task}/${id}`);
        if (!schonGezahlt) {
          await store.appendLedger(ledgerLine({
            user: u, punkte: PUNKTE_VERIFIKATION, anlass: "verifikation", uid: `${task}/${id}`,
          }));
        }
      }
      ergebnisse.push({ uid: `${task}/${id}`, user: u, ok: true });
    }
  }
  sendJson(res, 200, { ok: true, verarbeitet: ergebnisse.length, ergebnisse });
}],

// GET /api/presence — wer arbeitet gerade woran.
["GET", /^\/api\/presence$/, async (req, res) => {
  sendJson(res, 200, { aktiv: await store.readPresence() });
}],

];
