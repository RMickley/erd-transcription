// Die vier Lagen über der Erfassungsseite: Kürzelübersicht, Abschließen,
// Zurückstellen, Bilanz. Alle vier gehen mit Esc wieder zu, alle vier
// fangen den Tastaturfokus ein — sonst tippt man in die Liste dahinter.

import { h, fill } from "./dom.js";
import { BELEGUNG } from "./tasten.js";
import { avatarKnoten, konfettiForm } from "./zierrat.js";

export function zeigeTafel(inhalt, { beiSchliessen, name } = {}) {
  const schleier = h("div", {
    class: "schleier",
    onmousedown: (ev) => { if (ev.target === schleier) zu(); },
  });
  const tafel = h("div", { class: "tafel", role: "dialog", "aria-modal": "true" });
  if (name) tafel.dataset.tafel = name;   // benennt die Lage, u. a. für Tests
  schleier.append(tafel);

  function zu() {
    schleier.remove();
    document.removeEventListener("keydown", beiTaste, true);
    beiSchliessen?.();
  }

  function beiTaste(ev) {
    if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); zu(); return; }
    // Fokusfalle: der Tabulator darf nicht in die Liste dahinter.
    if (ev.key === "Tab") {
      const ziele = [...tafel.querySelectorAll("button, input, textarea, select, [tabindex]")]
        .filter((n) => !n.disabled && n.offsetParent !== null);
      if (!ziele.length) return;
      const erste = ziele[0]; const letzte = ziele[ziele.length - 1];
      if (!ev.shiftKey && document.activeElement === letzte) { ev.preventDefault(); erste.focus(); }
      if (ev.shiftKey && document.activeElement === erste) { ev.preventDefault(); letzte.focus(); }
      return;
    }
    // Alles Übrige gehört der Tafel. Ohne diese Zeile schlagen die
    // Tastenkürzel der Liste dahinter durch — `Enter` auf dem Knopf
    // "nächste Einsendung" bestätigte dann ein Element, statt den Knopf zu
    // drücken, und das Journal bekam eine `confirm`-Zeile NACH dem
    // Abschluss. Nur die Weitergabe wird gestoppt, nicht die Wirkung:
    // Tippen im Textfeld und Enter auf einem Knopf bleiben unberührt.
    ev.stopPropagation();
  }

  document.addEventListener("keydown", beiTaste, true);
  document.body.append(schleier);
  inhalt(tafel, zu);
  // Nur einspringen, wenn der Inhalt den Fokus nicht selbst gesetzt hat.
  // Die Bilanz stellt ihn ausdrücklich auf "nächste Einsendung", damit
  // `Enter` sofort weitergeht — das darf hier nicht überschrieben werden.
  if (!tafel.contains(document.activeElement)) {
    tafel.querySelector("input, textarea, button")?.focus();
  }
  return zu;
}

// ------------------------------------------------------- Kürzelübersicht ---
// Gezeichnet aus derselben Tabelle, die die Tasten bedient (tasten.js) —
// eine zweite Liste würde irgendwann abweichen.

export const zeigeHilfe = () => zeigeTafel((tafel, zu) => {
  fill(tafel, 
    h("h2", { text: "Tastenkürzel" }),
    h("p", { class: "lead", text: "Die Erfassung läuft vollständig ohne Maus — bis auf das Markieren im Bild." }),
    h("div", { class: "kuerzeltafel" },
      BELEGUNG.filter((b) => b.zweck).map((b) =>
        h("div", {}, h("kbd", { text: b.kappe }), h("span", { text: b.zweck }))),
    ),
    h("p", { class: "lead", style: "margin:14px 0 0", text: "Leertaste gedrückt halten verschiebt das Bild, ohne das Werkzeug zu wechseln." }),
    h("div", { class: "knopfreihe" }, h("button", { class: "haupt", onclick: zu }, "verstanden")),
  );
}, { name: "hilfe" });

