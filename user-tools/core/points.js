// Punktewirtschaft (Konzept 8.1).
//
// Dimensioniert auf zwei Sets zu grob hundert Einsendungen. Ausdrücklich
// keine Punkte pro Element (sonst lohnt sich Aufblähen) und keine Zeitboni
// (sonst lohnt sich Hetzen). Der größte Einzelposten hängt an der
// Verifikation — Sorgfalt zahlt sich damit besser aus als Tempo.
//
// Das Protokoll `_state/points.jsonl` ist die einzige Quelle. Der Shop liest
// nur daraus; er schreibt nie zurück.

export const PUNKTE_BASIS = 10;
export const PUNKTE_VERIFIKATION = 15;
export const SERIE_MIN_PRO_TAG = 3;   // ab so vielen Einsendungen zählt ein Tag

// Schwierigkeitsfaktor 1,0 bis 1,5, abgeleitet aus der Elementzahl der
// Musterlösung. Fest je Aufgabe, nicht beeinflussbar — deshalb eine reine
// Funktion der Musterlösung, nirgends gespeichert.
export function schwierigkeitsfaktor(elementCount) {
  const n = Number(elementCount) || 0;
  if (n <= 15) return 1.0;
  const steps = Math.floor((n - 15) / 5);           // je 5 Elemente +0,1
  return Math.min(1.5, Math.round((1.0 + steps * 0.1) * 10) / 10);
}

export function grundpunkte(elementCount) {
  return Math.round(PUNKTE_BASIS * schwierigkeitsfaktor(elementCount));
}

// Tagesserie: 2. Tag +5, 3. Tag +10, ab 4. Tag +15. `streakDay` ist der
// wievielte zusammenhängende Tag es ist (1 = heute zum ersten Mal).
export function serienbonus(streakDay) {
  if (streakDay <= 1) return 0;
  if (streakDay === 2) return 5;
  if (streakDay === 3) return 10;
  return 15;
}

const dayOf = (iso) => String(iso || "").slice(0, 10);

function prevDay(day) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Wievielter Serientag ist `today` für diesen Nutzer? Ein Tag zählt erst ab
// SERIE_MIN_PRO_TAG abgeschlossenen Einsendungen — sonst wäre die Serie mit
// einer Einsendung pro Tag zu billig.
export function serienTag(ledger, user, today) {
  const proTag = new Map();
  for (const l of ledger) {
    if (l.user !== user || l.anlass !== "abschluss") continue;
    const d = dayOf(l.t);
    proTag.set(d, (proTag.get(d) || 0) + 1);
  }
  if ((proTag.get(today) || 0) < SERIE_MIN_PRO_TAG) return 0;
  let streak = 1;
  let cursor = prevDay(today);
  while ((proTag.get(cursor) || 0) >= SERIE_MIN_PRO_TAG) {
    streak += 1;
    cursor = prevDay(cursor);
  }
  return streak;
}

// Wurde der Serienbonus für diesen Tag schon ausgezahlt?
export function serieSchonGezahlt(ledger, user, today) {
  return ledger.some((l) => l.user === user && l.anlass === "serie" && dayOf(l.t) === today);
}

export function kontostand(ledger, user) {
  return ledger
    .filter((l) => l.user === user)
    .reduce((sum, l) => sum + (Number(l.punkte) || 0), 0);
}

// Verdiente Punkte nach Anlass — für die Vitrine.
export function aufschluesselung(ledger, user) {
  const out = {};
  for (const l of ledger) {
    if (l.user !== user) continue;
    out[l.anlass] = (out[l.anlass] || 0) + (Number(l.punkte) || 0);
  }
  return out;
}

export function ledgerLine({ user, punkte, anlass, uid = null }, now = new Date()) {
  return JSON.stringify({
    t: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
    user, punkte, anlass, uid,
  });
}
