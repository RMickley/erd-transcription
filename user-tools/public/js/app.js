// Einstieg und Wegweiser. Zwei Seiten, deshalb zwei Zeilen Router.
//
// Der Zustand hängt an der Adresse (`#/e/autovermietung/001`), damit
// Neuladen und Lesezeichen funktionieren — bei einem Werkzeug, das man
// hundertmal öffnet, ist das kein Luxus.

import { ansichtWarteschlange } from "./ansicht-warteschlange.js";
import { ansichtErfassung } from "./ansicht-erfassung.js";
import { ansichtVitrine } from "./ansicht-vitrine.js";

const wurzel = document.getElementById("app");
let aufraeumen = null;

const gehZu = (adresse) => {
  if (location.hash === adresse) zeichne();
  else location.hash = adresse;
};

async function zeichne() {
  // Die alte Seite bekommt Gelegenheit, ihren Entwurf noch zu speichern und
  // ihre Tastenbindungen wieder zu lösen.
  try { await aufraeumen?.(); } catch { /* egal */ }
  aufraeumen = null;

  const m = /^#\/e\/([^/]+)\/([^/]+)$/.exec(location.hash);
  if (m) {
    aufraeumen = await ansichtErfassung(wurzel, { task: m[1], id: m[2], gehZu });
    document.title = `${m[1]}/${m[2]} — ERD-Erfassung`;
    return;
  }
  if (location.hash === "#/vitrine") {
    aufraeumen = await ansichtVitrine(wurzel, { gehZu });
    document.title = "Vitrine — ERD-Erfassung";
    return;
  }
  aufraeumen = await ansichtWarteschlange(wurzel, { gehZu });
  document.title = "ERD-Erfassung";
}

window.addEventListener("hashchange", zeichne);
zeichne();