// ------------------------------------------------------------ Abschließen ---
// Vollständig ist nicht gleich fertig (Konzept 7): Abschließen bleibt ein
// bewusster Klick, weil man auch bei hundert Prozent noch etwas ergänzen
// können muss. Umgekehrt hält nichts jemanden auf, der bewusst früher
// abschließen will — die Warnung nennt nur, was offen bleibt.

export const zeigeAbschluss = (erf, weiter) => zeigeTafel((tafel, zu) => {
  const p = erf.fortschritt();
  const unsichere = erf.elemente().filter((i) => i.uncertain);
  let fehlerzeile = null;
  const kommentar = h("textarea", {
    class: "notizfeld",
    style: "min-height:56px",
    placeholder: "Kommentar zur Einsendung (freiwillig)",
  });

  fill(tafel, 
    h("h2", { text: "Einsendung abschließen" }),
    h("p", { class: "lead", text: erf.uid }),

    p.complete ? null : h("div", { class: "warnung" },
      `${p.total - p.decided} von ${p.total} Elementen der Musterlösung sind noch nicht entschieden. `
      + "Sie zählen beim Abschließen als nicht im Bild vorhanden."),

    h("div", { class: "bilanz" },
      kachel(p.decided, "entschieden"),
      kachel(p.total - p.decided, "offen"),
      kachel(`+${p.added}`, "ergänzt"),
      kachel(unsichere.length, "unsicher"),
    ),

    unsichere.length
      ? h("fieldset", { class: "block" },
          h("legend", { text: "als unsicher gekennzeichnet" }),
          unsichere.map((i) => h("div", { style: "font-size:12px" },
            h("b", { text: i.name || i.id }),
            i.note ? h("span", { style: "color:var(--leise)", text: ` — ${i.note}` }) : null)))
      : null,

    h("div", { style: "margin-top:12px" }, kommentar),

    h("div", { class: "knopfreihe" },
      h("button", { onclick: zu }, "zurück"),
      h("button", {
        class: "haupt",
        onclick: async (ev) => {
          ev.target.disabled = true;
          ev.target.textContent = "schreibe …";
          try {
            const ergebnis = await erf.abschliessen({ kommentar: kommentar.value });
            zu();
            weiter(ergebnis);
          } catch (ex) {
            ev.target.disabled = false;
            ev.target.textContent = "abschließen";
            fehlerzeile?.remove();
            fehlerzeile = h("p", { style: "color:var(--alarm);font-size:12px", text: `Abschließen fehlgeschlagen: ${ex.message}` });
            tafel.append(fehlerzeile);
          }
        },
      }, "abschließen"),
    ),
  );
}, { name: "abschluss" });

const kachel = (wert, wort) => h("div", {}, h("b", { text: String(wert) }), h("span", { text: wort }));

// --------------------------------------------------------- Übergangskarte ---
// Die Karte zwischen zwei Diagrammen (Konzept 8.3) — die eigentliche Bühne
// des Spiels: Avatar seitlich, die verdienten Punkte einzeln aufploppend,
// der Set-Balken rückt sichtbar vor, darunter "nächste Einsendung".
//
// Und das Wichtigste: `Enter` überspringt sofort. Der Knopf hat von der
// ersten Zehntelsekunde an den Fokus, und nichts auf dieser Karte muss
// abgewartet werden — wer im Fluss ist, drückt durch und sieht nur den
// Balken zucken. Etwas, das fünfzigmal drei Sekunden erzwingt, wird beim
// zwölften Mal zum Ärgernis.

