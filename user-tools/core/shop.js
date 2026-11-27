// Der Artikelbestand (Konzept 8.2).
//
// Reine Daten und reine Funktionen. Diese Datei ist zusammen mit
// `avatar.js` und dem Kontostand aus `points.js` alles, was der
// Shop-Dienst vom übrigen Bestand kennt — er hat keinen Zugriff auf
// `server/`, keinen auf `/out` und keine Zeile Erfassungslogik
// (Konzept 9.1).
//
// DIMENSIONIERUNG: 33 Artikel, zusammen 2.860 Punkte, bei rund 2.900
// verdienbaren über das ganze Vorhaben. Rund neun von zehn Dingen sind
// damit erreichbar — genug Auswahl, dass man sich entscheiden muss, aber
// niemand steht am Ende vor einem halbleeren Schrank. Der erste Kauf ist
// nach drei bis vier Einsendungen möglich, damit die Mechanik verstanden
// wird, solange sie noch etwas nützt.
//
// HARTE REGEL: verkauft wird nur Zierrat, nie Bedienkomfort. Dunkelmodus,
// Schriftgröße, Tastenkürzel und sichtbarer Fokus sind von Anfang an da.
// Ergonomie hinter Punkte zu sperren, macht das Werkzeug für den, der damit
// arbeiten muss, schlechter. Wer hier einen Artikel ergänzt, prüft zuerst,
// auf welcher Seite dieser Regel er steht.

// Jede Kategorie hat einen Standardwert, der nichts kostet und immer da
// ist — sonst stünde der Avatar beim ersten Anmelden ohne Farbe da und der
// Shop verkaufte die Grundausstattung statt Zierrat.
export const STANDARD_AUSSTATTUNG = {
  grundfarbe: "schiefer",
  frisur: "kurz",
  hut: "keiner",
  rahmen: "schlicht",
  konfetti: "quadrate",
  stift: "typfarbe",
  titel: null,
};

export const KATEGORIEN = [
  { slot: "grundfarbe", name: "Grundfarben", hinweis: "die Farbe, in der alles gezeichnet wird" },
  { slot: "frisur", name: "Frisuren", hinweis: null },
  { slot: "hut", name: "Kopfbedeckung und Zubehör", hinweis: null },
  { slot: "rahmen", name: "Hintergrund und Rahmen", hinweis: null },
  { slot: "konfetti", name: "Konfetti", hinweis: "fliegt beim Abschließen" },
  { slot: "stift", name: "Marker und Stifte", hinweis: "die Markierungsspur im Bild" },
  { slot: "titel", name: "Titel", hinweis: "steht unter dem Namen" },
  { slot: null, name: "Echte Belohnungen", hinweis: "erzeugt einen Antrag, der bestätigt wird" },
];

