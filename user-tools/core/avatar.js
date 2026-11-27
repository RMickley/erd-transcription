// Der Avatar (Konzept 8.2) — erzeugt, nicht gezeichnet.
//
// Keine Avatar-Bibliothek: der Container hat keine Verbindung nach außen,
// und was hier gebraucht wird, ist eine Datei statt eines Pakets samt
// Abhängigkeitsbaum. Der Shop verkauft dadurch buchstäblich nur
// Parameterwerte — es gibt keine einzige Bilddatei im Abbild.
//
// Gezeichnet wird aus dem Formenvorrat der Chen-Notation: der Kopf ist ein
// Rechteck (Entität), die Schultern eine Raute (Beziehung), die Augen
// Ellipsen (Attribute), der ISA-Hut ein Dreieck, der Ohrring ein
// unterstrichenes Attribut (Primärschlüssel). Das ist kein Gag: wer das
// Werkzeug benutzt, lernt genau diese Zuordnung ohnehin, und der Avatar
// wiederholt sie beiläufig.
//
// SICHERHEIT: In dieses SVG fließt nie eine Zeichenkette von außen. Alle
// Werte stammen aus den Tabellen dieser Datei; unbekannte Schlüssel fallen
// auf den Standard zurück. Nur deshalb darf das Ergebnis im Browser per
// innerHTML eingehängt werden (dom.js: "nur für eigenes Markup"). Der
// Titel steht als Textknoten daneben, nicht im Bild.
//
// Läuft im Server, im Browser und im Shop-Dienst — reine Funktion, kein
// DOM, kein Dateizugriff, keine Zufallszahl.

// ---------------------------------------------------------------- Farben ---
// Sieben Töne, von denen einer von Anfang an da ist. Der Rest ist Ware.
// Gezeichnet wird ausschließlich in dieser einen Farbe mit verschiedenen
// Deckkräften — dadurch sitzt der Avatar auf hellem wie auf dunklem Grund,
// ohne dass es zwei Fassungen bräuchte.

export const GRUNDFARBEN = {
  schiefer: "#31527d",
  ocker: "#a5701d",
  tanne: "#3f7a4a",
  pflaume: "#7c3aed",
  ziegel: "#b42318",
  petrol: "#0f6b73",
  sand: "#8a6a4b",
};

// Dieselben sieben Töne, aufgehellt für den dunklen Grund — dieselbe
// Lösung, die `app.css` für die Typfarben hat. Ohne sie zeichnete ein
// schiefergrauer Avatar auf fast schwarzem Papier praktisch unsichtbar.
// Die Alternative wäre `light-dark()` im Attribut gewesen; das fällt in
// Browsern, die es nicht kennen, auf Schwarz zurück, und das ist ein
// schlechterer Ausfall als eine zweite Tabelle.
export const GRUNDFARBEN_DUNKEL = {
  schiefer: "#7ea7de",
  ocker: "#d9a95c",
  tanne: "#7bbd8b",
  pflaume: "#b294f7",
  ziegel: "#f0796b",
  petrol: "#5fb8c0",
  sand: "#c2a582",
};

export const STANDARD = {
  grundfarbe: "schiefer",
  frisur: "kurz",
  hut: "keiner",
  rahmen: "schlicht",
};

// ------------------------------------------------------------- Bausteine ---

