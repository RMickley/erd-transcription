import { createReadStream, existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
// AJV-2020 explizit: das Instance-Schema deklariert $schema draft-2020-12; der
// Default-Ajv-Build kennt nur draft-07 und failt beim Compile mit "no schema
// with key or ref https://json-schema.org/draft/2020-12/schema".

import Ajv from "ajv/dist/2020.js";

import { HERE, REPO_ROOT, DATA_DIR, FINAL_DIR, PROMOTE_SUMMARY_PATH, EXPORT_DIR, README_PATH, STATE_DIR, DRAFT_DIR, LOG_DIR, SUBMISSION_MANIFEST, CORRECTION_MANIFEST, ADDITIVE_MANIFEST, META_CHECK_MANIFEST, SCHEMA_PATH, INSTANCE_SCHEMA_PATH, DIFF_SCHEMA_PATH, CACHE_PATH, NOTATION_PATH, FEHLERKLASSEN_PATH, NOTATION_SEED, COMPARATOR_URL, PYTHON_BIN, ITEM_PNGS, TASK_RE, ID_RE, SHORT_ID_RE, REFERENCE_FILES } from "./paths.js";

import { draftPath, writeJsonAtomic, resetStageStatus, invalidateOverviewCacheFor, sendJson, readRequestBody, readJsonOrNull, loadNotations, saveNotations, loadFehlerklassen, saveFehlerklassen } from "./io.js";

import { runCli, runOverviewScan, runReferenceMatch, runPromoteFinal, runExportSet } from "./python.js";



// AJV-Validator fuer das Instance-Schema. Wird beim Vite-Start einmal kompiliert
// und bei jedem /draft- und /save-POST gegen den Body angewendet. Wenn das
// Schema nicht ladbar ist, lassen wir den Vite-Server starten -- die Funktion
// liefert dann null, und der entsprechende Endpoint failt mit klarer Meldung.
const ajv = new Ajv({ allErrors: true, strict: false });
let instanceValidate = null;
try {
  const instanceSchema = JSON.parse(readFileSync(INSTANCE_SCHEMA_PATH, "utf-8"));
  instanceValidate = ajv.compile(instanceSchema);
} catch (ex) {
  console.warn(`[nx-dashboard] Instance-Schema nicht ladbar (${INSTANCE_SCHEMA_PATH}): ${ex.message}`);
}

let diffValidate = null;
try {
  const diffSchema = JSON.parse(readFileSync(DIFF_SCHEMA_PATH, "utf-8"));
  diffValidate = ajv.compile(diffSchema);
} catch (ex) {
  console.warn(`[nx-dashboard] Diff-Schema nicht ladbar (${DIFF_SCHEMA_PATH}): ${ex.message}`);
}

function validateAgainstInstance(body) {
  if (!instanceValidate) {
    return { ok: false, error: `Instance-Schema nicht geladen (${INSTANCE_SCHEMA_PATH})` };
  }
  const ok = instanceValidate(body);
  if (ok) return { ok: true };
  const problems = (instanceValidate.errors || []).map((e) => ({
    path: e.instancePath || "/",
    keyword: e.keyword,
    message: e.message,
    params: e.params,
  }));
  return { ok: false, error: "instance-schema violation", problems };
}

function validateAgainstDiff(body) {
  if (!diffValidate) {
    return { ok: false, error: `Diff-Schema nicht geladen (${DIFF_SCHEMA_PATH})` };
  }
  const ok = diffValidate(body);
  if (ok) return { ok: true };
  const problems = (diffValidate.errors || []).map((e) => ({
    path: e.instancePath || "/",
    keyword: e.keyword,
    message: e.message,
    params: e.params,
  }));
  return { ok: false, error: "diff-schema violation", problems };
}

















// Spiegelt repo/final_gate.py::is_greenlit. Der Altdaten-Fallback ist
// load-bearing: ein paar Eintraege aus der jsx-Aera haben kein status-Feld,
// nur ein greenlit_at. Das Python-Gate zaehlt sie als greenlit, der Overview
// zeigt sie als greenlit -- ohne denselben Fallback meldete die Vorschau hier
// weniger Datensaetze, als der Promote danach tatsaechlich mitnimmt.
function isGreenlit(entry) {
  if (!entry) return false;
  if (entry.status) return entry.status === "greenlit";
  return Boolean(entry.greenlit_at);
}


// Liest 06-jsoned + die 3 Workflow-Manifeste (submission, correction,
// additive) und liefert pro Set die statische Eligibility-Vorschau: wie viele
// Datensaetze sind aktuell greenlit fuer alle relevanten Stages? Der finale
// Live-Match passiert erst beim Promote. Datei-Liste ist klein (< 250
// Eintraege), daher reicht ein einfacher Scan ohne Caching.
async function readExportInventory() {
  const subManifest  = (await readJsonOrNull(SUBMISSION_MANIFEST)) || {};
  const corrManifest = (await readJsonOrNull(CORRECTION_MANIFEST)) || {};
  const addManifest  = (await readJsonOrNull(ADDITIVE_MANIFEST))  || {};

  const sets = [];
  let taskEntries;
  try {
    taskEntries = await fs.readdir(DATA_DIR, { withFileTypes: true });
  } catch (ex) {
    return { ok: false, error: `Konnte ${DATA_DIR} nicht lesen: ${ex.message}` };
  }
  for (const te of taskEntries) {
    if (!te.isDirectory()) continue;
    const task = te.name;
    if (!TASK_RE.test(task)) continue;
    const taskDir = path.join(DATA_DIR, task);
    let sampleEntries;
    try {
      sampleEntries = await fs.readdir(taskDir, { withFileTypes: true });
    } catch {
      continue;
    }
    const samples = [];
    for (const se of sampleEntries) {
      if (!se.isDirectory()) continue;
      if (!ID_RE.test(se.name)) continue;
      const sampleDir = path.join(taskDir, se.name);
      const uid = `${task}/${se.name}`;
      const hasAdditive = existsSync(path.join(sampleDir, "correction_additive.json"));
      const reasons = [];
      if (!existsSync(path.join(sampleDir, "submission.json"))) {
        reasons.push("submission_missing");
      } else if (!isGreenlit(subManifest[uid])) {
        reasons.push("submission_not_greenlit");
      }
      if (!existsSync(path.join(sampleDir, "correction.json"))) {
        reasons.push("correction_missing");
      } else if (!isGreenlit(corrManifest[uid])) {
        reasons.push("correction_not_greenlit");
      }
      if (hasAdditive && !isGreenlit(addManifest[uid])) {
        reasons.push("additive_not_greenlit");
      }
      samples.push({
        id: se.name,
        has_additive: hasAdditive,
        static_eligible: reasons.length === 0,
        static_reasons: reasons,
      });
    }
    samples.sort((a, b) => a.id.localeCompare(b.id));
    const hasReference = existsSync(path.join(taskDir, "reference.json"));
    const eligibleCount = samples.filter((s) => s.static_eligible).length;
    sets.push({
      name: task,
      has_reference: hasReference,
      total: samples.length,
      static_eligible: eligibleCount,
      samples,
    });
  }
  sets.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, sets };
}


