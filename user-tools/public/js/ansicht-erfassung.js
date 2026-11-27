// Die Erfassungsseite (Konzept 6.1).
//
// Zwei Spalten. Links das Diagramm, groß und ortsfest. Rechts die Liste der
// Elemente aus der Musterlösung, das aktive Element aufgeklappt mit seinem
// Editor. Darüber ein schmaler Streifen mit Fortschritt und Speicherzustand.
// Der Live-Graph sitzt einklappbar darunter.
//
// Kein Spielkram auf dieser Seite (Konzept 8.3): keine Punkte, kein Avatar,
// keine Abzeichen. Hier zählt nur das Diagramm.

import { h, fill, seit } from "./dom.js";
import { api } from "./api.js";
import { erfassungAnlegen } from "./erfassung.js";
import { zeichneListe } from "./liste.js";
import { erstelleBuehne } from "./buehne.js";
import { erstelleGraph } from "./graph.js";
import { tastenAnhaengen } from "./tasten.js";
import { zeigeHilfe, zeigeAbschluss, zeigeBilanz, zeigeZurueckstellen, konfetti } from "./tafeln.js";
import { ausstattungJetzt, stiftWerte } from "./zierrat.js";
import { CONFIRMED, DROPPED, OPEN } from "../core/model.js";

const TYP_FARBE = {
  entity: "var(--typ-entity)",
  relationship: "var(--typ-relationship)",
  isa: "var(--typ-isa)",
};

