// Die zehn Zeilen DOM-Hilfe, die statt eines Frameworks nötig sind.
//
// Warum kein React: `core/` ist ausdrücklich React-frei gehalten, damit
// derselbe Kern im Server und im Browser läuft (Konzept 9.1). Wenn der
// Kern ohnehin die ganze Logik trägt, bleibt für die Oberfläche eine Liste
// mit Zeilen übrig — dafür einen Bündler, eine Abhängigkeitsliste und eine
// Baustufe im Container einzuziehen, wäre teurer als diese Datei.
//
// `h()` statt innerHTML: Studentennamen landen ungefiltert in der Liste,
// und Textknoten kennen kein Markup.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v;               // nur für eigenes Markup
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && k !== "list" && typeof v !== "object") el[k] = v;
    else el.setAttribute(k, v);
  }
  add(el, children);
  return el;
}

function add(el, children) {
  for (const c of children.flat(4)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const svg = (tag, props = {}, ...children) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  add(el, children);
  return el;
};

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function fill(node, ...children) {
  node.replaceChildren();
  add(node, children);
  return node;
}

// Die Liste wird bei jeder Änderung komplett neu gebaut — bei dreißig
// Zeilen ist das schneller als jede Feinabstimmung. Damit dabei nicht der
// Textcursor aus dem Namensfeld fällt, merkt sich `keepFocus` vorher, wo er
// stand, und setzt ihn hinterher an dieselbe Stelle zurück. Der Anker ist
// `data-fk` ("Fokusschlüssel"), nicht der Knoten selbst — den gibt es nach
// dem Neubau nicht mehr.
//
// `istNeubau()` gibt es, weil das Entfernen eines fokussierten Feldes ein
// `blur` auslöst. Ohne die Abfrage würde jeder einzelne Tastendruck im
// Namensfeld als abgeschlossene Umbenennung gelten und eine eigene
// Journalzeile bekommen — aus "Kunde" → "Kunde/in" würden acht
// Umbenennungen, und der Rückgängig-Stapel wäre voller Halbwörter.
let neubau = false;
export const istNeubau = () => neubau;

export function keepFocus(root, rebuild) {
  const a = document.activeElement;
  const fk = a && root.contains(a) ? a.dataset.fk : null;
  const start = fk ? a.selectionStart : null;
  const end = fk ? a.selectionEnd : null;

  neubau = true;
  try { rebuild(); } finally { neubau = false; }

  if (!fk) return;
  const back = root.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
  if (!back) return;
  back.focus({ preventScroll: true });
  try { if (start !== null) back.setSelectionRange(start, end); } catch { /* kein Textfeld */ }
}

// "gerade eben" · "vor 3 min" — der ruhige Text aus Konzept 6.5, kein
// Ampelbanner.
export function seit(iso) {
  if (!iso) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return "gerade eben";
  if (s < 60) return `vor ${s} s`;
  if (s < 3600) return `vor ${Math.round(s / 60)} min`;
  return `vor ${Math.round(s / 3600)} h`;
}
