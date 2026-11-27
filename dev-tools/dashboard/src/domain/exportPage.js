// Reine Export-Domain-Helfer. ID-Regel und Reason-Labels werden auf der
// Page genutzt, der eigentliche Eligibility-Check + Match lebt im Python-CLI.

export const SHORT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

// UI-Labels fuer die static-reasons aus /api/export/inventory, die
// Gate-Reasons aus /api/promote/run und die uebernommenen Reasons aus
// /api/export/run. Schluessel kommen vom Backend.
export const REASON_LABEL = {
  submission_missing: "submission.json fehlt",
  submission_not_greenlit: "submission nicht greenlit",
  correction_missing: "correction.json fehlt",
  correction_not_greenlit: "correction nicht greenlit",
  additive_not_greenlit: "additive nicht greenlit",
  match_failed: "Match gegen Musterloesung nicht bestanden",
  match_error: "Match-Fehler (Comparator/IO)",
  no_reference: "keine reference.json im Set (Gate nicht fahrbar)",
  // Kommt nur aus dem Export: das Sample liegt nicht in 07-final und die
  // _promote_summary.json weiss auch keinen genaueren Grund (Set nie
  // promotet, oder Summary aelter als der Stand auf Platte).
  not_promoted: "nicht promotet (kein Eintrag in 07-final)",
};

export function reasonLabel(key) {
  return REASON_LABEL[key] || key;
}