export const zeigeBilanz = (ergebnis, weiter, ausstattung = null) => {
  const uhren = [];
  const spaeter = (ms, tun) => uhren.push(setTimeout(tun, ms));
  const ruhig = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return zeigeTafel((tafel, zu) => {
    const c = ergebnis.diff_counts || {};
    const p = ergebnis.punkte || {};
    const set = ergebnis.set || null;

    const posten = [
      { wert: p.grund, wort: "Einsendung abgeschlossen" },
      p.serie ? { wert: p.serie, wort: `Tagesserie · ${p.serientag}. Tag` } : null,
    ].filter((x) => x && x.wert);

    const postenFeld = h("div", { class: "posten" });
    const standFeld = h("p", { class: "stand" });
    const balken = h("i");

    fill(tafel,
      h("div", { class: "uebergang" },
        ausstattung ? h("div", { class: "uebergang-avatar" }, avatarKnoten(ausstattung, 96)) : null,
        h("div", { class: "uebergang-text" },
          h("h2", { text: "abgeschlossen" }),
          h("p", { class: "lead", text: `${ergebnis.uid} — submission.json, diff.json, journal.jsonl und meta.json liegen unter OUT_DIR.` }),
          postenFeld,
          standFeld,
          set && set.gesamt
            ? h("div", { class: "setvorschub" },
                h("div", { class: "setvorschub-kopf" },
                  h("span", { text: set.task }),
                  h("span", { class: "zaehler" },
                    h("b", { text: String(set.fertig) }), ` von ${set.gesamt} Einsendungen`)),
                h("div", { class: "strecke" }, balken))
            : null,
          // Ein neues Abzeichen ist selten genug, dass es stehenbleiben darf.
          ...(ergebnis.abzeichen_neu || []).map((a) =>
            h("p", { class: "orden-neu" }, h("b", { text: a.name }), h("span", { text: ` — ${a.wozu}` }))),
        ),
      ),

      h("div", { class: "bilanz" },
        kachel(c.remove ?? 0, "gestrichen"),
        kachel(c.add ?? 0, "ergänzt"),
        kachel(c.rename ?? 0, "umbenannt"),
        kachel(c.attr ?? 0, "Attribute"),
      ),

      h("div", { class: "knopfreihe" },
        h("button", { onclick: () => { zu(); weiter("liste"); } }, "zur Warteschlange"),
        h("button", {
          class: "haupt",
          onclick: () => { zu(); weiter("naechste"); },
        }, "nächste Einsendung", h("span", { class: "kappe", text: "Enter" })),
      ),
    );

    // Der Fokus zuerst, die Aufmachung danach: sonst hinge `Enter` an
    // einer Zeitschaltuhr.
    tafel.querySelector(".haupt")?.focus();

    // Die Posten ploppen einzeln auf; wer wartet, sieht das Zählen, wer
    // nicht wartet, verpasst nichts, weil der Stand ohnehin darunter steht.
    posten.forEach((s, i) => {
      const zeile = h("div", { class: "posten-zeile" },
        h("b", { text: `+${s.wert}` }), h("span", { text: s.wort }));
      postenFeld.append(zeile);
      if (ruhig) { zeile.classList.add("ist-da"); return; }
      spaeter(120 + i * 260, () => zeile.classList.add("ist-da"));
    });

    if (typeof p.stand === "number") {
      const zeigen = () => fill(standFeld, h("b", { text: String(p.stand) }), " Punkte insgesamt");
      if (ruhig) zeigen(); else spaeter(120 + posten.length * 260, zeigen);
    }

    // Der Balken startet auf dem Stand VOR dieser Einsendung und rückt
    // dann vor — sonst stünde er schon fertig da und die Strecke, die man
    // gerade gemacht hat, wäre unsichtbar.
    if (set && set.gesamt) {
      const anteil = (n) => `${Math.round((n / set.gesamt) * 100)}%`;
      balken.style.width = ruhig ? anteil(set.fertig) : anteil(Math.max(0, set.fertig - 1));
      if (!ruhig) spaeter(420, () => { balken.style.width = anteil(set.fertig); });
    }
  }, {
    name: "bilanz",
    beiSchliessen: () => uhren.forEach(clearTimeout),
  });
};

// ----------------------------------------------------------- Zurückstellen ---

