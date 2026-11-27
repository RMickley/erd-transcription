// Die Elementliste mit Inline-Editor (Konzept 5.1, 6.1, 6.4).
//
// Die Liste zeigt die Musterlösung, das aktive Element aufgeklappt. Der
// Ablauf ist: Bild ansehen → "ist das Element da?" → ja oder nein →
// nächstes. Alles andere ist Beiwerk und hält sich flach: der Editor zeigt
// bei einer Beziehung mit zwei Teilnehmern die gewohnte Zweierdarstellung
// und blendet einen dritten nur ein, wenn es ihn gibt (Konzept 5.4).

import { h, keepFocus, istNeubau } from "./dom.js";
import { cardString, liveAttributes, CARD_ATOMS, CONFIRMED, DROPPED, OPEN } from "../core/model.js";

const GLYPHE = { entity: "▭", relationship: "◇", isa: "△" };
const GRUPPE = { entity: "Entitäten", relationship: "Beziehungen", isa: "ISA-Hierarchien" };
const FARBE = {
  entity: "var(--typ-entity)",
  relationship: "var(--typ-relationship)",
  isa: "var(--typ-isa)",
};

export function zeichneListe(wurzel, erf, ui) {
  keepFocus(wurzel, () => {
    wurzel.replaceChildren();
    const st = erf.zustand();
    const aktiv = erf.aktiv();

    for (const kind of ["entity", "relationship", "isa"]) {
      const liste = st[kind === "entity" ? "entities" : kind === "isa" ? "isa" : "relationships"] || [];
      if (!liste.length) continue;
      wurzel.append(h("div", { class: "gruppe", text: `${GRUPPE[kind]} · ${liste.length}` }));
      for (const item of liste) {
        wurzel.append(zeile(item, kind, item.id === aktiv, erf, ui, st));
      }
    }

    if (!wurzel.children.length) {
      wurzel.append(h("p", {
        class: "leer",
        text: "Für diese Aufgabe liegt keine Musterlösung vor. Die Erfassung fängt bei Null an — jedes Element ist eine Ergänzung.",
      }));
    }

    wurzel.append(ergaenzungszeile(erf, ui));
  });

  // Das aktive Element in Sicht halten. Beim Durchhämmern mit Enter wandert
  // es sonst aus dem Fenster. Nur beim WECHSEL scrollen — sonst ruckt die
  // Liste bei jedem getippten Buchstaben.
  if (ui.zuletztAktiv !== erf.aktiv()) {
    ui.zuletztAktiv = erf.aktiv();
    wurzel.querySelector(".zeile.ist-aktiv")?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
}

// -------------------------------------------------------------- Zeile ---

function zeile(item, kind, istAktiv, erf, ui, st) {
  const status = item.status || OPEN;
  const klassen = ["zeile", `ist-${status}`];
  if (istAktiv) klassen.push("ist-aktiv");
  if (item.uncertain) klassen.push("ist-unsicher");

  const box = h("div", { class: klassen.join(" "), style: `color:${FARBE[kind]}` });

  box.append(h("button", {
    class: "kopf",
    onclick: () => erf.setzeAktiv(item.id),
    title: item.id,
  },
    h("span", { class: "glyphe", text: GLYPHE[kind] }),
    h("span", { class: "titel", text: item.name || item.id }),
    kind === "relationship" && cardString(item)
      ? h("span", { class: "beiwort", text: cardString(item) }) : null,
    kind === "entity" && item.etype === "schwach"
      ? h("span", { class: "beiwort", text: "schwach" }) : null,
    item.added ? h("span", { class: "merkzeichen ergaenzt", text: "ERGÄNZT" }) : null,
    item.uncertain ? h("span", { class: "merkzeichen unsicher", text: "UNSICHER" }) : null,
    h("span", {
      class: `haken ${status === CONFIRMED ? "ja" : status === DROPPED ? "nein" : ""}`,
      text: status === CONFIRMED ? "✓" : status === DROPPED ? "✕" : "·",
    }),
  ));

  if (istAktiv) box.append(editor(item, kind, erf, ui, st));
  return box;
}

// ------------------------------------------------------------- Editor ---

function editor(item, kind, erf, ui, st) {
  const status = item.status || OPEN;
  const felder = [];

  // Die beiden ausdrücklichen Aktionen aus Konzept 6.3, mit der Taste auf
  // dem Knopf.
  felder.push(h("div", { class: "entscheidung" },
    h("button", {
      class: `ja-knopf${status === CONFIRMED ? " gewaehlt" : ""}`,
      onclick: () => erf.bestaetigen(item.id),
    }, "ist im Bild", h("span", { class: "kappe", text: "Enter" })),
    h("button", {
      class: `nein-knopf${status === DROPPED ? " gewaehlt" : ""}`,
      onclick: () => erf.streichen(item.id),
    }, item.added ? "verwerfen" : "nicht im Bild", h("span", { class: "kappe", text: "X" })),
  ));

  felder.push(h("div", { class: "feldreihe" },
    h("label", { for: `name-${item.id}`, text: "Name" }),
    h("input", {
      type: "text",
      id: `name-${item.id}`,
      dataset: { fk: `name:${item.id}` },
      value: item.name || "",
      oninput: (e) => erf.nameTippen(item.id, e.target.value),
      onchange: () => { if (!istNeubau()) erf.nameFest(item.id); },
      onblur: () => { if (!istNeubau()) erf.nameFest(item.id); },
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } },
    }),
  ));

  if (kind === "entity") {
    felder.push(h("div", { class: "feldreihe" },
      h("label", { text: "Art" }),
      h("select", {
        onchange: (e) => erf.etype(item.id, e.target.value),
      },
        h("option", { value: "stark", selected: (item.etype || "stark") === "stark", text: "stark" }),
        h("option", { value: "schwach", selected: item.etype === "schwach", text: "schwach" }),
      ),
    ));
  }

  if (kind === "relationship") felder.push(teilnehmerBlock(item, erf, st));
  if (kind === "isa") felder.push(isaBlock(item, erf, st));
  if (kind !== "isa") felder.push(attributBlock(item, erf, ui));

  // Unsicher: unabhängiges Kennzeichen, kein vierter Zustand — und der
  // einzige Kanal, über den Zweifel vor der Verifikation sichtbar werden
  // (Konzept 6.3, 8.5). Deshalb steht er im Editor, nicht in einem Menü.
  felder.push(h("div", { class: `unsicher-schalter${item.uncertain ? " an" : ""}` },
    h("button", {
      class: item.uncertain ? "gewaehlt" : "",
      style: item.uncertain ? "border-color:var(--unsicher);color:var(--unsicher)" : "",
      onclick: () => erf.unsicher(item.id),
    }, item.uncertain ? "◆ unsicher" : "◇ als unsicher kennzeichnen",
      h("span", { class: "kappe", text: "F" })),
  ));

  if (item.uncertain) {
    felder.push(h("textarea", {
      class: "notizfeld",
      dataset: { fk: `note:${item.id}` },
      placeholder: "Was ist unklar? (z. B. „Kardinalität unleserlich\") — die Notizen sammeln sich zur Erfassungsrichtlinie",
      value: item.note || "",
      onchange: (e) => { if (!istNeubau()) erf.notiz(item.id, e.target.value); },
    }));
  }

  return h("div", { class: "editor" }, felder);
}