const rein = (v) => String(v).replace(/[<>"&]/g, "");

const t = (tag, attrs = {}, kinder = "") => {
  const a = Object.entries(attrs)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => ` ${k}="${rein(v)}"`).join("");
  return kinder ? `<${tag}${a}>${kinder}</${tag}>` : `<${tag}${a}/>`;
};

const raute = (cx, cy, rx, ry, attrs) =>
  t("polygon", { points: `${cx},${cy - ry} ${cx + rx},${cy} ${cx},${cy + ry} ${cx - rx},${cy}`, ...attrs });

// Der Körper ist die Raute der Beziehung, mit einer Kante am Kopf — also
// buchstäblich ein Ausschnitt aus einem ERD: Entität, Kante, Beziehung.
//
// Zwei Versuche davor sind daran gescheitert, dass der Kopf durchscheinend
// ist (fill-opacity 0.14, damit die Figur auf hellem wie auf dunklem Grund
// sitzt): eine Raute, deren Spitze „hinter" dem Kopf sitzt, steht sichtbar
// mitten im Gesicht, und der abgeschnittene Rest davon sah aus wie ein
// Kegel. Das fällt beim Lesen des Codes nicht auf und beim ersten Hinsehen
// sofort — deshalb steht es hier.
const koerper = (f) =>
  t("path", { d: "M50,68 L50,71", stroke: f, "stroke-width": 2, "stroke-opacity": 0.6 })
  + raute(50, 84, 32, 13, {
    fill: f, "fill-opacity": 0.26, stroke: f, "stroke-opacity": 0.6, "stroke-width": 2,
  });

// ------------------------------------------------------------- Frisuren ---
// Alle liegen zwischen y=12 und y=34 und werden VOR dem Kopf gezeichnet:
// der Kopf deckt den unteren Rand ab, sonst müsste jede Frisur ihn selbst
// sauber abschließen.

export const FRISUREN = {
  kurz: (f) => t("path", {
    d: "M25,33 C27,13 73,13 75,33 C66,25 34,25 25,33 Z",
    fill: f, "fill-opacity": 0.72,
  }),
  // Eine Welle muss auch OBEN wellig sein — mit glatter Kuppe und nur
  // gewelltem Saum war sie von „kurz" nicht zu unterscheiden.
  welle: (f) => t("path", {
    d: "M24,32 C24,20 32,16 39,20 C44,11 57,11 62,20 C69,15 77,21 76,32 "
      + "C70,26 62,29 57,25 C50,31 42,24 36,28 C31,31 27,29 24,32 Z",
    fill: f, "fill-opacity": 0.72,
  }),
  locken: (f) => [30, 40, 50, 60, 70]
    .map((cx, i) => t("circle", { cx, cy: i % 2 ? 22 : 25, r: 8.5, fill: f, "fill-opacity": 0.62 })).join(""),
  // Ein Scheitel ist eine Kante, keine Linie: die eine Hälfte liegt höher
  // als die andere, sonst ist es dieselbe Frisur mit einem Strich darauf.
  scheitel: (f) =>
    t("path", { d: "M25,33 C26,17 44,12 52,14 C50,20 46,26 25,33 Z", fill: f, "fill-opacity": 0.78 })
    + t("path", { d: "M52,14 C64,13 74,20 75,33 C69,24 60,20 52,14 Z", fill: f, "fill-opacity": 0.6 }),
  stachel: (f) => t("polygon", {
    points: "26,33 32,14 38,28 44,11 50,26 56,12 62,28 68,15 74,33",
    fill: f, "fill-opacity": 0.68,
  }),
  zopf: (f) =>
    t("path", { d: "M25,33 C27,13 73,13 75,33 C66,25 34,25 25,33 Z", fill: f, "fill-opacity": 0.72 })
    + t("ellipse", { cx: 79, cy: 42, rx: 5, ry: 6, fill: f, "fill-opacity": 0.55 })
    + t("ellipse", { cx: 79, cy: 52, rx: 4.4, ry: 5.4, fill: f, "fill-opacity": 0.55 })
    + t("ellipse", { cx: 79, cy: 61, rx: 3.6, ry: 4.4, fill: f, "fill-opacity": 0.55 }),
};

// ------------------------------------------------ Kopfbedeckung, Zubehör ---
// Nach dem Gesicht gezeichnet — die Brille liegt über den Augen.

export const HUETE = {
  keiner: () => "",
  krone: (f) =>
    [38, 50, 62].map((cx) => raute(cx, 14, 6, 8, { fill: f, "fill-opacity": 0.55, stroke: f, "stroke-width": 1.6 })).join("")
    + t("rect", { x: 32, y: 20, width: 36, height: 4, rx: 2, fill: f, "fill-opacity": 0.75 }),
  brille: (f) =>
    t("circle", { cx: 41, cy: 44, r: 8.5, fill: "none", stroke: f, "stroke-width": 2 })
    + t("circle", { cx: 59, cy: 44, r: 8.5, fill: "none", stroke: f, "stroke-width": 2 })
    + t("path", { d: "M49.5,44 L50.5,44 M32.5,42 L27,39 M67.5,42 L73,39", stroke: f, "stroke-width": 2, fill: "none" }),
  isa: (f) =>
    t("polygon", { points: "50,6 69,27 31,27", fill: f, "fill-opacity": 0.45, stroke: f, "stroke-width": 2 })
    + t("rect", { x: 26, y: 26, width: 48, height: 3.4, rx: 1.7, fill: f, "fill-opacity": 0.8 }),
  kopfhoerer: (f) =>
    t("path", { d: "M24,44 A26,26 0 0 1 76,44", fill: "none", stroke: f, "stroke-width": 3.4 })
    + t("rect", { x: 19, y: 40, width: 9, height: 17, rx: 4, fill: f, "fill-opacity": 0.7 })
    + t("rect", { x: 72, y: 40, width: 9, height: 17, rx: 4, fill: f, "fill-opacity": 0.7 }),
  // Ein Attribut am Ohr, unterstrichen — also ein Primärschlüssel.
  schluessel: (f) =>
    t("path", { d: "M73,50 L77,50", stroke: f, "stroke-width": 1.6 })
    + t("ellipse", { cx: 84, cy: 50, rx: 6.4, ry: 4.6, fill: f, "fill-opacity": 0.16, stroke: f, "stroke-width": 1.6 })
    + t("path", { d: "M77.6,57 L90.4,57", stroke: f, "stroke-width": 1.6 }),
};

// ---------------------------------------------------- Hintergrund, Rahmen ---
// Werden VOR allem anderen gezeichnet. Der schlichte Rahmen ist immer da;
// die gekauften legen sich darüber.

const grundrahmen = (f) =>
  t("rect", { x: 1.6, y: 1.6, width: 96.8, height: 96.8, rx: 13, fill: f, "fill-opacity": 0.09, stroke: f, "stroke-opacity": 0.34, "stroke-width": 1.6 });

export const RAHMEN = {
  schlicht: (f) => grundrahmen(f),
  raster: (f) => grundrahmen(f)
    + [14, 27, 40, 53, 66, 79, 92].map((v) =>
      t("path", { d: `M${v},4 L${v},96 M4,${v} L96,${v}`, stroke: f, "stroke-opacity": 0.13, "stroke-width": 0.8 })).join(""),
  // Doppelter Rand: eine schwache Entität.
  doppelrand: (f) => grundrahmen(f)
    + t("rect", { x: 6, y: 6, width: 88, height: 88, rx: 9, fill: "none", stroke: f, "stroke-opacity": 0.42, "stroke-width": 1.4 }),
  ecken: (f) => grundrahmen(f)
    + [["n", 11, 15], ["m", 89, 15], ["1", 11, 92], ["n", 89, 92]].map(([wort, x, y]) =>
      t("text", {
        x, y, fill: f, "fill-opacity": 0.45, "font-size": 10, "text-anchor": "middle",
        "font-family": "ui-monospace, monospace",
      }, wort)).join(""),
  strahlen: (f) => grundrahmen(f)
    + Array.from({ length: 12 }, (_, i) => {
      const w = (i * Math.PI) / 6;
      const x1 = 50 + Math.cos(w) * 26; const y1 = 46 + Math.sin(w) * 26;
      const x2 = 50 + Math.cos(w) * 48; const y2 = 46 + Math.sin(w) * 48;
      return t("path", {
        d: `M${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}`,
        stroke: f, "stroke-opacity": 0.16, "stroke-width": 1.6,
      });
    }).join(""),
};

// ----------------------------------------------------------------- Figur ---

export function normalisiereAusstattung(a = {}) {
  return {
    grundfarbe: GRUNDFARBEN[a.grundfarbe] ? a.grundfarbe : STANDARD.grundfarbe,
    frisur: FRISUREN[a.frisur] ? a.frisur : STANDARD.frisur,
    hut: HUETE[a.hut] ? a.hut : STANDARD.hut,
    rahmen: RAHMEN[a.rahmen] ? a.rahmen : STANDARD.rahmen,
  };
}

export function avatarSvg(ausstattung = {}, { groesse = 96, titel = null, dunkel = false } = {}) {
  const a = normalisiereAusstattung(ausstattung);
  const f = (dunkel ? GRUNDFARBEN_DUNKEL : GRUNDFARBEN)[a.grundfarbe];

  const figur =
    koerper(f)
    + FRISUREN[a.frisur](f)
    // Kopf: eine Entität.
    + t("rect", { x: 27, y: 22, width: 46, height: 46, rx: 7, fill: f, "fill-opacity": 0.14, stroke: f, "stroke-width": 2.4 })
    // Augen: zwei Attribute.
    + t("ellipse", { cx: 41, cy: 44, rx: 5.4, ry: 4, fill: f, "fill-opacity": 0.1, stroke: f, "stroke-width": 1.5 })
    + t("ellipse", { cx: 59, cy: 44, rx: 5.4, ry: 4, fill: f, "fill-opacity": 0.1, stroke: f, "stroke-width": 1.5 })
    + t("circle", { cx: 41, cy: 44, r: 1.9, fill: f })
    + t("circle", { cx: 59, cy: 44, r: 1.9, fill: f })
    + t("path", { d: "M43,57 Q50,62 57,57", fill: "none", stroke: f, "stroke-width": 2, "stroke-linecap": "round" })
    + HUETE[a.hut](f);

  // `titel` ist nur die Beschriftung fürs Vorlesen — sichtbar steht er als
  // Textknoten neben dem Bild, nicht darin.
  const beschriftung = titel ? `Avatar, ${rein(titel)}` : "Avatar";

  return t("svg", {
    xmlns: "http://www.w3.org/2000/svg",
    viewBox: "0 0 100 100",
    width: groesse,
    height: groesse,
    role: "img",
    "aria-label": beschriftung,
    class: "avatar",
  }, RAHMEN[a.rahmen](f) + figur);
}
