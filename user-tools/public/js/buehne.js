// Die Bildfläche (Konzept 5.1: `ImageStage`).
//
// Links, groß und ortsfest. Verschieben, Zoomen, Marker, Radierer — mit
// eigener Markierungsspur je Element: ein Strich gehört dem Element, das
// beim Zeichnen aktiv war, und trägt dessen Typfarbe. Beim Durchgehen der
// Liste leuchtet damit auf, was man beim letzten Mal an dieser Stelle
// markiert hat.
//
// Die Striche liegen in Bildkoordinaten (Pixel des Originals), nicht in
// Bildschirmkoordinaten — sonst wanderten sie beim Zoomen weg. Sie gehören
// zum Entwurf und sind Arbeitsspur, keine Ausgabe: `denormalizeToWire`
// kennt sie nicht, und mit dem Abschließen fallen sie samt draft.json weg.

import { h, svg } from "./dom.js";

const MIN_ZOOM = 0.08;
const MAX_ZOOM = 14;
const RADIER_RADIUS = 14;      // in Bildpixeln

const FARBE = {
  entity: "#31527d", relationship: "#a5701d", isa: "#3f7a4a",
};

export function erstelleBuehne({ wurzel, erf, ui, onZoom }) {
  let sicht = { x: 0, y: 0, k: 1 };
  let natur = { w: 0, h: 0 };
  let zug = null;              // laufender Strich oder Verschiebung
  let radiert = new Set();     // während des Radierens vorgemerkt

  const bild = h("img", { alt: "Einsendung" });
  const lage = svg("svg");
  const inhalt = h("div", { class: "buehne-inhalt" }, bild, lage);
  const flaeche = h("div", { class: "buehne" }, inhalt);
  wurzel.replaceChildren(flaeche);

  // Das Bild darf keine Drag-Quelle sein, sonst zieht man in Firefox das
  // Bild statt einen Strich: der native Drag bricht den laufenden Zug per
  // `pointercancel` ab. Drei Sicherungen, weil jede für sich ausfällt —
  // `-webkit-user-drag` (app.css) kennt Firefox nicht, `draggable` geht
  // nicht durch `h()` (dort fällt jedes `false` weg), und `dragstart` fängt
  // auch, was das Bild überhaupt nicht ist.
  bild.draggable = false;
  flaeche.addEventListener("dragstart", (ev) => ev.preventDefault());

  bild.addEventListener("load", () => {
    natur = { w: bild.naturalWidth, h: bild.naturalHeight };
    lage.setAttribute("viewBox", `0 0 ${natur.w} ${natur.h}`);
    lage.setAttribute("width", natur.w);
    lage.setAttribute("height", natur.h);
    passend();
  });
  bild.addEventListener("error", () => {
    flaeche.append(h("div", { class: "kein-bild", text: "Für diese Einsendung liegt kein Bild unter DATA_DIR." }));
  });

  // ------------------------------------------------------------ Sicht ---

  // Die Strichbreite hängt am Zoom (`strichPfad`), also muss ein Zoomschritt
  // die Lage neu zeichnen — ein Schiebeschritt aber nicht, sonst würde bei
  // jedem Mausrucken die ganze Spur neu gebaut. Deshalb die Marke: verglichen
  // wird der Maßstab, nicht die Verschiebung.
  let gezeichnetBei = null;

  function anwenden() {
    inhalt.style.transform = `translate(${sicht.x}px, ${sicht.y}px) scale(${sicht.k})`;
    if (sicht.k !== gezeichnetBei) zeichneLage();
    onZoom?.(sicht.k);
  }

  function passend() {
    if (!natur.w) return;
    const r = flaeche.getBoundingClientRect();
    const k = Math.min(r.width / natur.w, r.height / natur.h) * 0.96;
    sicht = { k, x: (r.width - natur.w * k) / 2, y: (r.height - natur.h * k) / 2 };
    anwenden();
  }

  function zoomeUm(faktor, mx, my) {
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, sicht.k * faktor));
    const echt = k / sicht.k;
    sicht = { k, x: mx - (mx - sicht.x) * echt, y: my - (my - sicht.y) * echt };
    anwenden();
  }

  // Bildschirm -> Bildkoordinaten.
  const zuBild = (ev) => {
    const r = flaeche.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left - sicht.x) / sicht.k,
      y: (ev.clientY - r.top - sicht.y) / sicht.k,
    };
  };

  flaeche.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const r = flaeche.getBoundingClientRect();
    zoomeUm(Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });

  // ----------------------------------------------------------- Zeigen ---

  flaeche.addEventListener("pointerdown", (ev) => {
    if (ev.button === 1 || ev.button === 2) return;
    flaeche.setPointerCapture(ev.pointerId);
    const werkzeug = ui.werkzeug;

    // Verschieben geht immer mit gedrückter Leertaste oder Alt — auch
    // mitten im Markieren, ohne das Werkzeug zu wechseln.
    if (werkzeug === "schieben" || ev.altKey || ui.leertaste) {
      zug = { art: "schieben", x0: ev.clientX, y0: ev.clientY, sx: sicht.x, sy: sicht.y };
      flaeche.classList.add("ist-gezogen");
      return;
    }
    if (werkzeug === "marker") {
      const p = zuBild(ev);
      zug = { art: "strich", pts: [p] };
      zeichneLage();
      return;
    }
    if (werkzeug === "radierer") {
      zug = { art: "radieren" };
      radiereBei(zuBild(ev));
    }
  });

  flaeche.addEventListener("pointermove", (ev) => {
    if (!zug) return;
    if (zug.art === "schieben") {
      sicht = { ...sicht, x: zug.sx + (ev.clientX - zug.x0), y: zug.sy + (ev.clientY - zug.y0) };
      anwenden();
      return;
    }
    if (zug.art === "strich") {
      const p = zuBild(ev);
      const letzt = zug.pts[zug.pts.length - 1];
      // Punkte ausdünnen: unter zwei Bildpixeln Abstand bringt keiner etwas
      // und die Spur landet am Ende in draft.json.
      if (Math.hypot(p.x - letzt.x, p.y - letzt.y) < 2) return;
      zug.pts.push(p);
      zeichneLage();
      return;
    }
    if (zug.art === "radieren") radiereBei(zuBild(ev));
  });

  const beenden = () => {
    if (!zug) return;
    if (zug.art === "strich" && zug.pts.length > 1) {
      erf.strichHinzu({
        id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        itemId: erf.aktiv(),
        pts: zug.pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      });
    }
    if (zug.art === "radieren" && radiert.size) erf.stricheWeg([...radiert]);
    radiert = new Set();
    zug = null;
    flaeche.classList.remove("ist-gezogen");
    zeichneLage();
  };

  flaeche.addEventListener("pointerup", beenden);
  flaeche.addEventListener("pointercancel", beenden);

  // Vormerken statt sofort löschen: so bleibt das Radieren EIN
  // Rückgängig-Schritt, egal wie lang man wischt.
  function radiereBei(p) {
    let neu = false;
    for (const s of erf.zustand().strokes || []) {
      if (radiert.has(s.id)) continue;
      if ((s.pts || []).some((q) => Math.hypot(q.x - p.x, q.y - p.y) < RADIER_RADIUS)) {
        radiert.add(s.id); neu = true;
      }
    }
    if (neu) zeichneLage();
  }

  // ---------------------------------------------------------- Zeichnen ---

  function zeichneLage() {
    gezeichnetBei = sicht.k;
    const st = erf.zustand();
    const aktiv = erf.aktiv();
    const typVon = new Map(
      [...(st.entities || []).map((e) => [e.id, "entity"]),
       ...(st.relationships || []).map((r) => [r.id, "relationship"]),
       ...(st.isa || []).map((i) => [i.id, "isa"])],
    );

    const linien = (st.strokes || [])
      .filter((s) => !radiert.has(s.id))
      .map((s) => strichPfad(s, s.itemId === aktiv, FARBE[typVon.get(s.itemId)] || "#7a828c"));

    if (zug?.art === "strich" && zug.pts.length > 1) {
      linien.push(strichPfad({ pts: zug.pts }, true, FARBE[typVon.get(aktiv)] || "#7a828c"));
    }
    lage.replaceChildren(...linien);
  }

  // Der gekaufte Stift (Konzept 8.2) ändert Breite, Deckkraft und Kappe,
  // der Rotstift zusätzlich die Farbe. `farbe: null` heißt Typfarbe — das
  // ist der Standard und bleibt es: ein Strich gehört dem Element, das
  // beim Zeichnen aktiv war, und trägt dessen Farbe wie Liste, Leiter und
  // Graph auch.
  //
  // Die Deckkraft steht inline, nicht in der Klasse: `.strich` setzt .3
  // für fremde und .95 für eigene Striche, und die beiden Werte sollen
  // sich mit dem Stift multiplizieren, nicht gegeneinander ausfallen.
  function strichPfad(s, istAktiv, farbe) {
    const stift = ui.stift || {};
    const breite = Number(stift.breite) || 3;
    const deckkraft = Number(stift.deckkraft ?? 1);
    return svg("polyline", {
      class: `strich${istAktiv ? " ist-aktiv" : ""}`,
      points: (s.pts || []).map((p) => `${p.x},${p.y}`).join(" "),
      stroke: stift.farbe || farbe,
      "stroke-width": Math.max(2, breite / Math.max(sicht.k, 0.25)),
      "stroke-linecap": stift.kappe || "round",
      style: deckkraft < 1 ? `opacity:${(istAktiv ? 0.95 : 0.3) * deckkraft}` : null,
    });
  }

  // -------------------------------------------------------------- API ---

  return {
    setzeBild(url) {
      if (!url) {
        flaeche.append(h("div", { class: "kein-bild", text: "Für diese Einsendung liegt kein Bild unter DATA_DIR." }));
        return;
      }
      bild.src = url;
    },
    // Nur die Werkzeugklasse tauschen, nicht die ganze Liste: `ist-gezogen`
    // wird beim Schieben gesetzt, und ein Werkzeugwechsel mitten im Zug
    // (Leertaste loslassen, M drücken) hat sie sonst still verschluckt — der
    // Zeiger blieb dann als Faust stehen.
    setzeWerkzeug(w) {
      ui.werkzeug = w;
      for (const alt of [...flaeche.classList]) {
        if (alt.startsWith("werkzeug-")) flaeche.classList.remove(alt);
      }
      flaeche.classList.add(`werkzeug-${w}`);
    },
    zeichne: zeichneLage,
    passend,
    zoom: (f) => {
      const r = flaeche.getBoundingClientRect();
      zoomeUm(f, r.width / 2, r.height / 2);
    },
    stufe: () => sicht.k,
  };
}