// -------------------------------------------------------- Teilnehmer ---

function teilnehmerBlock(rel, erf, st) {
  const entitaeten = (st.entities || []).filter((e) => (e.status || OPEN) !== DROPPED);
  const teile = rel.participants || [];

  const reihen = teile.map((p, i) => h("div", { class: "teil" },
    h("select", {
      onchange: (e) => erf.teilnehmer(rel.id, i, e.target.value),
    },
      h("option", { value: "", selected: !p.entityId, text: "— Entität —" }),
      entitaeten.map((e) => h("option", {
        value: e.id, selected: p.entityId === e.id, text: e.name || e.id,
      })),
    ),
    h("select", {
      class: "kard",
      onchange: (e) => erf.kardinalitaet(rel.id, i, e.target.value),
    }, CARD_ATOMS.map((c) => h("option", {
      value: c, selected: (p.cardinality || "") === c, text: c || "—",
    }))),
    // Unter zwei Teilnehmern ist keine Beziehung mehr; das Wegnehmen des
    // zweiten wäre kein Bedienschritt, sondern ein Datenverlust.
    teile.length > 2
      ? h("button", { class: "weg-knopf", title: "Teilnehmer entfernen", onclick: () => erf.teilnehmerStreichen(rel.id, i) }, "✕")
      : null,
  ));

  return h("fieldset", { class: "block" },
    h("legend", { text: `Teilnehmer · ${cardString(rel) || "ohne Kardinalität"}` }),
    reihen,
    h("button", { class: "dazu-knopf", onclick: () => erf.teilnehmerErgaenzen(rel.id) },
      "+ Teilnehmer"),
  );
}

