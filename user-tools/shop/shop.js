// Die Shop-Oberfläche.
//
// Eigene Seite, eigene zehn Zeilen DOM-Hilfe: der Dienst soll von der
// Erfassung nichts kennen, und `public/js/dom.js` ist Erfassungscode.
// Geteilt wird ausschließlich `core/` — dieselbe Artikelliste, dieselbe
// Figur, dieselben Stiftwerte. Eine Vorschau, die anders aussieht als das,
// was man hinterher bekommt, wäre schlimmer als keine.

import { avatarSvg } from "/core/avatar.js";
import { KATEGORIEN, STIFTE, KONFETTI_FORMEN, artikelZuSlot, istZierrat } from "/core/shop.js";

const AVATAR_SLOTS = new Set(["grundfarbe", "frisur", "hut", "rahmen"]);

// Zwei Farbfassungen wie nebenan — die Vorschau muss zeigen, was man
// hinterher sieht, und das hängt am Erscheinungsbild des Systems.
const dunkel = !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;

function h(tag, props = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of kinder.flat(3)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const fill = (knoten, ...kinder) => {
  knoten.replaceChildren();
  for (const c of kinder.flat(3)) {
    if (c === null || c === undefined || c === false) continue;
    knoten.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return knoten;
};

const wurzel = document.getElementById("shop");
const SCHLUESSEL = "erfassung.shop.user";

const hole = async (methode, pfad, rumpf) => {
  const res = await fetch(pfad, {
    method: methode,
    headers: rumpf ? { "content-type": "application/json" } : {},
    body: rumpf ? JSON.stringify(rumpf) : undefined,
  });
  const daten = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(daten.error || `${res.status}`);
  return daten;
};

let stand = null;

async function laden(user) {
  stand = await hole("GET", `/api/bestand?user=${encodeURIComponent(user || localStorage.getItem(SCHLUESSEL) || "")}`);
  localStorage.setItem(SCHLUESSEL, stand.user);
  zeichne();
}

// ------------------------------------------------------------- Vorschau ---
// Für die vier Avatar-Kategorien wird die Figur selbst gezeigt, mit dem
// Artikel bereits angelegt: man sieht, was man kauft, und zwar an der
// eigenen Ausstattung, nicht an einem Musterkopf.

const avatarMit = (slot, wert, groesse) =>
  h("span", { class: "probe", html: avatarSvg({ ...stand.ausstattung, [slot]: wert }, { groesse, dunkel }) });

const svgHuelle = (inhalt) =>
  `<svg viewBox="0 0 90 34" width="90" height="34" xmlns="http://www.w3.org/2000/svg">${inhalt}</svg>`;

const konfettiProbe = (wert) => {
  const form = KONFETTI_FORMEN[wert] || "quadrat";
  const farben = ["#31527d", "#a5701d", "#3f7a4a", "#7c3aed"];
  const stueck = (cx, cy, f, i) => ({
    quadrat: `<rect x="${cx - 5}" y="${cy - 5}" width="10" height="${9 - i}" fill="${f}"/>`,
    raute: `<polygon points="${cx},${cy - 6} ${cx + 5},${cy} ${cx},${cy + 6} ${cx - 5},${cy}" fill="${f}"/>`,
    ellipse: `<ellipse cx="${cx}" cy="${cy}" rx="5.5" ry="${4 - i * 0.6}" fill="${f}"/>`,
    dreieck: `<polygon points="${cx},${cy - 6} ${cx + 6},${cy + 5} ${cx - 6},${cy + 5}" fill="${f}"/>`,
  }[form]);
  return h("span", {
    class: "probe",
    html: svgHuelle(farben.map((f, i) => stueck(18 + i * 18, 17, f, i)).join("")),
  });
};

const stiftProbe = (wert) => {
  const s = STIFTE[wert] || STIFTE.typfarbe;
  return h("span", {
    class: "probe",
    html: svgHuelle(`<polyline points="8,24 26,12 46,22 64,10 82,18" fill="none"
      stroke="${s.farbe || "var(--typ-entity)"}" stroke-width="${s.breite}" stroke-opacity="${s.deckkraft}"
      stroke-linecap="${s.kappe}" stroke-linejoin="round"/>`),
  });
};

// -------------------------------------------------------------- Zeichnen ---

function zeichne() {
  const wahl = h("select", {
    onchange: (ev) => laden(ev.target.value),
  }, stand.users.map((u) => h("option", { value: u, selected: u === stand.user, text: u })));

  fill(wurzel,
    h("div", { class: "kopf" },
      h("span", { class: "probe gross", html: avatarSvg(stand.ausstattung, { groesse: 96, dunkel }) }),
      h("div", { class: "kopf-text" },
        h("h1", { text: "Shop" }),
        h("p", { class: "lead" }, "Alles ist dauerhaft, nichts verbraucht sich. ",
          h("span", { class: "namenswahl" }, "für ", wahl)),
        h("p", { class: "stand" },
          h("b", { text: String(stand.stand) }), " Punkte übrig",
          h("span", { class: "leise", text: ` · ${stand.verdient} verdient · ${stand.ausgegeben} ausgegeben` })),
        stand.ausstattung.titel ? h("p", { class: "titelzeile", text: stand.ausstattung.titel }) : null,
      ),
    ),

    h("p", { class: "hinweis" },
      `${stand.anzahl_zierrat} Dinge, zusammen ${stand.summe_zierrat} Punkte. `,
      "Verkauft wird nur Zierrat — Dunkelmodus, Schriftgröße und Tastenkürzel sind drüben von Anfang an da."),

    KATEGORIEN.map(kategorie),
  );
}

function kategorie(k) {
  if (!k.slot) return echteBelohnungen(k);
  return h("section", {},
    h("h2", {}, k.name, k.hinweis ? h("span", { class: "leise", text: ` — ${k.hinweis}` }) : null),
    h("div", { class: "regal" }, artikelZuSlot(k.slot).map((a) => kachel(a, k.slot))),
  );
}

function kachel(a, slot) {
  const gekauft = !!stand.bestand.gekauft?.[a.id];
  const getragen = stand.ausstattung?.[slot] === a.wert;
  const zuTeuer = !gekauft && stand.stand < a.preis;

  const probe = AVATAR_SLOTS.has(slot) ? avatarMit(slot, a.wert, 72)
    : slot === "konfetti" ? konfettiProbe(a.wert)
      : slot === "stift" ? stiftProbe(a.wert)
        : h("span", { class: "probe titelprobe", text: a.wert });

  return h("div", { class: `ware${getragen ? " ist-getragen" : ""}${gekauft ? " ist-gekauft" : ""}` },
    probe,
    h("b", { text: a.name }),
    gekauft
      ? (getragen
        ? h("button", { onclick: () => ablegen(slot) }, "abnehmen")
        : h("button", { class: "haupt", onclick: () => anlegen(a.id) }, "anlegen"))
      : h("button", {
        class: zuTeuer ? "" : "haupt",
        disabled: zuTeuer,
        title: zuTeuer ? `noch ${a.preis - stand.stand} Punkte` : null,
        onclick: () => kaufen(a.id),
      }, zuTeuer ? `noch ${a.preis - stand.stand}` : `kaufen · ${a.preis}`),
  );
}

// Echte Belohnungen (Konzept 8.2). Eine Einlösung erzeugt ohnehin nur
// einen Antrag, der bestätigt wird — deshalb steht das hier neben den
// Frisuren und nicht in einem eigenen Werkzeug.
function echteBelohnungen(k) {
  const waren = ARTIKEL_ECHT();
  return h("section", {},
    h("h2", {}, k.name, h("span", { class: "leise", text: ` — ${k.hinweis}` })),
    h("div", { class: "regal" }, waren.map((a) => h("div", { class: "ware" },
      h("span", { class: "probe titelprobe", text: "☕" }),
      h("b", { text: a.name }),
      h("button", {
        class: stand.stand < a.preis ? "" : "haupt",
        disabled: stand.stand < a.preis,
        onclick: () => kaufen(a.id),
      }, stand.stand < a.preis ? `noch ${a.preis - stand.stand}` : `beantragen · ${a.preis}`)))),
    stand.bestand.antraege?.length
      ? h("ul", { class: "antraege" }, stand.bestand.antraege.map((an, nr) =>
        h("li", {},
          h("b", { text: (stand.artikel.find((x) => x.id === an.id) || {}).name || an.id }),
          h("span", { class: "leise", text: ` · ${String(an.t).slice(0, 10)} · ${an.status}` }),
          an.status === "beantragt"
            ? [
              h("button", { onclick: () => antrag(nr, "einloesen") }, "eingelöst"),
              h("button", { onclick: () => antrag(nr, "ablehnen") }, "zurückgeben"),
            ]
            : null)))
      : null,
  );
}

const ARTIKEL_ECHT = () => stand.artikel.filter((a) => !istZierrat(a));

// -------------------------------------------------------------- Aktionen ---

async function kaufen(id) {
  let antwort;
  try {
    antwort = await hole("POST", "/api/kauf", { user: stand.user, id });
  } catch (ex) { melde(ex.message); return; }

  await laden(stand.user);
  // Hier darf der Moment stehenbleiben (Konzept 8.3): Avatar vorher und
  // nachher sichtbar nebeneinander. Es ist die einzige Stelle im ganzen
  // Werkzeug, an der etwas ausdrücklich Zeit bekommen soll.
  if (istZierrat(antwort.gekauft)) freischaltung(antwort);
}

async function anlegen(id) {
  try { await hole("POST", "/api/anlegen", { user: stand.user, id }); } catch (ex) { melde(ex.message); return; }
  await laden(stand.user);
}

async function ablegen(slot) {
  try { await hole("POST", "/api/ablegen", { user: stand.user, slot }); } catch (ex) { melde(ex.message); return; }
  await laden(stand.user);
}

async function antrag(nr, aktion) {
  try { await hole("POST", "/api/antrag", { user: stand.user, nr, aktion }); } catch (ex) { melde(ex.message); return; }
  await laden(stand.user);
}

function freischaltung(antwort) {
  const slot = antwort.gekauft.slot;
  const zeigtFigur = AVATAR_SLOTS.has(slot);
  const schleier = h("div", { class: "schleier" });
  const zu = () => schleier.remove();

  const tafel = h("div", { class: "tafel" },
    h("h2", { text: "freigeschaltet" }),
    h("p", { class: "lead", text: antwort.gekauft.name }),
    h("div", { class: "vorher-nachher" },
      h("div", {},
        h("span", { class: "probe", html: avatarSvg(antwort.vorher, { groesse: 108, dunkel }) }),
        h("span", { class: "leise", text: "vorher" })),
      h("span", { class: "pfeil", text: "→" }),
      h("div", {},
        zeigtFigur
          ? h("span", { class: "probe", html: avatarSvg(antwort.nachher, { groesse: 108, dunkel }) })
          : (slot === "konfetti" ? konfettiProbe(antwort.gekauft.wert)
            : slot === "stift" ? stiftProbe(antwort.gekauft.wert)
              : h("span", { class: "probe titelprobe", text: antwort.gekauft.wert })),
        h("span", { class: "leise", text: "jetzt" })),
    ),
    h("div", { class: "knopfreihe" },
      h("button", { class: "haupt", onclick: zu }, "weiter")),
  );

  schleier.append(tafel);
  schleier.addEventListener("mousedown", (ev) => { if (ev.target === schleier) zu(); });
  document.addEventListener("keydown", function beiTaste(ev) {
    if (!schleier.isConnected) { document.removeEventListener("keydown", beiTaste); return; }
    if (ev.key === "Escape" || ev.key === "Enter") { ev.preventDefault(); zu(); }
  });
  document.body.append(schleier);
  tafel.querySelector("button").focus();
}

// Fehler sagen, was los ist, und nicht, dass es leider nicht geklappt hat.
function melde(text) {
  const zeile = h("p", { class: "fehlerzeile", text });
  wurzel.prepend(zeile);
  setTimeout(() => zeile.remove(), 4000);
}

laden().catch((ex) => {
  fill(wurzel, h("h1", { text: "Shop nicht erreichbar" }), h("p", { class: "lead", text: ex.message }));
});
