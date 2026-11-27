import { jget } from "./client.js";

// Beide Endpoints liefern ein strukturiertes {ok: bool, ...}-Envelope --
// HTTP 200 mit ok:false ist moeglich (z.B. wenn der Backend-Cache leer ist).
// Deshalb der zusaetzliche Check ueber den reinen HTTP-Status hinaus.
async function jgetWithOkFlag(url) {
  const body = await jget(url);
  if (body && body.ok === false) {
    const msg = body.error || body.error_type || "ok=false";
    const err = new Error(msg);
    err.body = body;
    throw err;
  }
  return body;
}

export async function fetchOverview({ fresh = false } = {}) {
  const url = fresh ? "/api/overview-nx?fresh=1" : "/api/overview-nx";
  return jgetWithOkFlag(url);
}

// Batch-Match aller submission-greenlit Items gegen <task>/reference.json.
// Triggert reference_match.py im Backend; nichts wird persistiert.
// Liefert {ok, summary, items, elapsed_s}.
export const fetchReferenceMatch = () => jgetWithOkFlag("/api/reference-match");
