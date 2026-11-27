// Ende-zu-Ende gegen den echten Server: Warteschlange holen, Entwurf
// speichern, abschließen, Punkte prüfen, Verifikation zurückspielen.
// Läuft in einem Temp-Verzeichnis; /data wird dabei nur gelesen.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reference } from "./fixture.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

let proc; let base; let tmp;

const req = async (method, url, body, headers = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { "x-erfasser": "max", "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)),
  });
  const text = await res.text();
  return { status: res.status, body: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text };
};

test.before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "erf-"));
  const data = path.join(tmp, "data");
  await fs.mkdir(path.join(data, "autovermietung", "001"), { recursive: true });
  await fs.writeFile(path.join(data, "autovermietung", "reference.json"), JSON.stringify(reference));
  await fs.writeFile(path.join(data, "autovermietung", "001", "submission.png"), "nicht wirklich ein PNG");

  const port = 8300 + Math.floor(Math.random() * 400);
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [path.join(ROOT, "server/index.js")], {
    env: {
      ...process.env,
      DATA_DIR: data,
      OUT_DIR: path.join(tmp, "out"),
      // Ausdrücklich ins Nirgendwo: dieser Test läuft OHNE Shop-Dienst,
      // und ohne die Zeile zöge er sich das ./shop-data des Entwicklers.
      SHOP_DIR: path.join(tmp, "kein-shop"),
      PORT: String(port),
      ERFASSER: "max,anna",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    try { await fetch(base + "/api/session"); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
});

test.after(() => { proc?.kill(); });

test("Sitzung liefert Namensliste", async () => {
  const { body } = await req("GET", "/api/session");
  assert.deepEqual(body.users, ["max", "anna"]);
  assert.equal(body.user, "max");
});

test("ohne gültigen Kopf gibt es keine Warteschlange", async () => {
  const res = await fetch(base + "/api/queue", { headers: { "x-erfasser": "eindringling" } });
  assert.equal(res.status, 401);
});

test("Warteschlange zeigt die Einsendung als offen", async () => {
  const { body } = await req("GET", "/api/queue");
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].uid, "autovermietung/001");
  assert.equal(body.items[0].state, "offen");
  assert.equal(body.items[0].has_reference, true);
});

test("Item liefert Musterlösung, Bild-URL und Schwierigkeit", async () => {
  const { body } = await req("GET", "/api/item/autovermietung/001");
  assert.equal(body.reference_available, true);
  assert.equal(body.png_url, "/img/autovermietung/001/submission.png");
  assert.ok(body.schwierigkeit >= 1.0 && body.schwierigkeit <= 1.5);
  assert.equal(body.draft, null);
});

test("Entwurf speichern setzt den Zustand auf 'in Arbeit' und schreibt Journal", async () => {
  const state = { entities: [{ id: "kunde", kind: "entity", name: "Kunde", attributes: [], status: "confirmed" }], relationships: [], isa: [] };
  const { status } = await req("POST", "/api/item/autovermietung/001/draft", {
    state, events: [{ ev: "open", uid: "autovermietung/001" }, { ev: "confirm", id: "kunde" }],
  });
  assert.equal(status, 200);

  const q = await req("GET", "/api/queue");
  assert.equal(q.body.items[0].state, "in_arbeit");

  const journal = await fs.readFile(path.join(tmp, "out/autovermietung/001/max/journal.jsonl"), "utf-8");
  assert.match(journal, /"ev":"open"/);
  assert.match(journal, /"ev":"confirm"/);
});

test("Zurückstellen behält den Entwurf und sortiert ans Ende", async () => {
  await req("POST", "/api/item/autovermietung/001/defer", { grund: "Bild zu wild" });
  const q = await req("GET", "/api/queue");
  assert.equal(q.body.items[0].state, "zurueckgestellt");
  assert.equal(q.body.items[0].deferred_reason, "Bild zu wild");
  const draft = await fs.readFile(path.join(tmp, "out/autovermietung/001/max/draft.json"), "utf-8");
  assert.match(draft, /kunde/);
  await req("POST", "/api/item/autovermietung/001/defer", { undo: true });
});