export const zeigeZurueckstellen = (erf, danach) => zeigeTafel((tafel, zu) => {
  const grund = h("input", { type: "text", style: "width:100%", placeholder: "Grund (freiwillig) — z. B. „Kardinalitäten unleserlich\"" });
  fill(tafel, 
    h("h2", { text: "Zurückstellen" }),
    h("p", { class: "lead", text: "Der Entwurf bleibt vollständig erhalten. Die Einsendung wandert ans Ende der Warteschlange." }),
    grund,
    h("div", { class: "knopfreihe" },
      h("button", { onclick: zu }, "weiterarbeiten"),
      h("button", {
        class: "haupt",
        onclick: async () => { await erf.zurueckstellen(grund.value); zu(); danach(); },
      }, "zurückstellen"),
    ),
  );
}, { name: "zurueckstellen" });

// ---------------------------------------------------------------- Konfetti ---
// Aus der Liste dessen, was bleibt (Konzept 5.1). Dreißig Zeilen Canvas,
// keine Abhängigkeit, respektiert `prefers-reduced-motion`.
//
// Die Form kommt aus der Ausstattung (Konzept 8.2, Kategorie Konfetti) und
// ist der ganze Unterschied zwischen den Varianten: Quadrate von Anfang an,
// Rauten, Ellipsen und Dreiecke gekauft. Auch das sind die Formen der
// Chen-Notation — Beziehung, Attribut, ISA.

const FORMEN = {
  quadrat: (ctx, d, h_) => ctx.fillRect(-d / 2, -h_ / 2, d, h_),
  raute: (ctx, d, h_) => {
    ctx.beginPath();
    ctx.moveTo(0, -h_ / 2); ctx.lineTo(d / 2, 0); ctx.lineTo(0, h_ / 2); ctx.lineTo(-d / 2, 0);
    ctx.closePath(); ctx.fill();
  },
  ellipse: (ctx, d, h_) => {
    ctx.beginPath();
    ctx.ellipse(0, 0, d / 2, Math.max(0.6, h_ / 2), 0, 0, Math.PI * 2);
    ctx.fill();
  },
  dreieck: (ctx, d, h_) => {
    ctx.beginPath();
    ctx.moveTo(0, -h_ / 2); ctx.lineTo(d / 2, h_ / 2); ctx.lineTo(-d / 2, h_ / 2);
    ctx.closePath(); ctx.fill();
  },
};

export function konfetti(ausstattung = null) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const zeichne = FORMEN[konfettiForm(ausstattung)] || FORMEN.quadrat;
  const c = h("canvas", { id: "konfetti", width: innerWidth, height: innerHeight });
  document.body.append(c);
  const ctx = c.getContext("2d");
  const farben = ["#31527d", "#a5701d", "#3f7a4a", "#7c3aed", "#b42318"];
  const teile = Array.from({ length: 90 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 240,
    y: innerHeight * 0.42,
    vx: (Math.random() - 0.5) * 9,
    vy: -Math.random() * 11 - 3,
    d: Math.random() * 6 + 4,
    f: farben[Math.floor(Math.random() * farben.length)],
    w: Math.random() * Math.PI,
  }));
  let rahmen = 0;
  (function lauf() {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const t of teile) {
      t.vy += 0.32; t.x += t.vx; t.y += t.vy; t.w += 0.12;
      ctx.fillStyle = t.f;
      // Das Kippen um die eigene Achse steckt in der Höhe, nicht in einer
      // Drehung: ein `rotate` je Teil kostet dreimal so viel und sieht bei
      // 90 Schnipseln nicht anders aus.
      ctx.save();
      ctx.translate(t.x, t.y);
      zeichne(ctx, t.d, t.d * Math.abs(Math.cos(t.w)));
      ctx.restore();
    }
    if (++rahmen < 130) requestAnimationFrame(lauf); else c.remove();
  })();
}
