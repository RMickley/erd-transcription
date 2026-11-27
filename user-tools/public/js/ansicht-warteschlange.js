// Die Warteschlange (Konzept 6.5, 7, 9.3) und der Einstieg (Konzept 8.3).
//
// Hier sitzt der eigentliche Motivationsbalken: "17 von 50 Einsendungen".
// Der ist sauber, wächst gleichmäßig und fühlt sich nach Strecke an —
// anders als der Fortschritt innerhalb einer Einsendung, der bei jedem
// Diagramm wieder bei Null anfängt.
//
// Der Einstieg ist "fünf Sekunden, aber sie rahmen die Sitzung": Avatar,
// Punktestand, Fortschritt der Sets, ein Knopf weiter. Er hält niemanden
// auf — der Knopf hat den Fokus, `Enter` genügt.

import { h, fill } from "./dom.js";
import { api, erfasser } from "./api.js";
import { spielstand, avatarKnoten } from "./zierrat.js";

const WORT = {
  offen: "offen",
  in_arbeit: "in Arbeit",
  zurueckgestellt: "zurückgestellt",
  abgeschlossen: "abgeschlossen",
};

export async function ansichtWarteschlange(wurzel, { gehZu }) {
  const seite = h("div", { class: "schleuse" });
  fill(wurzel, seite);
  fill(seite, h("p", { class: "leer", text: "lade …" }));

  let sitzung;
  try {
    sitzung = await api.session();
  } catch (ex) {
    fill(seite, h("h1", { text: "Server nicht erreichbar" }), h("p", { class: "lead", text: ex.message }));
    return () => {};
  }

  // Namensauswahl ohne Passwort (Konzept 9.3). Beim ersten Besuch steht
  // noch keiner im localStorage.
  if (!erfasser.get() || !sitzung.users.includes(erfasser.get())) {
    erfasser.set(sitzung.users[0] || "");
  }

  await laden();

  async function laden() {
    let q; let anwesend = { aktiv: [] }; let punkte = null;
    try {
      // Der Spielstand darf scheitern, ohne die Warteschlange mitzunehmen:
      // Etappe 4 ist Zugabe, die Erfassung ist die Arbeit.
      [q, anwesend, punkte] = await Promise.all([
        api.queue(),
        api.presence().catch(() => ({ aktiv: [] })),
        spielstand().catch(() => null),
      ]);
    } catch (ex) {
      fill(seite, h("h1", { text: "ERD-Erfassung" }),
        h("p", { class: "leer", text: `Warteschlange nicht lesbar: ${ex.message}` }));
      return;
    }

    // Nach Aufgabe gruppieren — ein Set ist eine Aufgabe.
    const sets = new Map();
    for (const i of q.items) {
      const liste = sets.get(i.task) || [];
      liste.push(i);
      sets.set(i.task, liste);
    }

    const naechste = q.items.find((i) =>
      (i.state === "offen" || i.state === "in_arbeit") && i.has_image);

    fill(seite,
      einstieg(sitzung, punkte, naechste),
      punkte?.schub ? schubKarte(punkte.schub) : null,
      sets.size
        ? h("div", { class: "setliste" }, [...sets].map(([task, items]) => setBlock(task, items)))
        : h("p", { class: "leer", text: "Unter DATA_DIR liegen keine Einsendungen. `npm run beispiel` legt einen Beispielbestand an." }),
      anwesenheit(anwesend.aktiv),
    );

    // Der Knopf hat den Fokus, damit `Enter` sofort weitergeht.
    seite.querySelector(".einstieg .haupt")?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ Einstieg ---

  function einstieg(s, punkte, naechste) {
    const wahl = h("select", {
      title: "Erfasser",
      onchange: (ev) => { erfasser.set(ev.target.value); laden(); },
    }, s.users.map((u) => h("option", { value: u, selected: u === erfasser.get(), text: u })));

    return h("div", { class: "einstieg" },
      punkte
        ? h("button", {
            class: "avatar-knopf",
            title: "zur Vitrine",
            onclick: () => gehZu("#/vitrine"),
          }, avatarKnoten(punkte.ausstattung, 78, punkte.ausstattung?.titel))
        : null,

      h("div", { class: "einstieg-wer" },
        h("h1", { text: "ERD-Erfassung" }),
        h("p", { class: "lead" }, "Musterlösung durcharbeiten, Diagramm daneben. ",
          h("span", { class: "namenswahl" }, "Erfasser: ", wahl)),
        punkte
          ? h("p", { class: "stand" },
              h("b", { text: String(punkte.stand) }), " Punkte",
              punkte.ausstattung?.titel
                ? h("span", { class: "leise", text: ` · ${punkte.ausstattung.titel}` }) : null,
              h("button", { class: "leiser-knopf", onclick: () => gehZu("#/vitrine") }, "Vitrine"))
          : null),

      naechste
        ? h("button", {
            class: "haupt",
            onclick: () => gehZu(`#/e/${naechste.uid}`),
          }, `weiter mit ${naechste.id}`, h("span", { class: "kappe", text: "Enter" }))
        : h("span", { class: "leise", text: "nichts mehr offen" }),
    );
  }

  // Die zweite Welle der Auszahlung (Konzept 8.1): im Hauptrepo werden
  // mehrere Erfassungen am Stück bestätigt, hier erscheint das als ein
  // Moment. Ein zweiter Belohnungsmoment ohne jeden Zusatzaufwand — und
  // er zeigt zugleich, dass die Sorgfalt angekommen ist.
  function schubKarte(schub) {
    return h("div", { class: "schub" },
      h("b", { text: `+${schub.summe}` }),
      h("span", {},
        `${schub.anzahl} ${schub.anzahl === 1 ? "Einsendung" : "Einsendungen"} von der Verifikation bestätigt`,
        schub.uids?.length
          ? h("span", { class: "leise", text: ` · ${schub.uids.slice(0, 4).join(", ")}${schub.uids.length > 4 ? " …" : ""}` })
          : null),
      h("button", {
        onclick: async (ev) => {
          ev.target.closest(".schub")?.remove();
          try { await api.punkteGesehen(schub.bis); } catch { /* dann eben beim nächsten Mal */ }
        },
      }, "gesehen"),
    );
  }

  // ---------------------------------------------------------------- Sets ---

  function setBlock(task, items) {
    const fertig = items.filter((i) => i.state === "abgeschlossen").length;
    const anteil = items.length ? Math.round((fertig / items.length) * 100) : 0;
    const heute = new Date().toISOString().slice(0, 10);
    const heuteFertig = items.filter((i) => (i.erfasst_am || "").slice(0, 10) === heute).length;

    return h("div", { class: "set" },
      h("div", { class: "set-kopf" },
        h("h2", { text: task }),
        items.some((i) => !i.has_reference)
          ? h("span", { style: "font-size:11.5px;color:var(--alarm)", text: "keine reference.json" }) : null,
        h("span", { class: "zaehler" },
          h("b", { text: String(fertig) }), ` von ${items.length} Einsendungen`,
          heuteFertig ? h("span", { class: "plus", text: ` · ${heuteFertig} heute` }) : null),
      ),
      h("div", { class: "strecke" }, h("i", { style: `width:${anteil}%` })),
      h("div", { class: "karten" }, items.map(karte)),
    );
  }

  function karte(i) {
    const klassen = ["karte", `ist-${i.state}`];
    if (!i.has_image) klassen.push("ist-kein-bild");
    return h("button", {
      class: klassen.join(" "),
      title: [i.uid, WORT[i.state], i.deferred_reason, i.has_image ? null : "kein Bild"]
        .filter(Boolean).join(" · "),
      onclick: () => gehZu(`#/e/${i.uid}`),
    },
      h("b", { text: i.id }),
      h("span", { text: WORT[i.state] + (i.verifiziert ? " ✓" : "") }),
      i.deferred_reason
        ? h("span", { style: "color:var(--unsicher)", text: i.deferred_reason.slice(0, 40) }) : null,
    );
  }

  // Kein hartes Sperren — bei zwei Personen genügt Sichtbarkeit
  // (Konzept 9.3).
  function anwesenheit(aktiv) {
    const fremde = aktiv.filter((a) => a.user !== erfasser.get());
    if (!fremde.length) return null;
    return h("p", { class: "anwesend" }, fremde.map((a) =>
      h("span", {}, h("b", { text: a.user }), ` arbeitet seit ${a.seit_min} min an ${a.uid}. `)));
  }

  const ticker = setInterval(laden, 60000);
  return () => clearInterval(ticker);
}