test("Abschließen schreibt alle vier Dateien und vergibt Punkte", async () => {
  const item = await req("GET", "/api/item/autovermietung/001");
  const ref = item.body.reference;
  const { normalizeFromWire, setStatus, addElement } = await import("../core/model.js");
  let state = normalizeFromWire(ref, "autovermietung/001");
  for (const e of [...state.entities, ...state.relationships, ...state.isa]) {
    state = setStatus(state, e.id, "confirmed");
  }
  state = setStatus(state, "leitet", "dropped");
  state = addElement(state, "entity", "Rechnung");

  const { status, body } = await req("POST", "/api/item/autovermietung/001/finish", {
    state, dauer_s: 518, kommentar: "Kardinalität bei 'mietet' nicht eindeutig",
  });
  assert.equal(status, 200);
  assert.equal(body.diff_counts.remove, 1);
  assert.equal(body.diff_counts.add, 1);
  assert.ok(body.punkte.grund >= 10);

  const dir = path.join(tmp, "out/autovermietung/001/max");
  for (const f of ["submission.json", "diff.json", "journal.jsonl", "meta.json"]) {
    await fs.access(path.join(dir, f));
  }
  const sub = JSON.parse(await fs.readFile(path.join(dir, "submission.json"), "utf-8"));
  assert.equal(sub.schema, "erd_schlageter.v1");
  assert.ok(sub.nodes.some((n) => n.id === "rechnung"));
  assert.ok(!sub.nodes.some((n) => n.id === "leitet"));

  const meta = JSON.parse(await fs.readFile(path.join(dir, "meta.json"), "utf-8"));
  assert.equal(meta.user, "max");
  assert.equal(meta.status, "abgeschlossen");
  assert.equal(meta.dauer_s, 518);
  assert.equal(meta.verifiziert, null);

  const index = JSON.parse(await fs.readFile(path.join(tmp, "out/index.json"), "utf-8"));
  assert.ok(index.items["autovermietung/001"].max);
});

test("Punktestand liest ausschließlich aus dem Protokoll", async () => {
  const { body } = await req("GET", "/api/points");
  assert.ok(body.stand >= 10);
  assert.ok(body.aufschluesselung.abschluss >= 10);
});

test("ohne Shop trägt man die Standardausstattung", async () => {
  // Etappe 4 ist Zugabe: läuft der Shop-Dienst nicht, fehlt nur das
  // Gekaufte. Nichts hier fragt ihn, und nichts wartet auf ihn.
  const { body } = await req("GET", "/api/points");
  assert.equal(body.ausstattung.grundfarbe, "schiefer");
  assert.equal(body.ausstattung.stift, "typfarbe");
  assert.equal(body.ausgegeben, 0);
  assert.equal(body.shop_url, null);
  assert.ok(body.abzeichen.find((a) => a.id === "erste").verdient);
});

test("Verifikations-Rückfluss setzt meta und schaltet den Bonus frei", async () => {
  const vorher = (await req("GET", "/api/points")).body.stand;
  const { status } = await req("POST", "/api/verify-import",
    "autovermietung/001;passt;sauber erfasst", { "content-type": "text/plain" });
  assert.equal(status, 200);

  const meta = JSON.parse(await fs.readFile(path.join(tmp, "out/autovermietung/001/max/meta.json"), "utf-8"));
  assert.equal(meta.verifiziert.ergebnis, "passt");

  const nachher = (await req("GET", "/api/points")).body.stand;
  assert.equal(nachher - vorher, 15);

  // Zweiter Import zahlt nicht doppelt.
  await req("POST", "/api/verify-import", "autovermietung/001;passt;", { "content-type": "text/plain" });
  assert.equal((await req("GET", "/api/points")).body.stand, nachher);
});

test("Anwesenheit zeigt, wer woran arbeitet", async () => {
  const { body } = await req("GET", "/api/presence");
  assert.ok(body.aktiv.some((a) => a.user === "max" && a.uid === "autovermietung/001"));
});

test("Pfad-Traversal wird abgewiesen", async () => {
  const res = await fetch(base + "/api/item/..%2f..%2fetc/001", { headers: { "x-erfasser": "max" } });
  assert.ok(res.status === 400 || res.status === 404);
});