export async function ansichtErfassung(wurzel, { task, id, gehZu }) {
  fill(wurzel, h("p", { class: "leer", style: "padding:26px", text: "lade …" }));

  let daten;
  try {
    daten = await api.item(task, id);
  } catch (ex) {
    fill(wurzel, h("div", { class: "schleuse" },
      h("h1", { text: "Einsendung nicht erreichbar" }),
      h("p", { class: "lead", text: ex.message }),
      h("button", { onclick: () => gehZu("#/") }, "zur Warteschlange")));
    return () => {};
  }

  // Das Einzige, was von Etappe 4 auf diese Seite durchschlägt: womit
  // gezeichnet wird und was beim Abschließen fliegt. Beides steht aus dem
  // localStorage sofort zur Verfügung (zierrat.js) — die Erfassungsseite
  // stellt dafür keine Anfrage und wartet auf keinen Shop.
  const ausstattung = ausstattungJetzt();

  const ui = {
    werkzeug: "marker",
    ergaenzenKind: "entity",
    haeufig: [],
    leertaste: false,
    stift: stiftWerte(ausstattung),
    neuzeichnen: () => zeichne(),
  };

  const erf = erfassungAnlegen({
    task, id,
    reference: daten.reference,
    draft: daten.draft,
    onChange: (bereich) => zeichne(bereich),
  });

  // ------------------------------------------------------------ Gerüst ---

  const streifen = h("div", { class: "streifen" });
  const buehneFeld = h("div", { class: "buehne-feld" });
  const buehneWurzel = h("div", { style: "position:relative;overflow:hidden;min-height:0" });
  const werkzeugleiste = h("div", { class: "werkzeugleiste" });
  const listenWurzel = h("div", { class: "spalte-lauf" });
  const graph = erstelleGraph({ erf });

  buehneFeld.append(buehneWurzel, werkzeugleiste);
  fill(wurzel, h("div", { class: "rahmen" },
    streifen,
    h("div", { class: "werk" },
      buehneFeld,
      h("div", { class: "spalte" }, listenWurzel, graph.knoten))));

  // Die Lupe ist ein ortsfester Knoten, kein Teil des Neubaus: der Zoomstand
  // ändert sich bei jedem Rad- und Schiebeschritt, und die ganze Leiste
  // dafür neu zu bauen nähme dem gerade gedrückten Knopf den Fokus und
  // ruckelte sichtbar — mit der größeren Leiste erst recht.
  const lupe = h("span", { class: "lupe" });
  const zeichneLupe = (k) => { lupe.textContent = `${Math.round(k * 100)} %`; };

  const buehne = erstelleBuehne({
    wurzel: buehneWurzel, erf, ui,
    onZoom: zeichneLupe,
  });
  buehne.setzeBild(daten.png_url);
  buehne.setzeWerkzeug(ui.werkzeug);

  // ------------------------------------------------------------ Zeichnen ---

  // Gegen Wiedereintritt gesichert: das Entfernen eines fokussierten Feldes
  // löst `blur` aus, und ein Blur-Handler, der den Zustand anfasst, würde
  // mitten im Neubau ein zweites Neuzeichnen starten. Das Ergebnis war ein
  // abgebrochenes `replaceChildren` und eine halb aufgebaute Liste. Statt
  // dessen wird gemerkt, dass noch etwas nachkommt, und einmal nachgelegt.
  let zeichnetGerade = false;
  let nachschlag = false;

  function zeichne(bereich = "alles") {
    if (bereich === "streifen" && !zeichnetGerade) { zeichneStreifen(); return; }
    if (zeichnetGerade) { nachschlag = true; return; }

    zeichnetGerade = true;
    try {
      let runden = 0;
      do {
        nachschlag = false;
        zeichneStreifen();
        zeichneListe(listenWurzel, erf, ui);
        zeichneWerkzeugleiste();
        buehne.zeichne();
        graph.zeichne();
      } while (nachschlag && ++runden < 3);
    } finally {
      zeichnetGerade = false;
    }
  }

  // Fortschritt (Konzept 7). Kein Zähler "14 von 31", der bei jeder
  // Ergänzung nach oben rutscht: der Nenner ist die Musterlösung und damit
  // fest, Ergänzungen stehen als eigener Zähler daneben. Der Balken kann
  // dadurch nicht rückwärts laufen.
  function zeichneStreifen() {
    const p = erf.fortschritt();
    const aktiv = erf.aktiv();
    const gespeichert = erf.fehler()
      ? `nicht gespeichert — ${erf.fehler()}`
      : erf.ungespeichert()
        ? "ungespeichert"
        : erf.gespeichertAm() ? `gespeichert · ${seit(erf.gespeichertAm())}` : "";

    fill(streifen,
      h("button", { class: "zurueck-knopf", title: "zur Warteschlange", onclick: () => gehZu("#/") }, "←"),
      h("span", { class: "uid", text: erf.uid }),

      // Eine Sprosse je Element der Musterlösung — der Streifen sagt damit
      // nicht nur, WIE VIEL entschieden ist, sondern auch WO die Lücken
      // sind und von welcher Art sie sind.
      h("div", { class: "leiter", role: "group", "aria-label": "Fortschritt der Musterlösung" },
        erf.elemente().filter((i) => !i.added).map((i) => h("button", {
          class: ["sprosse", `ist-${i.status || OPEN}`, i.id === aktiv ? "ist-aktiv" : "",
            i.uncertain ? "ist-unsicher" : ""].filter(Boolean).join(" "),
          style: `color:${TYP_FARBE[i.kind] || "var(--typ-attribute)"}`,
          title: `${i.name || i.id} — ${zustandswort(i.status)}`,
          onclick: () => erf.setzeAktiv(i.id),
        }))),

      h("span", { class: "zaehler" },
        h("b", { text: `${p.decided}` }), ` von ${p.total}`,
        p.added ? h("span", { class: "plus", text: ` · +${p.added} ergänzt` }) : null,
        p.uncertain ? h("span", { style: "color:var(--unsicher)", text: ` · ${p.uncertain} unsicher` }) : null),

      h("span", { class: "schub" }),
      h("span", { class: `speicher${erf.fehler() ? " ist-fehler" : ""}`, text: gespeichert }),
      h("button", { onclick: () => zeigeHilfe(), title: "Tastenkürzel" }, "?"),
      h("button", { onclick: () => abschluss() }, "abschließen",
        h("span", { class: "kappe", text: "Strg+Enter" })),
    );
  }

  function zeichneWerkzeugleiste() {
    fill(werkzeugleiste,
      ...[["schieben", "Verschieben", "P"], ["marker", "Marker", "M"], ["radierer", "Radierer", "E"]]
        .map(([w, wort, kappe]) => h("button", {
          class: ui.werkzeug === w ? "an" : "",
          onclick: () => { buehne.setzeWerkzeug(w); zeichneWerkzeugleiste(); },
        }, wort, h("span", { class: "kappe", text: kappe }))),
      h("span", { class: "schub" }),
      h("button", { onclick: () => buehne.zoom(1 / 1.3), title: "kleiner" }, "−"),
      h("button", { onclick: () => buehne.zoom(1.3), title: "größer" }, "+"),
      h("button", { onclick: () => buehne.passend() }, "einpassen"),
      lupe,
    );
    zeichneLupe(buehne.stufe());
  }

  const zustandswort = (s) => (s === CONFIRMED ? "bestätigt" : s === DROPPED ? "gestrichen" : "offen");

  // ---------------------------------------------------------- Abschluss ---

  async function abschluss() {
    zeigeAbschluss(erf, async (ergebnis) => {
      konfetti(ausstattung);
      zeigeBilanz(ergebnis, async (wohin) => {
        if (wohin === "liste") { gehZu("#/"); return; }
        const naechste = await naechsteOffene();
        gehZu(naechste ? `#/e/${naechste}` : "#/");
      }, ausstattung);
    });
  }

  async function naechsteOffene() {
    try {
      const q = await api.queue();
      const treffer = q.items.find((i) =>
        (i.state === "offen" || i.state === "in_arbeit") && i.uid !== erf.uid && i.has_image);
      return treffer?.uid || null;
    } catch { return null; }
  }

  // ----------------------------------------------------------- Tastatur ---

  const loesen = tastenAnhaengen({
    erf, ui,
    fokus: (fk) => {
      const feld = listenWurzel.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
      if (feld) { feld.focus(); feld.select?.(); }
    },
    werkzeug: (w) => { buehne.setzeWerkzeug(w); zeichneWerkzeugleiste(); },
    graph: () => { graph.knoten.open = !graph.knoten.open; },
    hilfe: zeigeHilfe,
    abschluss,
    zurueckstellen: () => zeigeZurueckstellen(erf, () => gehZu("#/")),
    schliessen: () => document.activeElement?.blur?.(),
  });

  // Der letzte Entwurf soll auch dann noch rausgehen, wenn der Tab zugeht.
  const beiVerstecken = () => erf.abschiedsgruss();
  window.addEventListener("pagehide", beiVerstecken);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") beiVerstecken();
  });

  // Die Zeitangabe "gespeichert · vor 3 min" muss von selbst altern.
  const ticker = setInterval(() => { if (!erf.ungespeichert()) zeichneStreifen(); }, 20000);

  // Schnellergänzung: einmal beim Öffnen holen. Sie ändert sich nur, wenn
  // eine andere Einsendung abgeschlossen wird — nicht während dieser hier.
  api.haeufig(task, id)
    .then((h) => { ui.haeufig = h.kandidaten || []; zeichne(); })
    .catch(() => { /* ohne Kürzel geht es auch */ });

  zeichne();

  return () => {
    loesen();
    clearInterval(ticker);
    window.removeEventListener("pagehide", beiVerstecken);
    erf.speichern();
  };
}