function isaBlock(isa, erf, st) {
  const entitaeten = (st.entities || []).filter((e) => (e.status || OPEN) !== DROPPED);
  const mitglieder = isa.members || [];

  const reihen = mitglieder.map((m, i) => h("div", { class: "teil" },
    h("select", {
      onchange: (e) => erf.isaMitglied(isa.id, i, { entityId: e.target.value }),
    },
      h("option", { value: "", selected: !m.entityId, text: "— Entität —" }),
      entitaeten.map((e) => h("option", {
        value: e.id, selected: m.entityId === e.id, text: e.name || e.id,
      })),
    ),
    h("select", {
      class: "kard",
      onchange: (e) => erf.isaMitglied(isa.id, i, { supertype: e.target.value === "ober" }),
    },
      h("option", { value: "unter", selected: !m.supertype, text: "Untertyp" }),
      h("option", { value: "ober", selected: !!m.supertype, text: "Obertyp" }),
    ),
    h("button", { class: "weg-knopf", title: "Mitglied entfernen", onclick: () => erf.isaStreichen(isa.id, i) }, "✕"),
  ));

  return h("fieldset", { class: "block" },
    h("legend", { text: "Mitglieder" }),
    reihen.length ? reihen : h("p", { class: "leer", text: "noch keine Mitglieder" }),
    h("button", { class: "dazu-knopf", onclick: () => erf.isaErgaenzen(isa.id) }, "+ Mitglied"),
  );
}

// --------------------------------------------------------- Attribute ---

function attributBlock(owner, erf, ui) {
  const alle = owner.attributes || [];
  const reihen = alle.map((a) => {
    let vorher = a.name || "";
    return h("div", { class: `attr${a.dropped ? " ist-weg" : ""}` },
      h("button", {
        class: `pk-knopf${a.pk ? " an" : ""}`,
        title: a.pk ? "Primärschlüssel — klicken zum Aufheben" : "als Primärschlüssel kennzeichnen",
        onclick: () => erf.pkUmschalten(owner.id, a.id),
      }, "PK"),
      h("input", {
        type: "text",
        dataset: { fk: `attr:${owner.id}:${a.id}` },
        value: a.name || "",
        disabled: !!a.dropped,
        onfocus: (e) => { vorher = e.target.value; },
        oninput: (e) => erf.attributName(owner.id, a.id, e.target.value),
        onblur: () => { if (!istNeubau()) erf.attributNameFest(owner.id, a.id, vorher); },
        onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } },
      }),
      h("button", {
        class: "weg-knopf",
        title: a.dropped ? "zurückholen" : (a.added ? "verwerfen" : "nicht im Bild"),
        onclick: () => erf.attributUmschalten(owner.id, a.id),
      }, a.dropped ? "↺" : "✕"),
    );
  });

  return h("fieldset", { class: "block" },
    h("legend", { text: `Attribute · ${liveAttributes(owner).length}` }),
    reihen,
    h("form", {
      class: "attr",
      onsubmit: (e) => {
        e.preventDefault();
        const feld = e.target.querySelector("input");
        erf.attributErgaenzen(owner.id, feld.value);
        feld.value = "";
      },
    },
      h("input", {
        type: "text",
        dataset: { fk: `attr-neu:${owner.id}` },
        placeholder: "Attribut ergänzen …",
      }),
      h("button", { type: "submit" }, "+", h("span", { class: "kappe", text: "A" })),
    ),
  );
}

