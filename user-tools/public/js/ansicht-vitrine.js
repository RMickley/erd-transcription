// Die Vitrine (Konzept 8.3).
//
// "Sie ist der Zweck der ganzen Übung — Punkte ohne Ort, an dem man sie
// ansieht, sind nur eine Zahl." Deshalb steht hier alles beieinander:
// Avatar, Titel, verdiente Abzeichen und die Gesamtstatistik.
//
// Die Zahlen kommen ausschließlich aus `GET /api/points`, und der rechnet
// sie aus `points.jsonl` und `index.json` aus. Es gibt keinen dritten Ort,
// an dem ein Punktestand gepflegt wird.

import { h, fill } from "./dom.js";
import { erfasser } from "./api.js";
import { spielstand, avatarKnoten } from "./zierrat.js";

const ANLASS = {
  abschluss: "Einsendungen abgeschlossen",
  serie: "Tagesserie",
  verifikation: "von der Verifikation bestätigt",
};

const dauerWort = (s) => {
  if (!s) return "—";
  const min = Math.floor(s / 60);
  return min ? `${min} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`;
};

export async function ansichtVitrine(wurzel, { gehZu }) {
  const seite = h("div", { class: "schleuse" });
  fill(wurzel, seite, h("p", { class: "leer", text: "lade …" }));

  let s;
  try {
    s = await spielstand();
  } catch (ex) {
    fill(seite,
      h("button", { class: "zurueck-knopf", onclick: () => gehZu("#/") }, "←"),
      h("h1", { text: "Vitrine nicht lesbar" }),
      h("p", { class: "lead", text: ex.message }));
    return () => {};
  }

  const titel = s.ausstattung?.titel || null;
  const verdient = s.abzeichen.filter((a) => a.verdient);
  const offen = s.abzeichen.filter((a) => !a.verdient);
  const st = s.statistik;

  fill(seite,
    h("div", { class: "vitrine-zeile" },
      h("button", { class: "zurueck-knopf", title: "zur Warteschlange", onclick: () => gehZu("#/") }, "←"),
      h("h1", { text: "Vitrine" }),
    ),

    h("div", { class: "vitrine-kopf" },
      avatarKnoten(s.ausstattung, 132, titel),
      h("div", { class: "vitrine-wer" },
        h("h2", { text: s.user }),
        h("p", { class: "titelzeile", text: titel || "ohne Titel" }),
        h("p", { class: "stand" },
          h("b", { text: String(s.stand) }), " Punkte übrig",
          h("span", { class: "leise", text: ` · ${s.verdient} verdient · ${s.ausgegeben} ausgegeben` })),
        s.shop_url
          ? h("a", { class: "shop-link", href: s.shop_url, target: "_blank", rel: "noreferrer" },
              "zum Shop", h("span", { class: "kappe", text: "eigener Dienst" }))
          : h("p", { class: "leise", text: "Kein Shop eingerichtet (SHOP_URL). Die Punkte laufen trotzdem mit." }),
      ),
    ),

    // ------------------------------------------------------- Abzeichen ---
    h("h3", { class: "abschnitt", text: `Abzeichen · ${verdient.length} von ${s.abzeichen.length}` }),
    h("div", { class: "abzeichen" },
      verdient.map((a) => h("div", { class: "orden ist-verdient", title: a.wozu },
        h("b", { text: a.name }), h("span", { text: a.wozu }))),
      offen.map((a) => h("div", { class: "orden", title: a.wozu },
        h("b", { text: a.name }), h("span", { text: a.wozu }))),
    ),

    // ------------------------------------------------------ Statistik ---
    h("h3", { class: "abschnitt", text: "Gesamt" }),
    h("div", { class: "bilanz breit" },
      kachel(st.abschluesse, "Einsendungen"),
      kachel(st.tage, st.tage === 1 ? "Arbeitstag" : "Arbeitstage"),
      kachel(st.serie_best, "Tage am Stück"),
      kachel(dauerWort(st.dauer_median), "je Einsendung"),
      kachel(st.verifiziert_passt, "bestätigt"),
      kachel(st.unsicher, "unsicher gelassen"),
    ),

    h("div", { class: "setliste" }, Object.entries(st.sets).map(([task, v]) =>
      h("div", { class: "set" },
        h("div", { class: "set-kopf" },
          h("h2", { text: task }),
          h("span", { class: "zaehler" }, h("b", { text: String(v.fertig) }), ` von ${v.gesamt}`)),
        h("div", { class: "strecke" },
          h("i", { style: `width:${v.gesamt ? Math.round((v.fertig / v.gesamt) * 100) : 0}%` }))))),

    // --------------------------------------------------------- Punkte ---
    h("h3", { class: "abschnitt", text: "Woher die Punkte kamen" }),
    h("div", { class: "aufschluss" },
      Object.entries(s.aufschluesselung).length
        ? Object.entries(s.aufschluesselung).map(([anlass, n]) =>
            h("div", {}, h("b", { text: `+${n}` }), h("span", { text: ANLASS[anlass] || anlass })))
        : h("p", { class: "leer", text: "Noch keine Punkte. Die erste Einsendung bringt zehn." })),

    s.verlauf.length
      ? h("details", { class: "verlauf" },
          h("summary", { text: "letzte Buchungen" }),
          h("ol", {}, s.verlauf.slice(0, 12).map((l) => h("li", {},
            h("b", { text: `+${l.punkte}` }),
            h("span", { text: ` ${ANLASS[l.anlass] || l.anlass}` }),
            l.uid ? h("span", { class: "leise", text: ` · ${l.uid}` }) : null,
            h("span", { class: "leise", text: ` · ${String(l.t).slice(0, 10)}` })))))
      : null,
  );

  // Der Name gehört auch hierher: wer den Erfasser wechselt, will die
  // andere Vitrine sehen und nicht erst zurück auf die Warteschlange.
  if (erfasser.get() !== s.user) erfasser.set(s.user);

  return () => {};
}

const kachel = (wert, wort) => h("div", {}, h("b", { text: String(wert) }), h("span", { text: wort }));
