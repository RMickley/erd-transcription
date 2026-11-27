// Etappe 4: Avatar, Artikelbestand, Abzeichen.
//
// Geprüft wird der Kern, nicht die Oberfläche — `core/avatar.js`,
// `core/shop.js` und `core/abzeichen.js` sind DOM-frei, damit genau das
// ohne Browser geht.
//
// Ein Teil dieser Tests prüft keine Rechnung, sondern eine Regel aus dem
// Konzept: dass die Grundausstattung nichts kostet, dass kein Abzeichen an
// Tempo hängt, dass nie eine fremde Zeichenkette ins SVG gerät. Solche
// Regeln überleben eine Umbenennung nur, wenn sie irgendwo einklagbar sind.

import test from "node:test";
import assert from "node:assert/strict";

import {
  avatarSvg, normalisiereAusstattung, GRUNDFARBEN, GRUNDFARBEN_DUNKEL, FRISUREN, HUETE, RAHMEN, STANDARD,
} from "../core/avatar.js";
import {
  ARTIKEL, SUMME_ZIERRAT, ANZAHL_ZIERRAT, STANDARD_AUSSTATTUNG, KATEGORIEN,
  artikelZuSlot, ausstattung, ausgegeben, leererBestand,
  pruefeKauf, pruefeAnlegen, mitKauf, mitAnlegen, mitAblegen, STIFTE,
} from "../core/shop.js";
import { ABZEICHEN, verdienteAbzeichen, besteSerie } from "../core/abzeichen.js";

// ------------------------------------------------------------- Avatar ---

test("Avatar ist eine reine Funktion", () => {
  const a = { grundfarbe: "ocker", frisur: "locken", hut: "brille", rahmen: "raster" };
  assert.equal(avatarSvg(a), avatarSvg(a));
});

test("Avatar kommt ohne id= aus", () => {
  // Auf der Vitrine und in der Übergangskarte stehen mehrere Avatare
  // gleichzeitig im Dokument. Ein `id` darin — für Verlauf oder
  // Maske — wäre doppelt vergeben, und im Zweifel gewänne der erste.
  for (const rahmen of Object.keys(RAHMEN)) {
    assert.ok(!/\sid=/.test(avatarSvg({ rahmen })), `Rahmen ${rahmen} bringt eine id mit`);
  }
});

test("unbekannte Werte fallen auf den Standard zurück", () => {
  assert.deepEqual(
    normalisiereAusstattung({ grundfarbe: "neon", frisur: "föhnwelle", hut: "zylinder", rahmen: "gold" }),
    STANDARD,
  );
  assert.equal(avatarSvg({ grundfarbe: "neon" }), avatarSvg({}));
});