test("DOT-Erzeugung läuft ohne Python", async () => {
  const { body } = await req("POST", "/api/dot", reference);
  assert.match(body.dot, /digraph ERD/);
});

// ------------------------------------------------ Etappe 3: Warteschlange ---

test("Zurückgestellte Einsendungen wandern hinter die offenen", async () => {
  // Ein zweites und drittes Verzeichnis anlegen, damit es überhaupt eine
  // Reihenfolge gibt.
  const data = path.join(tmp, "data", "autovermietung");
  for (const id of ["002", "003"]) {
    await fs.mkdir(path.join(data, id), { recursive: true });
    await fs.writeFile(path.join(data, id, "submission.png"), "kein echtes PNG");
  }
  await req("POST", "/api/item/autovermietung/002/defer", { grund: "zu wild" });

  const { body } = await req("GET", "/api/queue");
  const reihe = body.items.map((i) => `${i.id}:${i.state}`);
  assert.equal(reihe.at(-1), "002:zurueckgestellt");
  assert.ok(reihe.indexOf("003:offen") < reihe.indexOf("002:zurueckgestellt"));

  await req("POST", "/api/item/autovermietung/002/defer", { undo: true });
  assert.equal((await req("GET", "/api/queue")).body.items.find((i) => i.id === "002").state, "offen");
});

// --------------------------------------------- Etappe 3: Schnellergänzung ---

test("Schnellergänzung zählt nur wiederholte eigene Ergänzungen", async () => {
  const { normalizeFromWire, setStatus, addElement } = await import("../core/model.js");

  const erfassen = async (id, namen) => {
    let state = normalizeFromWire(reference, `autovermietung/${id}`);
    for (const e of [...state.entities, ...state.relationships, ...state.isa]) {
      state = setStatus(state, e.id, "confirmed");
    }
    for (const n of namen) state = addElement(state, "entity", n);
    await req("POST", `/api/item/autovermietung/${id}/finish`, { state, dauer_s: 60 });
  };

  // "Rechnung" hat der Abschluss-Test oben schon einmal ergänzt, deshalb
  // hier zwei andere Namen. 002: Mahnung + Vertrag. 003: nur Mahnung.
  await erfassen("002", ["Mahnung", "Vertrag"]);
  const einmal = await req("GET", "/api/haeufig/autovermietung");
  assert.deepEqual(einmal.body.kandidaten, [], "einmal ergänzt ist noch kein Kürzel");

  await erfassen("003", ["Mahnung"]);
  const zweimal = await req("GET", "/api/haeufig/autovermietung");
  assert.deepEqual(
    zweimal.body.kandidaten.map((k) => [k.label, k.n]),
    [["Mahnung", 2]],
    "Vertrag kam nur einmal vor und bleibt draußen",
  );

  // Die laufende Einsendung zählt sich nicht selbst mit.
  const ohne = await req("GET", "/api/haeufig/autovermietung?ausser=003");
  assert.deepEqual(ohne.body.kandidaten, []);
});

test("Schnellergänzung sieht die Erfassungen des anderen Erfassers nicht", async () => {
  // Sonst wäre die Zweiterfassung nicht mehr unbeeinflusst (Konzept 3).
  const { body } = await req("GET", "/api/haeufig/autovermietung", undefined, { "x-erfasser": "anna" });
  assert.equal(body.grundlage, 0);
  assert.deepEqual(body.kandidaten, []);
});

test("core/ wird für den Browser ausgeliefert, aber nichts daneben", async () => {
  // Die Oberfläche importiert den Kern direkt — es gibt kein Bündel, in dem
  // eine zweite Kopie derselben Logik läge.
  const kern = await fetch(base + "/core/model.js");
  assert.equal(kern.status, 200);
  assert.match(kern.headers.get("content-type"), /javascript/);
  assert.match(await kern.text(), /export function normalizeFromWire/);

  for (const pfad of ["/core/../server/config.js", "/core/unterordner/x.js", "/core/nichtda.js"]) {
    const res = await fetch(base + pfad);
    assert.ok(res.status === 404 || res.status === 200 && !(await res.text()).includes("DATA_DIR"),
      `${pfad} darf nichts aus dem Server preisgeben`);
  }
});