// wert = der Parameterwert, der beim Anlegen in die Ausstattung wandert.
export const ARTIKEL = [
  { id: "farbe_ocker", slot: "grundfarbe", wert: "ocker", name: "Ocker", preis: 40 },
  { id: "farbe_tanne", slot: "grundfarbe", wert: "tanne", name: "Tanne", preis: 40 },
  { id: "farbe_pflaume", slot: "grundfarbe", wert: "pflaume", name: "Pflaume", preis: 40 },
  { id: "farbe_ziegel", slot: "grundfarbe", wert: "ziegel", name: "Ziegel", preis: 40 },
  { id: "farbe_petrol", slot: "grundfarbe", wert: "petrol", name: "Petrol", preis: 40 },
  { id: "farbe_sand", slot: "grundfarbe", wert: "sand", name: "Sand", preis: 40 },

  { id: "frisur_welle", slot: "frisur", wert: "welle", name: "Welle", preis: 80 },
  { id: "frisur_locken", slot: "frisur", wert: "locken", name: "Locken", preis: 80 },
  { id: "frisur_scheitel", slot: "frisur", wert: "scheitel", name: "Scheitel", preis: 80 },
  { id: "frisur_stachel", slot: "frisur", wert: "stachel", name: "Stachel", preis: 80 },
  { id: "frisur_zopf", slot: "frisur", wert: "zopf", name: "Zopf", preis: 80 },

  { id: "hut_krone", slot: "hut", wert: "krone", name: "Kardinalitätskrone", preis: 120 },
  { id: "hut_brille", slot: "hut", wert: "brille", name: "Brille", preis: 120 },
  { id: "hut_isa", slot: "hut", wert: "isa", name: "ISA-Hut", preis: 120 },
  { id: "hut_kopfhoerer", slot: "hut", wert: "kopfhoerer", name: "Kopfhörer", preis: 120 },
  { id: "hut_schluessel", slot: "hut", wert: "schluessel", name: "Schlüsselohrring", preis: 120 },

  { id: "rahmen_raster", slot: "rahmen", wert: "raster", name: "Raster", preis: 150 },
  { id: "rahmen_doppelrand", slot: "rahmen", wert: "doppelrand", name: "Doppelrand", preis: 150 },
  { id: "rahmen_ecken", slot: "rahmen", wert: "ecken", name: "Kardinalitäten", preis: 150 },
  { id: "rahmen_strahlen", slot: "rahmen", wert: "strahlen", name: "Strahlen", preis: 150 },

  { id: "konfetti_rauten", slot: "konfetti", wert: "rauten", name: "Rauten", preis: 100 },
  { id: "konfetti_ellipsen", slot: "konfetti", wert: "ellipsen", name: "Ellipsen", preis: 100 },
  { id: "konfetti_dreiecke", slot: "konfetti", wert: "dreiecke", name: "Dreiecke", preis: 100 },

  { id: "stift_feinliner", slot: "stift", wert: "feinliner", name: "Feinliner", preis: 90 },
  { id: "stift_filzstift", slot: "stift", wert: "filzstift", name: "Filzstift", preis: 90 },
  { id: "stift_textmarker", slot: "stift", wert: "textmarker", name: "Textmarker", preis: 90 },
  { id: "stift_rotstift", slot: "stift", wert: "rotstift", name: "Rotstift", preis: 90 },

  { id: "titel_raute", slot: "titel", wert: "Rautenschleifer", name: "Rautenschleifer", preis: 60 },
  { id: "titel_kardinal", slot: "titel", wert: "Kardinalitätsdeuter", name: "Kardinalitätsdeuter", preis: 60 },
  { id: "titel_attribut", slot: "titel", wert: "Attributsammler", name: "Attributsammler", preis: 60 },
  { id: "titel_notation", slot: "titel", wert: "Notationswart", name: "Notationswart", preis: 60 },
  { id: "titel_schwach", slot: "titel", wert: "Schwache Entität", name: "Schwache Entität", preis: 60 },
  { id: "titel_vertrauen", slot: "titel", wert: "Erfasser des Vertrauens", name: "Erfasser des Vertrauens", preis: 60 },

  // Echte Belohnungen (Konzept 8.2). Eine Einlösung erzeugt ohnehin nur
  // einen Antrag, der bestätigt wird — daneben eine echte Sache zu stellen,
  // ist deshalb genau eine Zeile. Sie zieht aus demselben Topf: wer Kaffee
  // will, verzichtet auf zwei Frisuren. Das ist beabsichtigt.
  { id: "kaffee", slot: null, art: "echt", name: "Kaffee geht auf mich", preis: 300 },
];

const ARTIKEL_NACH_ID = new Map(ARTIKEL.map((a) => [a.id, a]));
export const artikel = (id) => ARTIKEL_NACH_ID.get(String(id)) || null;
export const istZierrat = (a) => !!a && a.art !== "echt";

export const SUMME_ZIERRAT = ARTIKEL.filter(istZierrat).reduce((s, a) => s + a.preis, 0);
export const ANZAHL_ZIERRAT = ARTIKEL.filter(istZierrat).length;

export const artikelZuSlot = (slot) => ARTIKEL.filter((a) => a.slot === slot);

// -------------------------------------------------------------- Wirkung ---
// Was ein gekaufter Wert außerhalb des Avatars bedeutet. Steht hier und
// nicht in der Oberfläche, damit Erfassung und Shop dieselbe Vorschau
// zeigen.

export const KONFETTI_FORMEN = {
  quadrate: "quadrat",
  rauten: "raute",
  ellipsen: "ellipse",
  dreiecke: "dreieck",
};

// `farbe: null` heißt: der Strich behält die Typfarbe seines Elements —
// dieselbe Farbe wie in Liste, Leiter und Graph. Das ist der Standard und
// bleibt es; ein gekaufter Stift ändert Strichbreite und Deckkraft, der
// Rotstift zusätzlich die Farbe.
export const STIFTE = {
  typfarbe: { breite: 3, deckkraft: 1, kappe: "round", farbe: null },
  feinliner: { breite: 1.6, deckkraft: 1, kappe: "round", farbe: null },
  filzstift: { breite: 5.5, deckkraft: 1, kappe: "round", farbe: null },
  textmarker: { breite: 13, deckkraft: 0.42, kappe: "butt", farbe: null },
  rotstift: { breite: 3, deckkraft: 1, kappe: "round", farbe: "#c0392b" },
};