// Was liegt gerade in data/07-final? Quelle ist das _promote_summary.json,
// das promote_final.py hinterlaesst. Der Ordner-Check daneben faengt den Fall
// ab, dass jemand 07-final von Hand geloescht hat -- dann ist die Summary
// veraltet und wir melden das Set nicht als vorhanden. Die dicken
// records[]-Listen bleiben hier draussen; die Seite braucht nur die Zahlen.
async function readPromoteStatus() {
  const summary = (await readJsonOrNull(PROMOTE_SUMMARY_PATH)) || {};
  const blocks = (summary.sets && typeof summary.sets === "object")
    ? summary.sets : {};
  const sets = [];
  for (const [name, block] of Object.entries(blocks)) {
    if (!block || typeof block !== "object") continue;
    if (!existsSync(path.join(FINAL_DIR, name))) continue;
    sets.push({
      name,
      promoted_at: block.promoted_at || null,
      total: block.total ?? null,
      eligible: block.eligible ?? null,
      skipped: block.skipped ?? null,
      skip_reasons: block.skip_reasons || {},
    });
  }
  sets.sort((a, b) => a.name.localeCompare(b.name));
  return {
    ok: true,
    target: FINAL_DIR,
    updated_at: summary.updated_at || null,
    sets,
  };
}



