// Alle Serverzugriffe an einer Stelle. Der Name steht im Kopf `x-erfasser`
// und im localStorage — kein Passwort, keine Sitzung, kein Sperren
// (Konzept 9.3: bei zwei Personen genügt Sichtbarkeit).

const SCHLUESSEL = "erfassung.erfasser";

export const erfasser = {
  get: () => localStorage.getItem(SCHLUESSEL) || "",
  set: (name) => localStorage.setItem(SCHLUESSEL, name || ""),
};

async function ruf(method, pfad, body, typ = "application/json") {
  const res = await fetch(pfad, {
    method,
    headers: {
      "x-erfasser": erfasser.get(),
      ...(body === undefined ? {} : { "content-type": typ }),
    },
    body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)),
  });
  const text = await res.text();
  let daten = text;
  try { daten = text ? JSON.parse(text) : null; } catch { /* Klartext */ }
  if (!res.ok) {
    const err = new Error(daten?.error || `${res.status} ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return daten;
}

export const api = {
  session: () => ruf("GET", "/api/session"),
  queue: (state) => ruf("GET", `/api/queue${state ? `?state=${encodeURIComponent(state)}` : ""}`),
  item: (task, id) => ruf("GET", `/api/item/${task}/${id}`),
  draft: (task, id, nutzlast) => ruf("POST", `/api/item/${task}/${id}/draft`, nutzlast),
  defer: (task, id, nutzlast) => ruf("POST", `/api/item/${task}/${id}/defer`, nutzlast),
  finish: (task, id, nutzlast) => ruf("POST", `/api/item/${task}/${id}/finish`, nutzlast),
  haeufig: (task, ausser) =>
    ruf("GET", `/api/haeufig/${task}${ausser ? `?ausser=${encodeURIComponent(ausser)}` : ""}`),
  presence: () => ruf("GET", "/api/presence"),
  points: () => ruf("GET", "/api/points"),
  punkteGesehen: (bis) => ruf("POST", "/api/points/gesehen", { bis }),
};

// Der Entwurf geht auch dann noch raus, wenn der Tab schon zugeht.
// `sendBeacon` überlebt das Entladen, `fetch` nicht immer.
export function draftBeacon(task, id, nutzlast) {
  if (!navigator.sendBeacon) return false;
  // sendBeacon kennt keine eigenen Kopfzeilen; der Name reist deshalb im
  // Rumpf mit und wird serverseitig genauso geprüft.
  const blob = new Blob([JSON.stringify({ ...nutzlast })], { type: "application/json" });
  return navigator.sendBeacon(`/api/item/${task}/${id}/draft?erfasser=${encodeURIComponent(erfasser.get())}`, blob);
}