// -------------------------------------------------------------- Bestand ---
// Der Bestand ist die Datei, die der Shop-Dienst schreibt — und die
// einzige, die er schreibt.

export const leererBestand = (user) => ({
  schema: "erfassung.bestand.v1",
  user,
  gekauft: {},                 // id -> { t, preis }
  getragen: {},                // slot -> wert
  antraege: [],                // { id, t, preis, status }
});

// Ausgegeben ist, was gekauft wurde, plus was in einem offenen oder
// eingelösten Antrag steckt. Ein abgelehnter Antrag gibt die Punkte
// zurück, indem er aus der Liste verschwindet.
export function ausgegeben(bestand) {
  const kaeufe = Object.values(bestand?.gekauft || {})
    .reduce((s, e) => s + (Number(e?.preis) || 0), 0);
  const antraege = (bestand?.antraege || [])
    .filter((a) => a.status !== "abgelehnt")
    .reduce((s, a) => s + (Number(a?.preis) || 0), 0);
  return kaeufe + antraege;
}

// Die tatsächlich getragene Ausstattung: Standard, überschrieben von dem,
// was angelegt UND gekauft ist. Die Besitzprüfung steht hier und nicht nur
// beim Anlegen, damit eine von Hand verbogene Bestandsdatei nicht dazu
// führt, dass jemand ungekaufte Ware trägt.
export function ausstattung(bestand) {
  const out = { ...STANDARD_AUSSTATTUNG };
  for (const [slot, wert] of Object.entries(bestand?.getragen || {})) {
    const a = ARTIKEL.find((x) => x.slot === slot && x.wert === wert);
    if (!a) continue;
    if (!bestand?.gekauft?.[a.id]) continue;
    out[slot] = wert;
  }
  return out;
}

const gehoert = (bestand, id) => !!bestand?.gekauft?.[id];

// ------------------------------------------------------------- Prüfungen ---
// Beide geben `{ ok, grund }` zurück statt zu werfen: der Shop soll den
// Grund anzeigen können ("noch 40 Punkte"), nicht nur scheitern.

export function pruefeKauf(bestand, stand, id) {
  const a = artikel(id);
  if (!a) return { ok: false, grund: "unbekannter Artikel" };
  if (istZierrat(a) && gehoert(bestand, id)) return { ok: false, grund: "gehört dir schon" };
  if (!istZierrat(a) && (bestand?.antraege || []).some((x) => x.id === id && x.status === "beantragt")) {
    return { ok: false, grund: "Antrag läuft schon" };
  }
  if (stand < a.preis) return { ok: false, grund: `noch ${a.preis - stand} Punkte` };
  return { ok: true, artikel: a };
}

export function pruefeAnlegen(bestand, id) {
  const a = artikel(id);
  if (!a || !a.slot) return { ok: false, grund: "nichts zum Anlegen" };
  if (!gehoert(bestand, id)) return { ok: false, grund: "noch nicht gekauft" };
  return { ok: true, artikel: a };
}

// Alles ist dauerhaft, nichts verbraucht sich, keine Losboxen: ein Kauf
// hängt den Artikel an und rührt sonst nichts an.
export function mitKauf(bestand, id, jetzt = new Date()) {
  const a = artikel(id);
  const neu = { ...bestand, gekauft: { ...bestand.gekauft }, antraege: [...(bestand.antraege || [])] };
  const t = jetzt.toISOString().replace(/\.\d{3}Z$/, "Z");
  if (istZierrat(a)) {
    neu.gekauft[a.id] = { t, preis: a.preis };
    // Gekauftes wird sofort getragen — wer etwas freischaltet, will es
    // sehen, und der Moment der Freischaltung ist der einzige, der in
    // diesem Werkzeug ausdrücklich stehenbleiben darf (Konzept 8.3).
    if (a.slot) neu.getragen = { ...bestand.getragen, [a.slot]: a.wert };
  } else {
    neu.antraege.push({ id: a.id, t, preis: a.preis, status: "beantragt" });
  }
  return neu;
}

export const mitAnlegen = (bestand, id) => {
  const a = artikel(id);
  return { ...bestand, getragen: { ...bestand.getragen, [a.slot]: a.wert } };
};

// Zurück auf den Standardwert. Kostet nichts und gibt nichts zurück —
// Gekauftes bleibt gekauft.
export const mitAblegen = (bestand, slot) => {
  const getragen = { ...bestand.getragen };
  delete getragen[slot];
  return { ...bestand, getragen };
};
