// Feuert eine Log-Zeile an POST /api/log. Die Vite-Middleware schreibt sie
// nach sindbad/dataprep/dashboard-log/<YYYY-MM-DD>.jsonl (eine Datei pro Tag,
// append-only). Wir loggen nur funktional ausgelöste Aktionen, kein Hover/Pan
// — Granularität siehe Doku im jsx/README.md.
//
// Setup: <LogProvider view="…" uid="…"> rendert die View, der useLogger()-Hook
// liefert dann ein logClick(action, payload?) das den Kontext mitschickt.

import { createContext, useContext, useCallback, useRef } from "react";

const LogCtx = createContext({ view: null, uid: null });

export function LogProvider({ view, uid, children }) {
  return <LogCtx.Provider value={{ view, uid }}>{children}</LogCtx.Provider>;
}

// Niedriglevel: schickt das Event und schluckt Fehler — Logging darf das UI nie
// blockieren oder einen unerwarteten React-Re-Render auslösen.
async function sendLogEvent(entry) {
  try {
    await fetch("/api/log", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(entry),
      keepalive: true,
    });
  } catch {
    /* offline / dev-server tot — egal, ein verlorenes Event ist kein State */
  }
}

export function useLogger() {
  const ctx = useContext(LogCtx);
  // ref damit identische Callbacks Closures nicht stalen — wichtig, weil
  // logClick in useEffect-Deps häufig auftauchen könnte.
  const ref = useRef(ctx);
  ref.current = ctx;

  return useCallback((action, payload) => {
    const { view, uid } = ref.current;
    sendLogEvent({ view, uid, action, payload: payload ?? null });
  }, []);
}

// Außerhalb von Komponenten (z.B. in event listeners): direkter Aufruf ohne
// Provider-Context. View/uid muss der Aufrufer selbst mitgeben.
export function logEvent({ view, uid, action, payload }) {
  sendLogEvent({ view, uid, action, payload: payload ?? null });
}
