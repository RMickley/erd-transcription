// Abzeichen für die Vitrine (Konzept 8.3).
//
// Nichts davon wird gespeichert: ein Abzeichen ist eine Frage an die Zahlen,
// die ohnehin dastehen (`points.jsonl`, `index.json`). Damit kann es weder
// veralten noch verlorengehen, und es gibt keinen zweiten Ort, an dem der
// Fortschritt gepflegt werden müsste.
//
// Alle Bedingungen hängen an geleisteter Arbeit oder an der Verifikation.
// Ausdrücklich KEIN Abzeichen für Tempo (sonst lohnt sich Hetzen), keines
// für die Zahl der Elemente (sonst lohnt sich Aufblähen) und keines für die
// Zahl der Unsicher-Kennzeichnungen — die ist der Kanal für echte Zweifel
// und darf nicht zur Währung werden.

export const ABZEICHEN = [
  { id: "erste", name: "Erste Erfassung", wozu: "eine Einsendung abgeschlossen", pruef: (s) => s.abschluesse >= 1 },
  { id: "zehn", name: "Zehn Diagramme", wozu: "zehn Einsendungen abgeschlossen", pruef: (s) => s.abschluesse >= 10 },
  { id: "fuenfundzwanzig", name: "Halbes Set", wozu: "25 Einsendungen abgeschlossen", pruef: (s) => s.abschluesse >= 25 },
  { id: "hundert", name: "Das ganze Vorhaben", wozu: "100 Einsendungen abgeschlossen", pruef: (s) => s.abschluesse >= 100 },
  { id: "set", name: "Set vollständig", wozu: "eine Aufgabe komplett erfasst", pruef: (s) => s.sets_komplett >= 1 },
  { id: "serie2", name: "Zwei Tage am Stück", wozu: "an zwei Tagen hintereinander je drei Einsendungen", pruef: (s) => s.serie_best >= 2 },
  { id: "serie4", name: "Vier Tage am Stück", wozu: "an vier Tagen hintereinander je drei Einsendungen", pruef: (s) => s.serie_best >= 4 },
  { id: "passt10", name: "Zehnmal bestätigt", wozu: "zehn Erfassungen kamen als „passt\" zurück", pruef: (s) => s.verifiziert_passt >= 10 },
];

export function verdienteAbzeichen(statistik) {
  const s = {
    abschluesse: 0, sets_komplett: 0, serie_best: 0, verifiziert_passt: 0, ...statistik,
  };
  return ABZEICHEN.map((a) => ({ id: a.id, name: a.name, wozu: a.wozu, verdient: !!a.pruef(s) }));
}

// Die längste zusammenhängende Tagesserie, die je gelaufen ist — anders als
// `serienTag` in points.js, das nur die heute laufende zählt. Für die
// Vitrine ist die Bestmarke die interessantere Zahl: sie geht nicht wieder
// weg, wenn man einen Tag aussetzt.
export function besteSerie(ledger, user, minProTag = 3) {
  const proTag = new Map();
  for (const l of ledger) {
    if (l.user !== user || l.anlass !== "abschluss") continue;
    const d = String(l.t || "").slice(0, 10);
    proTag.set(d, (proTag.get(d) || 0) + 1);
  }
  const tage = [...proTag.entries()].filter(([, n]) => n >= minProTag).map(([d]) => d).sort();
  let best = 0; let lauf = 0; let vorher = null;
  for (const tag of tage) {
    const d = new Date(`${tag}T00:00:00Z`);
    const gestern = new Date(d); gestern.setUTCDate(d.getUTCDate() - 1);
    lauf = vorher === gestern.toISOString().slice(0, 10) ? lauf + 1 : 1;
    vorher = tag;
    if (lauf > best) best = lauf;
  }
  return best;
}
