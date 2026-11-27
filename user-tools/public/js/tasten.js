// Tastaturbedienung (Konzept 6.2).
//
// Die Erfassung muss vollständig ohne Maus laufen, abgesehen vom Markieren
// im Bild. Deshalb steht die Belegung hier als EINE Tabelle: sie bedient
// die Tastatur und zeichnet gleichzeitig die Kürzelübersicht unter `?`.
// Zwei Listen, die auseinanderlaufen können, gibt es damit nicht.
//
// `imFeld` heißt: wirkt auch, während der Cursor in einem Textfeld steht.
// Alles andere ist dort ausgeschaltet, sonst könnte man keinen Namen mit
// "x" tippen.

export const BELEGUNG = [
  { kappe: "↓ / J", zweck: "nächstes Element", tasten: ["ArrowDown", "j"], tun: (k) => k.erf.weiter() },
  { kappe: "↑ / K", zweck: "vorheriges Element", tasten: ["ArrowUp", "k"], tun: (k) => k.erf.zurueck() },
  { kappe: "Enter", zweck: "bestätigen — ist im Bild", tasten: ["Enter"], tun: (k) => k.erf.bestaetigen() },
  { kappe: "X", zweck: "streichen — nicht im Bild", tasten: ["x"], tun: (k) => k.erf.streichen() },
  { kappe: "U / Strg+Z", zweck: "rückgängig", tasten: ["u"], tun: (k) => k.erf.rueckgaengig() },
  { kappe: "Strg+Z", zweck: null, tasten: ["z"], strg: true, imFeld: true, tun: (k) => k.erf.rueckgaengig() },
  { kappe: "R", zweck: "umbenennen", tasten: ["r"], tun: (k) => k.fokus(`name:${k.erf.aktiv()}`) },
  { kappe: "A", zweck: "Attribut ergänzen", tasten: ["a"], tun: (k) => k.fokus(`attr-neu:${k.erf.aktiv()}`) },
  { kappe: "N", zweck: "neues Element ergänzen", tasten: ["n"], tun: (k) => k.fokus("neu") },
  { kappe: "F", zweck: "unsicher umschalten", tasten: ["f"], tun: (k) => k.erf.unsicher() },
  { kappe: "M", zweck: "Marker", tasten: ["m"], tun: (k) => k.werkzeug("marker") },
  { kappe: "P", zweck: "Verschieben", tasten: ["p"], tun: (k) => k.werkzeug("schieben") },
  { kappe: "E", zweck: "Radierer", tasten: ["e"], tun: (k) => k.werkzeug("radierer") },
  { kappe: "Strg+Enter", zweck: "Einsendung abschließen", tasten: ["Enter"], strg: true, imFeld: true, tun: (k) => k.abschluss() },

  // Ergänzungen zur Tabelle aus Konzept 6.2 — dort nicht aufgeführt, aber
  // ohne sie käme man an drei Stellen nicht ohne Maus weiter.
  { kappe: "D", zweck: "zurückstellen", tasten: ["d"], tun: (k) => k.zurueckstellen() },
  { kappe: "G", zweck: "Live-Graph auf/zu", tasten: ["g"], tun: (k) => k.graph() },
  { kappe: "Esc", zweck: "Feld verlassen · Tafel schließen", tasten: ["Escape"], imFeld: true, tun: (k) => k.schliessen() },
  { kappe: "?", zweck: "diese Übersicht", tasten: ["?"], tun: (k) => k.hilfe() },
];

const IST_FELD = (el) =>
  el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

export function tastenAnhaengen(kontext) {
  const beiTaste = (ev) => {
    if (ev.defaultPrevented) return;
    // Leertaste hält das Verschieben bereit, ohne das Werkzeug zu wechseln.
    if (ev.code === "Space" && !IST_FELD(ev.target)) {
      kontext.ui.leertaste = true;
      ev.preventDefault();
      return;
    }
    const imFeld = IST_FELD(ev.target);
    const strg = ev.ctrlKey || ev.metaKey;

    for (const b of BELEGUNG) {
      if (!b.tasten.includes(ev.key)) continue;
      if (!!b.strg !== strg) continue;
      if (imFeld && !b.imFeld) continue;
      if (ev.altKey || ev.shiftKey) {
        // "?" braucht auf deutschen Tastaturen die Umschalttaste.
        if (ev.key !== "?") continue;
      }
      ev.preventDefault();
      b.tun(kontext);
      return;
    }
  };

  const beiLoslassen = (ev) => { if (ev.code === "Space") kontext.ui.leertaste = false; };

  window.addEventListener("keydown", beiTaste);
  window.addEventListener("keyup", beiLoslassen);
  return () => {
    window.removeEventListener("keydown", beiTaste);
    window.removeEventListener("keyup", beiLoslassen);
  };
}