// Dev-Backend als Vite-Plugin. Stellt im `vite dev` alle /api/*-Routen via
// connect-Middlewares bereit (FS-Lesen/Schreiben, AJV, Python-CLIs,
// Comparator). Im Build inaktiv. Aus vite.config.js ausgelagert.
export const nxDashboardApi =
    {
      name: "nx-dashboard-api",
      configureServer(server) {
        // GET /api/overview-nx -- ein Scan-Run via CLI, JSON zurueck.
        server.middlewares.use("/api/overview-nx", async (req, res) => {
          if (req.method !== "GET") {
            sendJson(res, 405, { error: "method not allowed" });
            return;
          }
          const url = new URL(req.url, "http://localhost");
          const fresh = url.searchParams.get("fresh") === "1";
          const payload = await runOverviewScan({ fresh });
          const status = payload.ok ? 200 : 500;
          sendJson(res, status, payload);
        });

        // GET /api/reference-match -- Batch-Match aller Items mit submission.json
        // gegen <task>/reference.json. Stage-unabhaengig. Spawnt
        // reference_match.py; nichts wird persistiert. Antwort = das CLI-JSON 1:1.
        server.middlewares.use("/api/reference-match", async (req, res) => {
          if (req.method !== "GET") {
            sendJson(res, 405, { error: "method not allowed" });
            return;
          }
          const payload = await runReferenceMatch();
          const status = payload.ok ? 200 : 500;
          sendJson(res, status, payload);
        });

        // GET /api/reference/<task> -- Musterloesung eines Sets als nx-Graph,
        // 1:1 aus 06-jsoned/<task>/reference.json. Read-only; der einzige
        // Consumer ist der "Musterloesung laden"-Button der Submission-Seite,
        // der leere Einsendungen damit vorbelegt. Sets ohne reference.json
        // (aktuell krankenhaus -- nur reference.png) antworten mit 404, das
        // Frontend haelt den Button dafuer deaktiviert.
        // Kein Mount-Konflikt mit /api/reference-match: Connect matched den
        // Prefix nur an Segmentgrenzen.
        server.middlewares.use("/api/reference", async (req, res, next) => {
          if (req.method !== "GET") return next();
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length !== 1) return next();
          const [task] = parts;
          if (!TASK_RE.test(task)) {
            sendJson(res, 400, { error: "invalid task" });
            return;
          }
          const refPath = path.join(DATA_DIR, task, "reference.json");
          const reference = await readJsonOrNull(refPath);
          if (!reference) {
            sendJson(res, 404, { error: `keine reference.json fuer ${task}` });
            return;
          }
          sendJson(res, 200, reference);
        });

        // /api/submission/<task>/<id>[/(draft|save|meta|finish)]
        //   GET            -- liefert {uid, submission, draft, meta,
        //                     manifest_entry, png_url, has_reference}
        //   POST   /draft  -- schreibt sindbad/.../submission_drafts/<task>__<id>.json
        //   DELETE /draft  -- loescht Draft
        //   POST   /save   -- ueberschreibt 06-jsoned/<task>/<id>/submission.json,
        //                     loescht Draft, invalidiert Overview-Cache
        //   POST   /meta   -- ueberschreibt 06-jsoned/<task>/<id>/meta.json
        //   POST   /finish -- upsert submission_check_manifest.json mit nur
        //                     Workflow-Feldern (status, greenlit_at,
        //                     verification{...})
        server.middlewares.use("/api/submission", async (req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length < 2 || parts.length > 3) return next();
          const [task, id, sub] = parts;
          if (!TASK_RE.test(task) || !ID_RE.test(id)) {
            sendJson(res, 400, { error: "invalid task/id" });
            return;
          }
          const dsDir = path.join(DATA_DIR, task, id);
          if (!existsSync(dsDir)) {
            sendJson(res, 404, { error: `nicht gefunden: ${task}/${id}` });
            return;
          }
          const uid = `${task}/${id}`;
          const subPath = path.join(dsDir, "submission.json");
          const metaPath = path.join(dsDir, "meta.json");
          const pngPath = path.join(dsDir, "submission.png");
          const dPath = draftPath(task, id);

          if (parts.length === 2) {
            if (req.method !== "GET") {
              sendJson(res, 405, { error: "method not allowed" });
              return;
            }
            const submission = await readJsonOrNull(subPath);
            const meta = await readJsonOrNull(metaPath);
            const draft = await readJsonOrNull(dPath);
            const manifest = (await readJsonOrNull(SUBMISSION_MANIFEST)) || {};
            sendJson(res, 200, {
              uid,
              submission,
              draft,
              meta,
              manifest_entry: manifest[uid] || null,
              png_url: existsSync(pngPath) ? `/img/${task}/${id}/submission.png` : null,
              // Steuert allein den Seed-Button (aktiv nur, wenn es eine
              // Musterloesung gibt). Der Graph selbst kommt erst beim Klick
              // ueber /api/reference/<task> -- kein Payload-Ballast fuer die
              // 95% der Aufrufe, die nichts seeden.
              has_reference: existsSync(path.join(DATA_DIR, task, "reference.json")),
            });
            return;
          }

          // /draft, /save, /meta, /finish -- alle haben einen Body (auch DELETE
          // nimmt einfach keinen), keine Path-Args.
          if (sub === "draft" && req.method === "DELETE") {
            try {
              if (existsSync(dPath)) await fs.unlink(dPath);
              sendJson(res, 200, { ok: true });
            } catch (ex) {
              sendJson(res, 500, { error: ex.message });
            }
            return;
          }

          if (req.method !== "POST") {
            sendJson(res, 405, { error: "method not allowed" });
            return;
          }
          let body;
          try {
            const raw = await readRequestBody(req);
            body = raw ? JSON.parse(raw) : {};
          } catch (ex) {
            sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
            return;
          }

          try {
            if (sub === "draft" || sub === "save") {
              // Dashboard ist erstes Validations-Gate: Body muss strukturell
              // dem Instance-Schema entsprechen, BEVOR er auf Platte landet.
              // Domaenen-Semantik wird spaeter im comparator-service geprueft.
              const v = validateAgainstInstance(body);
              if (!v.ok) {
                sendJson(res, 422, v);
                return;
              }
            }
            if (sub === "draft") {
              await writeJsonAtomic(dPath, body);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "save") {
              await writeJsonAtomic(subPath, body);
              if (existsSync(dPath)) {
                try { await fs.unlink(dPath); } catch { /* draft optional */ }
              }
              await resetStageStatus(uid, SUBMISSION_MANIFEST);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "meta") {
              await writeJsonAtomic(metaPath, body);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "finish") {
              const manifest = (await readJsonOrNull(SUBMISSION_MANIFEST)) || {};
              const prev = manifest[uid] || {};
              const status = body.status || "offen";
              // Workflow-Whitelist: status, verification, greenlit_at; dazu
              // check_result, sofern eine Auto-Pipeline ihn gesetzt hat.
              // Inhaltliche Reviewer-Felder (notation, ausschlusskriterien,
              // fehlerklassen, kommentar, ...) leben in meta.json, nicht hier;
              // unbekannte Legacy-Felder fallen damit weg.
              const entry = {
                status,
                verification: body.verification && typeof body.verification === "object"
                  ? body.verification
                  : (prev.verification || {}),
              };
              if (prev.check_result !== undefined) entry.check_result = prev.check_result;
              if (status === "greenlit") {
                entry.greenlit_at = body.greenlit_at
                  || prev.greenlit_at
                  || new Date().toISOString();
              }
              manifest[uid] = entry;
              await writeJsonAtomic(SUBMISSION_MANIFEST, manifest);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true, entry });
              return;
            }
            sendJson(res, 404, { error: `unknown subpath: ${sub}` });
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // /api/correction/<task>/<id>[/(save|meta|finish)]
        //   GET            -- liefert {uid, correction, meta, manifest_entry,
        //                     correction_png_url}. correction ist ein nacktes
        //                     Array nach erd_diff.json -- oder null, falls die
        //                     Datei noch nicht existiert (step6 hat fuer die
        //                     UID noch keine correction.json erzeugt).
        //   POST   /save   -- ueberschreibt 06-jsoned/<task>/<id>/correction.json,
        //                     validiert vorher gegen erd_diff.json.
        //   POST   /meta   -- ueberschreibt 06-jsoned/<task>/<id>/meta.json
        //                     (dieselbe Datei wie bei der Submission -- meta
        //                     gehoert zur UID, nicht zum jeweiligen Artefakt).
        //   POST   /finish -- upsert correction_check_manifest.json mit
        //                     Workflow-Feldern (status, greenlit_at,
        //                     verification{image_checked, strokes,
        //                     checked_ops}).
        server.middlewares.use("/api/correction", async (req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length < 2 || parts.length > 3) return next();
          const [task, id, sub] = parts;
          if (!TASK_RE.test(task) || !ID_RE.test(id)) {
            sendJson(res, 400, { error: "invalid task/id" });
            return;
          }
          const dsDir = path.join(DATA_DIR, task, id);
          if (!existsSync(dsDir)) {
            sendJson(res, 404, { error: `nicht gefunden: ${task}/${id}` });
            return;
          }
          const uid = `${task}/${id}`;
          const corrPath = path.join(dsDir, "correction.json");
          const metaPath = path.join(dsDir, "meta.json");
          const pngPath = path.join(dsDir, "correction.png");

          if (parts.length === 2) {
            if (req.method !== "GET") {
              sendJson(res, 405, { error: "method not allowed" });
              return;
            }
            const correction = await readJsonOrNull(corrPath);
            const meta = await readJsonOrNull(metaPath);
            const manifest = (await readJsonOrNull(CORRECTION_MANIFEST)) || {};
            sendJson(res, 200, {
              uid,
              correction,
              meta,
              manifest_entry: manifest[uid] || null,
              correction_png_url: existsSync(pngPath) ? `/img/${task}/${id}/correction.png` : null,
            });
            return;
          }

          if (req.method !== "POST") {
            sendJson(res, 405, { error: "method not allowed" });
            return;
          }
          let body;
          try {
            const raw = await readRequestBody(req);
            body = raw ? JSON.parse(raw) : null;
          } catch (ex) {
            sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
            return;
          }

          try {
            if (sub === "save") {
              const v = validateAgainstDiff(body);
              if (!v.ok) {
                sendJson(res, 422, v);
                return;
              }
              await writeJsonAtomic(corrPath, body);
              await resetStageStatus(uid, CORRECTION_MANIFEST);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "meta") {
              await writeJsonAtomic(metaPath, body);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "finish") {
              const manifest = (await readJsonOrNull(CORRECTION_MANIFEST)) || {};
              const prev = manifest[uid] || {};
              const status = body.status || "offen";
              // Workflow-Whitelist: status, verification, greenlit_at; dazu
              // check_result, sofern eine Auto-Pipeline ihn gesetzt hat.
              // Inhaltliche Reviewer-Felder leben in meta.json, nicht hier.
              const entry = {
                status,
                verification: body.verification && typeof body.verification === "object"
                  ? body.verification
                  : (prev.verification || {}),
              };
              if (prev.check_result !== undefined) entry.check_result = prev.check_result;
              if (status === "greenlit") {
                entry.greenlit_at = body.greenlit_at
                  || prev.greenlit_at
                  || new Date().toISOString();
              }
              manifest[uid] = entry;
              await writeJsonAtomic(CORRECTION_MANIFEST, manifest);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true, entry });
              return;
            }
            sendJson(res, 404, { error: `unknown subpath: ${sub}` });
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // /api/correction_additive/<task>/<id>[/(save|meta|finish)]
        //   GET            -- liefert {uid, correction_additive, meta,
        //                     manifest_entry, correction_png_url,
        //                     reference_png_url}. correction_additive ist ein
        //                     nacktes Array nach erd_diff.json -- oder null,
        //                     falls die Datei noch nicht existiert.
        //   POST   /save   -- ueberschreibt 06-jsoned/<task>/<id>/correction_additive.json,
        //                     validiert vorher gegen erd_diff.json.
        //   POST   /meta   -- ueberschreibt 06-jsoned/<task>/<id>/meta.json
        //                     (dieselbe Datei wie bei Submission/Correction --
        //                     meta gehoert zur UID, nicht zum Artefakt).
        //   POST   /finish -- upsert additive_check_manifest.json mit
        //                     Workflow-Feldern (status, greenlit_at,
        //                     verification{image_checked, strokes,
        //                     checked_ops}). Vorhandene Felder (insb.
        //                     check_result aus Auto-Pipelines) werden via
        //                     ...prev durchgereicht.
        server.middlewares.use("/api/correction_additive", async (req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length < 2 || parts.length > 3) return next();
          const [task, id, sub] = parts;
          if (!TASK_RE.test(task) || !ID_RE.test(id)) {
            sendJson(res, 400, { error: "invalid task/id" });
            return;
          }
          const dsDir = path.join(DATA_DIR, task, id);
          if (!existsSync(dsDir)) {
            sendJson(res, 404, { error: `nicht gefunden: ${task}/${id}` });
            return;
          }
          const uid = `${task}/${id}`;
          const addPath = path.join(dsDir, "correction_additive.json");
          const metaPath = path.join(dsDir, "meta.json");
          const corrPngPath = path.join(dsDir, "correction.png");
          const refPngPath = path.join(DATA_DIR, task, "reference.png");

          if (parts.length === 2) {
            if (req.method !== "GET") {
              sendJson(res, 405, { error: "method not allowed" });
              return;
            }
            const correctionAdditive = await readJsonOrNull(addPath);
            const meta = await readJsonOrNull(metaPath);
            const manifest = (await readJsonOrNull(ADDITIVE_MANIFEST)) || {};
            sendJson(res, 200, {
              uid,
              correction_additive: correctionAdditive,
              meta,
              manifest_entry: manifest[uid] || null,
              correction_png_url: existsSync(corrPngPath)
                ? `/img/${task}/${id}/correction.png` : null,
              reference_png_url: existsSync(refPngPath)
                ? `/img/${task}/reference.png` : null,
            });
            return;
          }

          if (req.method !== "POST") {
            sendJson(res, 405, { error: "method not allowed" });
            return;
          }
          let body;
          try {
            const raw = await readRequestBody(req);
            body = raw ? JSON.parse(raw) : null;
          } catch (ex) {
            sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
            return;
          }

          try {
            if (sub === "save") {
              // Leere additive (Array []) wird nicht geschrieben -- additive
              // ohne ops macht keinen Sinn (es gibt ja nichts nachzuholen).
              // Stattdessen: existierende correction_additive.json + Manifest-
              // Eintrag entfernen, damit der UID in den natuerlichen
              // "kein Additive noetig"-Zustand zurueckfaellt.
              if (Array.isArray(body) && body.length === 0) {
                if (existsSync(addPath)) {
                  try { await fs.unlink(addPath); } catch { /* idempotent */ }
                }
                const manifest = (await readJsonOrNull(ADDITIVE_MANIFEST)) || {};
                if (Object.prototype.hasOwnProperty.call(manifest, uid)) {
                  delete manifest[uid];
                  await writeJsonAtomic(ADDITIVE_MANIFEST, manifest);
                }
                await invalidateOverviewCacheFor(uid);
                sendJson(res, 200, { ok: true, deleted: true });
                return;
              }
              const v = validateAgainstDiff(body);
              if (!v.ok) {
                sendJson(res, 422, v);
                return;
              }
              await writeJsonAtomic(addPath, body);
              await resetStageStatus(uid, ADDITIVE_MANIFEST);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "meta") {
              await writeJsonAtomic(metaPath, body);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "finish") {
              const manifest = (await readJsonOrNull(ADDITIVE_MANIFEST)) || {};
              const prev = manifest[uid] || {};
              const status = body.status || "offen";
              // Greenlit auf additive nur erlaubt, wenn correction_additive.json
              // existiert und mind. eine Op enthaelt. "Leere greenlit-additive"
              // ist konzeptionell unsinnig: greenlit heisst "ich habe die
              // Nachtraege geprueft" -- ohne Nachtraege gibt es nichts zu pruefen,
              // und die Stage bleibt einfach unangetastet.
              if (status === "greenlit") {
                const addObj = await readJsonOrNull(addPath);
                if (!Array.isArray(addObj) || addObj.length === 0) {
                  sendJson(res, 422, {
                    ok: false,
                    error: "greenlit auf leerer correction_additive nicht erlaubt — Datei fehlt oder ist leer.",
                  });
                  return;
                }
              }
              // Workflow-Whitelist: status, verification, greenlit_at; dazu
              // check_result, sofern eine Auto-Pipeline (additive_check.py)
              // ihn gesetzt hat. Inhaltliche Reviewer-Felder leben in
              // meta.json, nicht hier.
              const entry = {
                status,
                verification: body.verification && typeof body.verification === "object"
                  ? body.verification
                  : (prev.verification || {}),
              };
              if (prev.check_result !== undefined) entry.check_result = prev.check_result;
              if (status === "greenlit") {
                entry.greenlit_at = body.greenlit_at
                  || prev.greenlit_at
                  || new Date().toISOString();
              }
              manifest[uid] = entry;
              await writeJsonAtomic(ADDITIVE_MANIFEST, manifest);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true, entry });
              return;
            }
            sendJson(res, 404, { error: `unknown subpath: ${sub}` });
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // /api/meta_check/<task>/<id>[/(meta|finish)]
        //   GET            -- liefert {uid, meta, manifest_entry,
        //                     correction_png_url}. Die View zeigt links die
        //                     correction.png (Reviewer arbeitet meta gegen den
        //                     korrigierten Stand ab) und rechts den vollen
        //                     MetaEditBlock.
        //   POST   /meta   -- ueberschreibt 06-jsoned/<task>/<id>/meta.json
        //                     (geteilt mit Submission/Correction/Additive --
        //                     meta gehoert zur UID, nicht zum Artefakt).
        //   POST   /finish -- upsert meta_check_manifest.json mit Workflow-
        //                     Feldern (status, greenlit_at).
        server.middlewares.use("/api/meta_check", async (req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length < 2 || parts.length > 3) return next();
          const [task, id, sub] = parts;
          if (!TASK_RE.test(task) || !ID_RE.test(id)) {
            sendJson(res, 400, { error: "invalid task/id" });
            return;
          }
          const dsDir = path.join(DATA_DIR, task, id);
          if (!existsSync(dsDir)) {
            sendJson(res, 404, { error: `nicht gefunden: ${task}/${id}` });
            return;
          }
          const uid = `${task}/${id}`;
          const metaPath = path.join(dsDir, "meta.json");
          const corrPngPath = path.join(dsDir, "correction.png");

          if (parts.length === 2) {
            if (req.method !== "GET") {
              sendJson(res, 405, { error: "method not allowed" });
              return;
            }
            const meta = await readJsonOrNull(metaPath);
            const manifest = (await readJsonOrNull(META_CHECK_MANIFEST)) || {};
            sendJson(res, 200, {
              uid,
              meta,
              manifest_entry: manifest[uid] || null,
              correction_png_url: existsSync(corrPngPath)
                ? `/img/${task}/${id}/correction.png` : null,
            });
            return;
          }

          if (req.method !== "POST") {
            sendJson(res, 405, { error: "method not allowed" });
            return;
          }
          let body;
          try {
            const raw = await readRequestBody(req);
            body = raw ? JSON.parse(raw) : null;
          } catch (ex) {
            sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
            return;
          }

          try {
            if (sub === "meta") {
              await writeJsonAtomic(metaPath, body);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (sub === "finish") {
              const manifest = (await readJsonOrNull(META_CHECK_MANIFEST)) || {};
              const prev = manifest[uid] || {};
              const status = body.status || "offen";
              // Meta-Check hat keine eigenen Inhaltsfelder -- die Felder
              // selbst leben in meta.json. Manifest traegt nur Workflow.
              const entry = {
                status,
              };
              if (status === "greenlit") {
                entry.greenlit_at = body.greenlit_at
                  || prev.greenlit_at
                  || new Date().toISOString();
              }
              manifest[uid] = entry;
              await writeJsonAtomic(META_CHECK_MANIFEST, manifest);
              await invalidateOverviewCacheFor(uid);
              sendJson(res, 200, { ok: true, entry });
              return;
            }
            sendJson(res, 404, { error: `unknown subpath: ${sub}` });
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // /api/promote
        //   GET  /status -- was liegt aktuell in data/07-final (pro Set:
        //                   promoted_at + Zahlen aus _promote_summary.json)
        //   POST /run    -- Body = {sets?: string[]}. Spawnt promote_final.py:
        //                   greenlit-Gate + Live-Match gegen die Musterloesung,
        //                   Gewinner werden nach 07-final geschrieben. Leeres
        //                   oder fehlendes sets = alle Sets. Liefert das
        //                   CLI-JSON 1:1.
        //
        // Das ist der einzige Schreiber von 07-final. Braucht den
        // comparator-service; der nachgelagerte Export nicht mehr.
        server.middlewares.use("/api/promote", async (req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length !== 1) return next();
          const sub = parts[0];

          if (sub === "status" && req.method === "GET") {
            const payload = await readPromoteStatus();
            sendJson(res, payload.ok ? 200 : 500, payload);
            return;
          }

          if (sub === "run" && req.method === "POST") {
            let body;
            try {
              const raw = await readRequestBody(req);
              body = raw ? JSON.parse(raw) : null;
            } catch (ex) {
              sendJson(res, 400, { ok: false, error: `body kein JSON: ${ex.message}` });
              return;
            }
            // sets ist optional -- ohne Angabe promotet das CLI alle Sets.
            const rawSets = Array.isArray(body?.sets) ? body.sets : [];
            const sets = rawSets.map((s) => String(s || "").trim()).filter(Boolean);
            const invalid = sets.find((s) => !TASK_RE.test(s));
            if (invalid) {
              sendJson(res, 400, { ok: false,
                error: `Set-Name nicht erlaubt: ${invalid}` });
              return;
            }
            try {
              const payload = await runPromoteFinal({ sets });
              const status = payload.ok ? 200 : (
                payload.error_type === "InvalidSetName" ||
                payload.error_type === "SetNotFound" ||
                payload.error_type === "NoSets" ||
                payload.error_type === "NothingPromotable" ? 400 : 500
              );
              sendJson(res, status, payload);
            } catch (ex) {
              sendJson(res, 500, { ok: false, error: ex.message });
            }
            return;
          }

          sendJson(res, 404, { ok: false, error: `unknown subpath: ${sub}` });
        });

        // /api/export -- Set-Export (autovermietung etc.).
        //   GET  /inventory  -- liefert {ok, sets: [{name, total, static_eligible,
        //                       samples: [{id, has_additive, static_eligible,
        //                       static_reasons}]}]} fuer die Vorschau-Tabelle.
        //                       "static" = nur Manifest-Status, ohne Comparator-
        //                       Call. Zeigt, was ein Promote mitnehmen wuerde --
        //                       der Live-Match entscheidet erst dort.
        //   POST /run        -- Body = {sets, short_id?}. Spawnt export_set.py.
        //                       Packt Ordner+PNGs aus 06-jsoned und die JSONs
        //                       aus dem promoteten 07-final. Kein Comparator-
        //                       Call. Liefert das CLI-JSON 1:1.
        server.middlewares.use("/api/export", async (req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length !== 1) return next();
          const sub = parts[0];

          if (sub === "inventory" && req.method === "GET") {
            const payload = await readExportInventory();
            sendJson(res, payload.ok ? 200 : 500, payload);
            return;
          }

          if (sub === "run" && req.method === "POST") {
            let body;
            try {
              const raw = await readRequestBody(req);
              body = raw ? JSON.parse(raw) : null;
            } catch (ex) {
              sendJson(res, 400, { ok: false, error: `body kein JSON: ${ex.message}` });
              return;
            }
            if (!body || typeof body !== "object") {
              sendJson(res, 400, { ok: false, error: "body fehlt" });
              return;
            }
            // Body akzeptiert {sets: string[]}. Doppelte werden serverseitig
            // beim CLI-Aufruf nicht entfernt -- export_set.py dedupt selbst,
            // damit die Eligibility-Pipeline trotzdem nur einmal pro Set
            // laeuft.
            const rawSets = Array.isArray(body.sets) ? body.sets : [];
            const sets = rawSets.map((s) => String(s || "").trim()).filter(Boolean);
            if (sets.length === 0) {
              sendJson(res, 400, { ok: false,
                error: "sets fehlt (mindestens ein Set noetig)" });
              return;
            }
            const invalid = sets.find((s) => !TASK_RE.test(s));
            if (invalid) {
              sendJson(res, 400, { ok: false,
                error: `Set-Name nicht erlaubt: ${invalid}` });
              return;
            }
            const shortId = String(body.short_id || "").trim();
            if (shortId && !SHORT_ID_RE.test(shortId)) {
              sendJson(res, 400, { ok: false,
                error: `Short-ID nicht erlaubt: ${shortId}` });
              return;
            }
            try {
              await fs.mkdir(EXPORT_DIR, { recursive: true });
              const payload = await runExportSet({ sets, shortId });
              // Ein nicht promotetes Set ist Soft-Warning -- die CLI
              // antwortet dafuer mit ok:true. 400 bleibt fuer echte
              // Eingabefehler, die das CLI hart abbricht; NothingPromoted
              // heisst "07-final ist leer, erst promoten".
              const status = payload.ok ? 200 : (
                payload.error_type === "InvalidSetName" ||
                payload.error_type === "InvalidShortId" ||
                payload.error_type === "SetNotFound" ||
                payload.error_type === "NothingPromoted" ||
                payload.error_type === "NothingToExport" ? 400 : 500
              );
              sendJson(res, status, payload);
            } catch (ex) {
              sendJson(res, 500, { ok: false, error: ex.message });
            }
            return;
          }

          sendJson(res, 404, { ok: false, error: `unknown subpath: ${sub}` });
        });

        // GET /api/schema           -- Domain-Schema (erd_schlageter.json) fuer
        //                              Add-Node/Add-Edge-Modale (Property-Defs).
        // GET /api/schema/instance  -- Instance-Schema (Wire-Form-Vertrag), das
        //                              Frontend kann es z.B. fuer JsonEditor-
        //                              Lint nachziehen. Statisch, kein Cache-
        //                              Header noetig (Vite dev-server serviert
        //                              das eh nicht lange).
        server.middlewares.use("/api/schema", async (req, res, next) => {
          if (req.method !== "GET") return next();
          // Connect strippt den Mount-Pfad: bei GET /api/schema kommt req.url
          // als "/" rein, bei /api/schema/instance als "/instance". Wir lesen
          // also die Sub-Parts ohne den /api/schema-Praefix.
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          if (parts.length === 0) {
            const schema = await readJsonOrNull(SCHEMA_PATH);
            if (!schema) {
              sendJson(res, 500, { error: `Schema nicht lesbar: ${SCHEMA_PATH}` });
              return;
            }
            sendJson(res, 200, schema);
            return;
          }
          if (parts.length === 1 && parts[0] === "instance") {
            const schema = await readJsonOrNull(INSTANCE_SCHEMA_PATH);
            if (!schema) {
              sendJson(res, 500, { error: `Instance-Schema nicht lesbar: ${INSTANCE_SCHEMA_PATH}` });
              return;
            }
            sendJson(res, 200, schema);
            return;
          }
          return next();
        });

        // POST /api/log -- append-only JSONL pro Tag in
        // sindbad/dataprep/dashboard-log/<YYYY-MM-DD>.jsonl. Schluckt Fehler
        // im UI-Pfad: Logging darf das Frontend nie blockieren.
        server.middlewares.use("/api/log", async (req, res, next) => {
          if (req.method !== "POST") return next();
          try {
            const body = await readRequestBody(req);
            let payload;
            try { payload = body ? JSON.parse(body) : {}; }
            catch (ex) {
              sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
              return;
            }
            if (!payload || !payload.action) {
              sendJson(res, 400, { error: "action fehlt" });
              return;
            }
            await fs.mkdir(LOG_DIR, { recursive: true });
            const day = new Date().toISOString().slice(0, 10);
            const target = path.join(LOG_DIR, `${day}.jsonl`);
            const line = JSON.stringify({
              ts: new Date().toISOString(),
              uid: payload.uid || null,
              view: payload.view || null,
              action: String(payload.action),
              payload: payload.payload ?? null,
            }) + "\n";
            await fs.appendFile(target, line, "utf-8");
            sendJson(res, 200, { ok: true });
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // POST /api/validate -- Body = nx-Graph. Spawnt validate_one (target=
        // submission, label_mode=warn). Liefert {passed, problems}.
        server.middlewares.use("/api/validate", async (req, res, next) => {
          if (req.method !== "POST") return next();
          try {
            const raw = await readRequestBody(req);
            let body;
            try { body = raw ? JSON.parse(raw) : null; }
            catch (ex) {
              sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
              return;
            }
            if (!body || typeof body !== "object") {
              sendJson(res, 400, { error: "body fehlt (nx-Graph erwartet)" });
              return;
            }
            const payload = await runCli([
              "-m", "graph_comparator_tools.cli.validate_one",
              "--comparator", COMPARATOR_URL,
            ], { stdinJson: body });
            const status = payload.ok ? 200 : 500;
            sendJson(res, status, payload);
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // POST /api/render-dot -- Body = nx-Graph. Spawnt render_dot (ruft
        // graph_to_dot()). Liefert {dot}, frontend rendert via wasm-graphviz.
        server.middlewares.use("/api/render-dot", async (req, res, next) => {
          if (req.method !== "POST") return next();
          try {
            const raw = await readRequestBody(req);
            let body;
            try { body = raw ? JSON.parse(raw) : null; }
            catch (ex) {
              sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
              return;
            }
            if (!body || typeof body !== "object") {
              sendJson(res, 400, { error: "body fehlt (nx-Graph erwartet)" });
              return;
            }
            const payload = await runCli([
              "-m", "graph_comparator_tools.cli.render_dot",
            ], { stdinJson: body });
            const status = payload.ok ? 200 : 500;
            sendJson(res, status, payload);
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // GET/POST /api/notation -- Notations-Lib (geteilt mit dem jsx-Server,
        // selbe Datei in sindbad/dataprep/dashboard-state/notation.json).
        server.middlewares.use("/api/notation", async (req, res, next) => {
          try {
            if (req.method === "GET") {
              sendJson(res, 200, await loadNotations());
              return;
            }
            if (req.method === "POST") {
              const raw = await readRequestBody(req);
              let payload;
              try { payload = raw ? JSON.parse(raw) : []; }
              catch (ex) {
                sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
                return;
              }
              const saved = await saveNotations(payload);
              sendJson(res, 200, saved);
              return;
            }
            return next();
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // GET/POST /api/fehlerklassen -- Bausteine-Lib, gleicher Mechanismus.
        server.middlewares.use("/api/fehlerklassen", async (req, res, next) => {
          try {
            if (req.method === "GET") {
              sendJson(res, 200, await loadFehlerklassen());
              return;
            }
            if (req.method === "POST") {
              const raw = await readRequestBody(req);
              let payload;
              try { payload = raw ? JSON.parse(raw) : []; }
              catch (ex) {
                sendJson(res, 400, { error: `body kein JSON: ${ex.message}` });
                return;
              }
              const saved = await saveFehlerklassen(payload);
              sendJson(res, 200, saved);
              return;
            }
            return next();
          } catch (ex) {
            sendJson(res, 500, { error: ex.message });
          }
        });

        // GET /img/<task>/<id>/<name> -- PNG-Stream aus 06-jsoned/<task>/<id>/.
        //   Whitelist auf submission.png / correction.png.
        // GET /img/<task>/reference.png -- Task-Level-PNG aus 06-jsoned/<task>/.
        //   Wird vom AdditiveCheck als rechtes Canvas geladen; reference.png
        //   liegt eine Ebene oberhalb der Items (eine Loesung pro Task).
        server.middlewares.use("/img", (req, res) => {
          const url = new URL(req.url, "http://localhost");
          const parts = url.pathname.split("/").filter(Boolean);
          let full = null;
          if (parts.length === 2) {
            const [task, name] = parts;
            if (TASK_RE.test(task) && name === "reference.png") {
              full = path.join(DATA_DIR, task, name);
            }
          } else if (parts.length === 3) {
            const [task, id, name] = parts;
            if (TASK_RE.test(task) && ID_RE.test(id) && ITEM_PNGS.has(name)) {
              full = path.join(DATA_DIR, task, id, name);
            }
          }
          if (!full) {
            res.statusCode = 404; res.end("not found"); return;
          }
          createReadStream(full)
            .on("error", () => { res.statusCode = 404; res.end("not found"); })
            .pipe(res.writeHead(200, { "content-type": "image/png" }));
        });
      },
    };