// ------------------------------------------------------- Ergänzungen ---
// Statt eines Dialogfensters eine Zeile am Ende der Liste (Konzept 6.4).
// Der Dialog bleibt nur für ISA-Hierarchien mit mehreren Mitgliedern — die
// legt man hier an und füllt sie im Editor.

function ergaenzungszeile(erf, ui) {
  const kind = ui.ergaenzenKind || "entity";

  const eingabe = h("input", {
    type: "text",
    dataset: { fk: "neu" },
    placeholder: `Name der ${kind === "entity" ? "Entität" : kind === "relationship" ? "Beziehung" : "ISA-Hierarchie"} …`,
  });

  const abschicken = (name) => {
    const id = erf.ergaenzen(kind, name);
    if (!id) return;
    eingabe.value = "";
    // Feld verlassen. Das ergänzte Element ist jetzt das aktive und sein
    // Editor steht offen — bliebe der Fokus hier, tippte das nächste `A`
    // oder `F` still einen Buchstaben ins Namensfeld statt zu wirken.
    // Wer mehrere hintereinander ergänzt, drückt einmal `N`.
    eingabe.blur();
  };

  return h("div", { class: "ergaenzen" },
    h("div", { class: "ergaenzen-reihe" },
      ["entity", "relationship", "isa"].map((k) => h("button", {
        class: `kind-${k}${k === kind ? " an" : ""}`,
        style: k === kind ? "border-color:currentColor" : "",
        onclick: () => { ui.ergaenzenKind = k; ui.neuzeichnen(); },
      }, k === "entity" ? "+ Entität" : k === "relationship" ? "+ Beziehung" : "+ ISA")),
    ),
    h("form", {
      class: "ergaenzen-eingabe",
      onsubmit: (e) => { e.preventDefault(); abschicken(eingabe.value); },
    }, eingabe, h("button", { type: "submit" }, "ergänzen", h("span", { class: "kappe", text: "N" }))),
    kuerzelzeile(erf, ui, abschicken, kind),
  );
}

// Schnellergänzung aus dem eigenen Bestand (Konzept 6.4): reines Auszählen
// dessen, was in diesem Set schon mehrfach ergänzt wurde. Ausdrücklich
// KEINE Hinweise der Art "fehlt vermutlich" und keine Vorbelegungen — das
// lenkt den Blick, und am Ende erfasst man die eigene Statistik statt das
// Diagramm. Nur Tippkürzel.
function kuerzelzeile(erf, ui, abschicken, kind) {
  const kandidaten = (ui.haeufig || []).filter((k) => k.kind === kind);
  if (!kandidaten.length) return null;

  const schonDa = new Set(erf.elemente().map((i) => (i.name || "").toLowerCase()));

  const knoepfe = kandidaten
    .filter((k) => !schonDa.has(k.label.toLowerCase()))
    .map((k) => h("button", {
      title: `in ${k.n} eigenen Erfassungen dieses Sets ergänzt`,
      onclick: () => abschicken(k.label),
    }, k.label, h("span", { text: `${k.n}×` })));

  if (!knoepfe.length) return null;
  return h("div", { class: "kuerzel" },
    h("span", { class: "kuerzel-titel", text: "schon getippt:" }), knoepfe);
}
