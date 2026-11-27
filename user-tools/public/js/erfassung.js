// Der Erfassungszustand einer Einsendung: alle Aktionen der Kernschleife,
// der Rückgängig-Stapel, der Journalpuffer und das entprellte Speichern.
//
// Es gibt genau einen Weg, den Zustand zu ändern: `tue()`. Daran hängen
// untrennbar drei Dinge — der Schnappschuss für `U`, die Journalzeile und
// das Neuzeichnen. Wer eine Aktion ergänzt, bekommt Rückgängig und
// Protokoll geschenkt und kann beides nicht vergessen.

import {
  normalizeFromWire, progress, allElements, findElement, neighbourId, advanceId,
  setStatus, patchElement, dropElement, addElement, addAttribute, patchAttribute,
  toggleAttributeDropped, addParticipant, patchParticipant, removeParticipant,
  addIsaMember, patchIsaMember, removeIsaMember, addStroke, removeStrokes,
  cardString, OPEN, CONFIRMED, DROPPED,
} from "../core/model.js";
import { api, draftBeacon } from "./api.js";

const ENTPRELLUNG_MS = 1200;
const STAPEL_TIEFE = 200;

export function erfassungAnlegen({ task, id, reference, draft, onChange }) {
  const uid = `${task}/${id}`;

  // Frischer Start heißt: die Musterlösung ist der Entwurf. Genau das meint
  // "die Erfassung geht von der Musterlösung aus" (Konzept 1) — es gibt
  // keinen leeren Anfangszustand, den jemand füllen müsste.
  const frisch = !draft?.state;
  let zustand = frisch
    ? normalizeFromWire(reference || { nodes: [], edges: [] }, uid)
    : draft.state;

  const stapel = [];            // Rückgängig: Schnappschüsse vor der Änderung
  let ereignisse = [];          // Journalpuffer, reist mit dem nächsten Entwurf
  let aktivId = allElements(zustand)[0]?.id || null;
  let uhr = null;
  let offen = frisch;           // ungespeicherte Änderungen?
  let gespeichertAm = draft?.gespeichert_am || null;
  let fehler = null;
  let beendet = false;          // nach dem Abschließen keinen Entwurf mehr anlegen
  const begonnen = Date.now();

  // Beim Umbenennen wird vor dem ersten Tastendruck einmal gemerkt, wie es
  // vorher hieß — sonst läge für jeden Buchstaben ein eigener
  // Rückgängig-Schritt und eine eigene Journalzeile im Protokoll.
  let namensEdit = null;

  // Eine Bedienhandlung soll genau EIN Neuzeichnen auslösen, auch wenn sie
  // aus mehreren Schritten besteht (bestätigen ändert den Zustand UND rückt
  // weiter). Ohne die Bündelung zeichnet die Liste mittendrin mit halb
  // aktualisiertem Zustand — und weil das Entfernen eines fokussierten
  // Feldes ein `blur` auslöst, ruft dieses Neuzeichnen sich selbst wieder
  // auf. Genau daran ist die erste Fassung gescheitert.
  let tiefe = 0;
  let ausstehend = false;

  function notify(bereich = "alles") {
    if (tiefe > 0) { ausstehend = true; return; }
    onChange?.(bereich);
  }

  function buendel(fn) {
    tiefe += 1;
    try { return fn(); } finally {
      tiefe -= 1;
      if (tiefe === 0 && ausstehend) { ausstehend = false; onChange?.("alles"); }
    }
  }

  function protokoll(ev, felder = {}) {
    ereignisse.push({ ev, ...felder });
  }

  // Eine Aktion: Schnappschuss, Änderung, Journalzeile, speichern.
  function tue(ev, felder, fn) {
    const vorher = zustand;
    const neu = fn(zustand);
    if (neu === vorher) return;
    stapel.push({ zustand: vorher, ev, id: felder?.id ?? felder?.owner ?? null });
    if (stapel.length > STAPEL_TIEFE) stapel.shift();
    zustand = neu;
    protokoll(ev, felder);
    aendern();
  }

  function aendern() {
    offen = true;
    clearTimeout(uhr);
    uhr = setTimeout(() => { speichern(); }, ENTPRELLUNG_MS);
    notify();
  }

  async function speichern() {
    clearTimeout(uhr);
    // Nach dem Abschließen ist der Entwurf gelöscht und die Einsendung
    // fertig. Ein nachgeschobener Zwischenstand würde sie stillschweigend
    // wieder auf "in Arbeit" setzen.
    if (beendet) return;
    if (!offen && !ereignisse.length) return;
    const mit = ereignisse;
    ereignisse = [];
    offen = false;
    try {
      const antwort = await api.draft(task, id, { state: zustand, events: mit });
      gespeichertAm = antwort.gespeichert_am;
      fehler = null;
    } catch (ex) {
      // Nichts geht verloren: die Ereignisse wandern zurück in den Puffer
      // und der Zustand gilt weiter als ungespeichert.
      ereignisse = [...mit, ...ereignisse];
      offen = true;
      fehler = ex.message;
    }
    // Nur der Streifen: das Speichern darf die Liste nicht neu bauen,
    // sonst springt beim Tippen alle 1,2 s der Cursor.
    notify("streifen");
  }

  // Letzter Versuch beim Zugehen des Tabs. `sendBeacon` überlebt das
  // Entladen, ein laufendes `fetch` nicht zuverlässig.
  function abschiedsgruss() {
    if (beendet) return;
    if (!offen && !ereignisse.length) return;
    if (draftBeacon(task, id, { state: zustand, events: ereignisse })) {
      ereignisse = [];
      offen = false;
    }
  }

  // ------------------------------------------------------------ Aktionen ---

  const el = (id) => findElement(zustand, id);

  const api_ = {
    uid, task, id,
    reference,

    zustand: () => zustand,
    aktiv: () => aktivId,
    aktivesElement: () => (aktivId ? el(aktivId) : null),
    fortschritt: () => progress(zustand),
    elemente: () => allElements(zustand),
    gespeichertAm: () => gespeichertAm,
    ungespeichert: () => offen,
    fehler: () => fehler,
    dauer: () => Math.round((Date.now() - begonnen) / 1000),
    rueckgaengigMoeglich: () => stapel.length > 0,

    // ---- Bewegung. Ändert nichts, also weder Stapel noch Protokoll. ----
    setzeAktiv(id) { if (id && id !== aktivId) { aktivId = id; notify(); } },
    weiter() { api_.setzeAktiv(neighbourId(zustand, aktivId, 1)); },
    zurueck() { api_.setzeAktiv(neighbourId(zustand, aktivId, -1)); },

    // ---- Die beiden Entscheidungen (Konzept 6.3) ----
    bestaetigen(id = aktivId) {
      buendel(() => {
        const e = el(id); if (!e) return;
        const raus = e.status === DROPPED;
        tue(raus ? "restore" : "confirm", { id }, (s) => setStatus(s, id, CONFIRMED));
        aktivId = advanceId(zustand, id);
        notify();
      });
    },

    streichen(id = aktivId) {
      buendel(() => {
        const e = el(id); if (!e) return;
        // Eine Ergänzung, die gestrichen wird, verschwindet ganz: sie hat
        // kein Gegenstück in der Musterlösung, das man aufheben müsste.
        if (e.added) {
          const naechste = neighbourId(zustand, id, 1);
          tue("delete", { id, label: e.name }, (s) => dropElement(s, id));
          aktivId = naechste === id ? allElements(zustand)[0]?.id || null : naechste;
          notify();
          return;
        }
        tue("remove", { id }, (s) => setStatus(s, id, DROPPED));
        aktivId = advanceId(zustand, id);
        notify();
      });
    },

    // Die Mausabkürzung aus Konzept 6.3: offen → bestätigt → gestrichen →
    // offen. Bleibt erhalten, ist aber nicht mehr der Hauptweg.
    zyklus(id) {
      const e = el(id); if (!e) return;
      const jetzt = e.status || OPEN;
      if (jetzt === OPEN) tue("confirm", { id }, (s) => setStatus(s, id, CONFIRMED));
      else if (jetzt === CONFIRMED) tue("remove", { id }, (s) => setStatus(s, id, DROPPED));
      else tue("restore", { id }, (s) => setStatus(s, id, OPEN));
    },

    // ---- Unsicher: unabhängiges Kennzeichen, kein vierter Zustand ----
    unsicher(id = aktivId, note) {
      const e = el(id); if (!e) return;
      const an = !e.uncertain;
      tue("uncertain", { id, on: an, note: an ? (note || e.note || undefined) : undefined },
        (s) => patchElement(s, id, { uncertain: an, note: an ? (note ?? e.note ?? "") : "" }));
    },

    notiz(id, text) {
      const e = el(id); if (!e || (e.note || "") === text) return;
      tue("uncertain", { id, on: true, note: text },
        (s) => patchElement(s, id, { uncertain: true, note: text }));
    },

    // ---- Umbenennen ----
    // `nameTippen` ändert nur den Zustand; erst `nameFest` schreibt einen
    // Rückgängig-Schritt und eine Journalzeile. Sonst stünde jeder Buchstabe
    // einzeln im Protokoll.
    nameBeginn(id) {
      const e = el(id);
      if (!e || namensEdit?.id === id) return;
      namensEdit = { id, vorher: zustand, von: e.name || "" };
    },

    nameTippen(id, wert) {
      api_.nameBeginn(id);
      zustand = patchElement(zustand, id, { name: wert });
      aendern();
    },

    nameFest(id) {
      const bearbeitung = namensEdit;
      namensEdit = null;
      if (!bearbeitung || bearbeitung.id !== id) return;
      const e = el(id);
      const nach = e?.name || "";
      if (nach === bearbeitung.von) return;
      stapel.push({ zustand: bearbeitung.vorher, ev: "rename", id });
      protokoll("rename", { id, from: bearbeitung.von, to: nach });
      notify();
    },

    etype(id, wert) {
      const e = el(id); if (!e) return;
      tue("etype", { id, from: e.etype || "stark", to: wert },
        (s) => patchElement(s, id, { etype: wert }));
    },

    // ---- Ergänzen (Konzept 6.4) ----
    ergaenzen(kind, name) {
      const sauber = String(name || "").trim();
      if (!sauber) return null;
      return buendel(() => {
        const vorher = zustand;
        const neu = addElement(zustand, kind, sauber);
        const frischesEl = allElements(neu).find((i) => !allElements(vorher).some((v) => v.id === i.id));
        stapel.push({ zustand: vorher, ev: "add", id: frischesEl?.id || null });
        zustand = neu;
        protokoll("add", { id: frischesEl?.id, kind, label: sauber });
        aktivId = frischesEl?.id || aktivId;
        aendern();
        return frischesEl?.id || null;
      });
    },

    // ---- Attribute ----
    attributErgaenzen(ownerId, label) {
      const sauber = String(label || "").trim();
      if (!sauber) return;
      tue("attr_add", { owner: ownerId, label: sauber }, (s) => addAttribute(s, ownerId, sauber));
    },

    attributUmschalten(ownerId, attrId) {
      const owner = el(ownerId);
      const a = (owner?.attributes || []).find((x) => x.id === attrId);
      if (!a) return;
      const ev = a.dropped ? "restore" : "attr_remove";
      tue(ev, { owner: ownerId, label: a.name }, (s) => toggleAttributeDropped(s, ownerId, attrId));
    },

    attributName(ownerId, attrId, wert) {
      zustand = patchAttribute(zustand, ownerId, attrId, { name: wert });
      aendern();
    },

    attributNameFest(ownerId, attrId, von) {
      const owner = el(ownerId);
      const a = (owner?.attributes || []).find((x) => x.id === attrId);
      if (!a || (a.name || "") === von) return;
      // Ein umbenanntes Attribut ist im Diff attr_remove + attr_add
      // (README, "Umbenennungen") — das Protokoll spiegelt das.
      protokoll("attr_remove", { owner: ownerId, label: von });
      protokoll("attr_add", { owner: ownerId, label: a.name });
      notify();
    },

    pkUmschalten(ownerId, attrId) {
      const owner = el(ownerId);
      const a = (owner?.attributes || []).find((x) => x.id === attrId);
      if (!a) return;
      tue("pk_change", { owner: ownerId, attr: attrId, from: !!a.pk, to: !a.pk },
        (s) => patchAttribute(s, ownerId, attrId, { pk: !a.pk }));
    },

    // ---- Teilnehmer (Konzept 5.4) ----
    kardinalitaet(relId, index, wert) {
      const r = el(relId); if (!r) return;
      const von = cardString(r);
      tue("cardinality", { id: relId, from: von, to: null },
        (s) => patchParticipant(s, relId, index, { cardinality: wert }));
      // `to` ist erst nach der Änderung bekannt.
      const letzte = ereignisse[ereignisse.length - 1];
      if (letzte?.ev === "cardinality") letzte.to = cardString(el(relId));
    },

    teilnehmer(relId, index, entityId) {
      tue("participants", { id: relId, index, to: entityId },
        (s) => patchParticipant(s, relId, index, { entityId }));
    },

    teilnehmerErgaenzen(relId) {
      tue("participants", { id: relId, add: true }, (s) => addParticipant(s, relId));
    },

    teilnehmerStreichen(relId, index) {
      tue("participants", { id: relId, index, remove: true }, (s) => removeParticipant(s, relId, index));
    },

    // ---- ISA ----
    isaMitglied(isaId, index, patch) {
      tue("isa_member", { id: isaId, index }, (s) => patchIsaMember(s, isaId, index, patch));
    },

    isaErgaenzen(isaId) {
      tue("isa_member", { id: isaId, add: true }, (s) => addIsaMember(s, isaId));
    },

    isaStreichen(isaId, index) {
      tue("isa_member", { id: isaId, index, remove: true }, (s) => removeIsaMember(s, isaId, index));
    },

    // ---- Markierungen auf dem Bild ----
    strichHinzu(stroke) {
      zustand = addStroke(zustand, stroke);
      aendern();
    },

    stricheWeg(ids) {
      if (!ids.length) return;
      zustand = removeStrokes(zustand, ids);
      aendern();
    },

    // ---- Rückgängig (Konzept 6.2) ----
    // Kein Wiederherstellen: das Journal soll den Weg zeigen, und ein
    // Vor-und-zurück-Paar sagt weniger als ein ehrliches "hier war Zögern".
    rueckgaengig() {
      const letzte = stapel.pop();
      if (!letzte) return false;
      zustand = letzte.zustand;
      namensEdit = null;
      protokoll("undo", { of: letzte.ev, id: letzte.id || undefined });
      if (letzte.id && findElement(zustand, letzte.id)) aktivId = letzte.id;
      aendern();
      return true;
    },

    // ---- Abschluss ----
    speichern,
    abschiedsgruss,

    async abschliessen({ kommentar }) {
      await speichern();
      const ergebnis = await api.finish(task, id, {
        state: zustand,
        dauer_s: api_.dauer(),
        kommentar: kommentar || "",
      });
      beendet = true;
      clearTimeout(uhr);
      return ergebnis;
    },

    async zurueckstellen(grund) {
      await speichern();
      return api.defer(task, id, { grund: grund || "" });
    },
  };

  // Erstes Öffnen protokollieren. `seed` nur beim frischen Start — beim
  // Wiederaufnehmen ist nichts zu säen.
  protokoll("open", { uid });
  if (frisch) {
    protokoll("seed", { items: allElements(zustand).length });
    offen = true;
    uhr = setTimeout(() => speichern(), ENTPRELLUNG_MS);
  }

  return api_;
}