test("die Figur zeichnet in genau einer Farbe", () => {
  // Nur deshalb sitzt derselbe Avatar auf hellem wie auf dunklem Grund,
  // ohne dass es eine zweite Fassung bräuchte.
  for (const [name, hex] of Object.entries(GRUNDFARBEN)) {
    const farben = new Set(avatarSvg({ grundfarbe: name, hut: "brille", rahmen: "ecken" })
      .match(/#[0-9a-f]{6}/gi) || []);
    assert.deepEqual([...farben], [hex], `${name} malt mit mehr als einer Farbe`);
  }
});

test("für den dunklen Grund gibt es zu jedem Ton einen zweiten", () => {
  assert.deepEqual(Object.keys(GRUNDFARBEN_DUNKEL), Object.keys(GRUNDFARBEN));
  for (const [name, hex] of Object.entries(GRUNDFARBEN_DUNKEL)) {
    const farben = new Set(avatarSvg({ grundfarbe: name }, { dunkel: true })
      .match(/#[0-9a-f]{6}/gi) || []);
    assert.deepEqual([...farben], [hex]);
  }
});

test("jedes gekaufte Teil verändert das Bild", () => {
  const bilder = new Map();
  for (const frisur of Object.keys(FRISUREN)) bilder.set(`f:${frisur}`, avatarSvg({ frisur }));
  for (const hut of Object.keys(HUETE)) bilder.set(`h:${hut}`, avatarSvg({ hut }));
  for (const rahmen of Object.keys(RAHMEN)) bilder.set(`r:${rahmen}`, avatarSvg({ rahmen }));
  assert.equal(new Set(bilder.values()).size, bilder.size - 2,
    "nur „kein Hut\" und die beiden Standardteile dürfen zusammenfallen");
});

test("in das SVG gerät nie eine fremde Zeichenkette", () => {
  // Der Titel ist das einzige Feld, das aus dem Bestand kommt. Er dient
  // hier nur der Beschriftung fürs Vorlesen; sichtbar steht er als
  // Textknoten daneben.
  const svg = avatarSvg({}, { titel: '"><script>alert(1)</script>' });
  assert.ok(!svg.includes("<script"));
  const beschriftung = /aria-label="([^"]*)"/.exec(svg)[1];
  assert.ok(!/[<>"&]/.test(beschriftung), `Beschriftung nicht entschärft: ${beschriftung}`);
});

// -------------------------------------------------------------- Shop ---

test("der Bestand kostet 2.860 Punkte in 33 Stücken (Konzept 8.2)", () => {
  assert.equal(ANZAHL_ZIERRAT, 33);
  assert.equal(SUMME_ZIERRAT, 2860);
});

test("die Preise je Kategorie stehen wie im Konzept", () => {
  const erwartet = {
    grundfarbe: [6, 40], frisur: [5, 80], hut: [5, 120], rahmen: [4, 150],
    konfetti: [3, 100], stift: [4, 90], titel: [6, 60],
  };
  for (const [slot, [anzahl, preis]] of Object.entries(erwartet)) {
    const waren = artikelZuSlot(slot);
    assert.equal(waren.length, anzahl, `${slot}: Stückzahl`);
    assert.ok(waren.every((a) => a.preis === preis), `${slot}: Preis`);
  }
});

test("die Grundausstattung ist nicht käuflich", () => {
  // Sonst verkaufte der Shop die Grundausstattung statt Zierrat, und der
  // Avatar stünde beim ersten Anmelden ohne Farbe da.
  for (const [slot, wert] of Object.entries(STANDARD_AUSSTATTUNG)) {
    if (wert === null) continue;
    assert.ok(!ARTIKEL.some((a) => a.slot === slot && a.wert === wert),
      `${slot}: der Standardwert „${wert}\" steht im Regal`);
  }
  // Und jede Kategorie hat einen — auch die, die den Avatar nicht betreffen.
  for (const k of KATEGORIEN.filter((k) => k.slot)) {
    assert.ok(k.slot in STANDARD_AUSSTATTUNG, `${k.slot}: kein Standardwert`);
  }
  assert.ok(STIFTE[STANDARD_AUSSTATTUNG.stift], "der Standardstift fehlt");
});

test("getragen wird nur, was auch gekauft ist", () => {
  const verbogen = { ...leererBestand("max"), getragen: { grundfarbe: "pflaume", hut: "krone" } };
  assert.deepEqual(ausstattung(verbogen), STANDARD_AUSSTATTUNG);
});

test("ein Kauf legt sofort an, Ablegen gibt nichts zurück", () => {
  let b = leererBestand("max");
  b = mitKauf(b, "farbe_pflaume");
  assert.equal(ausstattung(b).grundfarbe, "pflaume");
  assert.equal(ausgegeben(b), 40);

  b = mitAblegen(b, "grundfarbe");
  assert.equal(ausstattung(b).grundfarbe, "schiefer");
  assert.equal(ausgegeben(b), 40, "Ablegen erstattet nichts");

  b = mitAnlegen(b, "farbe_pflaume");
  assert.equal(ausstattung(b).grundfarbe, "pflaume", "Wiederanlegen kostet nichts");
  assert.equal(ausgegeben(b), 40);
});

test("die Prüfung nennt die Lücke, nicht nur ein Nein", () => {
  const b = leererBestand("max");
  assert.deepEqual(pruefeKauf(b, 30, "farbe_ocker"), { ok: false, grund: "noch 10 Punkte" });
  assert.equal(pruefeKauf(b, 40, "farbe_ocker").ok, true);
  assert.equal(pruefeKauf(b, 999, "gibtsnicht").grund, "unbekannter Artikel");
  assert.equal(pruefeKauf(mitKauf(b, "farbe_ocker"), 999, "farbe_ocker").grund, "gehört dir schon");
  assert.equal(pruefeAnlegen(b, "farbe_ocker").grund, "noch nicht gekauft");
});

test("eine echte Belohnung wird zum Antrag, ein abgelehnter gibt die Punkte frei", () => {
  let b = mitKauf(leererBestand("max"), "kaffee");
  assert.equal(b.antraege.length, 1);
  assert.equal(b.antraege[0].status, "beantragt");
  assert.equal(ausgegeben(b), 300, "der offene Antrag bindet die Punkte");
  assert.deepEqual(ausstattung(b), STANDARD_AUSSTATTUNG, "am Avatar ändert er nichts");

  b = { ...b, antraege: [{ ...b.antraege[0], status: "abgelehnt" }] };
  assert.equal(ausgegeben(b), 0);
});

// ---------------------------------------------------------- Abzeichen ---

test("Abzeichen hängen an geleisteter Arbeit", () => {
  const keine = verdienteAbzeichen({});
  assert.deepEqual(keine.filter((a) => a.verdient), []);

  const zehn = verdienteAbzeichen({ abschluesse: 10 });
  assert.deepEqual(
    zehn.filter((a) => a.verdient).map((a) => a.id),
    ["erste", "zehn"],
  );
  assert.equal(verdienteAbzeichen({ verifiziert_passt: 10 }).find((a) => a.id === "passt10").verdient, true);
  assert.equal(verdienteAbzeichen({ sets_komplett: 1 }).find((a) => a.id === "set").verdient, true);
});

test("kein Abzeichen hängt an Tempo oder an der Zahl der Zweifel", () => {
  // Sonst lohnte sich Hetzen — oder die Unsicher-Kennzeichnung würde zur
  // Währung, und sie ist der einzige Kanal für echte Zweifel.
  const basis = { abschluesse: 12, sets_komplett: 1, serie_best: 2, verifiziert_passt: 3 };
  assert.deepEqual(
    verdienteAbzeichen({ ...basis, dauer_median: 900, unsicher: 0 }),
    verdienteAbzeichen({ ...basis, dauer_median: 5, unsicher: 99 }),
  );
});

test("die beste Serie überlebt eine Lücke", () => {
  const tag = (d, n) => Array.from({ length: n }, () => ({
    user: "max", anlass: "abschluss", punkte: 10, t: `2026-08-${d}T09:00:00Z`,
  }));
  const ledger = [
    ...tag("01", 3), ...tag("02", 3), ...tag("03", 3),   // drei am Stück
    ...tag("05", 3),                                     // Lücke am 04.
    ...tag("06", 2),                                     // zu wenig für einen Serientag
  ];
  assert.equal(besteSerie(ledger, "max"), 3);
  assert.equal(besteSerie(ledger, "anna"), 0);
});

test("jedes Abzeichen sagt, wofür es steht", () => {
  for (const a of ABZEICHEN) {
    assert.ok(a.name && a.wozu, `${a.id}: ohne Beschriftung`);
  }
});
