// Symmetrischer Schluessel fuer einen Edge-Lookup. Endpoints in beliebiger
// Reihenfolge ergeben denselben Key (a|b == b|a), damit Map-Aufbau und
// Lookup mit derselben Funktion arbeiten und nicht driften koennen.
// String-Coerce mit `?? ""` ist absichtlich -- null/undefined und 0/false
// fallen alle auf "" zurueck statt mit `||` 0/false zu schlucken.
export function edgeKey(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  return x <= y ? `${x}|${y}` : `${y}|${x}`;
}
