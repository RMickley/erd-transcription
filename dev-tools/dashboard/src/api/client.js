// Gemeinsame JSON-fetch-Helfer fuer alle api/-Module. Werfen bei !ok einen
// Error mit body.error (oder HTTP <status>) als Message. Der Error traegt
// zusaetzlich .status (HTTP-Code) und .body (geparster JSON-Body, falls
// vorhanden) -- so kann der Caller z.B. 422 (AJV-Verletzung) vom Rest
// unterscheiden, ohne die Message zu parsen.
function makeHttpError(status, body) {
  const msg = (body && body.error) || `HTTP ${status}`;
  const err = new Error(msg);
  err.status = status;
  err.body = body || null;
  return err;
}

export async function jpost(url, payload) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw makeHttpError(r.status, body);
  return body;
}

export async function jdelete(url) {
  const r = await fetch(url, { method: "DELETE" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw makeHttpError(r.status, body);
  return body;
}

export async function jget(url) {
  const r = await fetch(url);
  const body = await r.json().catch(() => null);
  if (!r.ok) throw makeHttpError(r.status, body);
  return body;
}
