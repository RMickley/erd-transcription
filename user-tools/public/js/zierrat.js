// Was vom Spiel in der Oberfläche gebraucht wird (Konzept 8).
//
// Eine Datei für alles, was Avatar, Punkte und Ausstattung angeht — damit
// die drei Ansichten sie benutzen können, ohne voneinander zu wissen, und
// damit man an genau einer Stelle nachsehen kann, wenn der Spielkram
// jemandem im Weg steht.
//
// WICHTIG: Die Erfassungsseite zeigt nichts davon (Konzept 8.3, "dort
// zählt nur das Diagramm"). Sie holt sich hier ausschließlich die
// Stiftwerte und die Konfettiform — beides Dinge, die man sieht, ohne dass
// eine Zahl im Bild steht.

import { h } from "./dom.js";
import { api, erfasser } from "./api.js";
import { avatarSvg } from "../core/avatar.js";
import { STANDARD_AUSSTATTUNG, STIFTE, KONFETTI_FORMEN } from "../core/shop.js";

// Die zuletzt gesehene Ausstattung liegt im Browser. Zwei Gründe: die
// Erfassungsseite braucht Stift und Konfetti sofort und synchron, ohne
// dafür eine Anfrage aufzuhalten — und wenn der Shop-Dienst gerade nicht
// läuft, sieht trotzdem alles so aus wie beim letzten Mal.
const SCHLUESSEL = "erfassung.ausstattung";

const alle = () => {
  try { return JSON.parse(localStorage.getItem(SCHLUESSEL) || "{}"); } catch { return {}; }
};

export function ausstattungJetzt(user = erfasser.get()) {
  return { ...STANDARD_AUSSTATTUNG, ...(alle()[user] || {}) };
}

function merkeAusstattung(user, ausstattung) {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify({ ...alle(), [user]: ausstattung || {} }));
  } catch { /* privater Modus, egal */ }
}

// Der volle Spielstand vom Server. Nebenbei wandert die Ausstattung in den
// Speicher, damit die Erfassungsseite sie ohne Anfrage hat.
export async function spielstand() {
  const s = await api.points();
  merkeAusstattung(s.user, s.ausstattung);
  return s;
}

// ------------------------------------------------------------- Bausteine ---

// Das SVG stammt vollständig aus `core/avatar.js` und enthält nie eine
// Zeichenkette von außen — deshalb darf es hier als Markup eingehängt
// werden (dom.js: "nur für eigenes Markup").
//
// Die Figur zeichnet in genau einer Farbe, und die gibt es in zwei
// Fassungen — dieselbe Lösung, die app.css für die Typfarben hat. Ohne sie
// stünde ein schiefergrauer Avatar auf fast schwarzem Papier.
const istDunkel = () =>
  !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;

export const avatarKnoten = (ausstattung, groesse = 96, titel = null) =>
  h("span", {
    class: "avatar-feld",
    style: `width:${groesse}px;height:${groesse}px`,
    html: avatarSvg(ausstattung, { groesse, titel, dunkel: istDunkel() }),
  });

export const stiftWerte = (ausstattung) => STIFTE[ausstattung?.stift] || STIFTE.typfarbe;
export const konfettiForm = (ausstattung) => KONFETTI_FORMEN[ausstattung?.konfetti] || KONFETTI_FORMEN.quadrate;
