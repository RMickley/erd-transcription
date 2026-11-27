import path from "node:path";
import { fileURLToPath } from "node:url";

// Paths and constants of the dev backend, all derived from the repo layout:
//
//   <repo>/data/fernuni/        the sets the dashboard reads and edits
//   <repo>/notation/            notation files (shared with the comparator)
//   <repo>/dev-tools/state/     review status (manifests), not versioned;
//                               notation.json and fehlerklassen.json are
//   <repo>/dev-tools/.local/    logs and caches, not versioned
//   <repo>/dev-tools/python/    the Python helpers the backend spawns

export const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");  // devserver/ -> dashboard/

export const DEVTOOLS_DIR = path.resolve(HERE, "..");               // dev-tools/

export const REPO_ROOT = path.resolve(DEVTOOLS_DIR, "..");          // repo root

// cwd for every Python spawn: `python -m graph_comparator_tools...` finds the
// package (and the vendored comparator) there without any pip install.
export const PYTHON_DIR = path.join(DEVTOOLS_DIR, "python");

const LOCAL_DIR = path.join(DEVTOOLS_DIR, ".local");

// The working state. Hardcoded on purpose (no settings.json at a third place).
export const DATA_DIR = path.join(REPO_ROOT, "data", "fernuni");

// Output of "promote" (curation gate: all stages greenlit AND the rebuilt
// graph isomorphic to the reference). Written only by promote_final.py.
export const FINAL_DIR = path.join(REPO_ROOT, "data", "_final");

export const PROMOTE_SUMMARY_PATH = path.join(FINAL_DIR, "_promote_summary.json");

export const EXPORT_DIR = path.join(REPO_ROOT, "data", "_export");

export const README_PATH = path.join(REPO_ROOT, "data", "README.md");

export const STATE_DIR = path.join(DEVTOOLS_DIR, "state");

export const DRAFT_DIR = path.join(STATE_DIR, "submission_drafts");

export const LOG_DIR = path.join(LOCAL_DIR, "dashboard-log");

// Per run: <EXPORT_LOG_ROOT>/<YYYY-MM-DD>/<zip-stem>/summary.json
export const EXPORT_LOG_ROOT = path.join(LOCAL_DIR, "export");

// Per run: <PROMOTE_LOG_ROOT>/<YYYY-MM-DD>/<HHMMSS>/summary.json -- the full
// gate decision per sample, i.e. why a set did not make it into _final.
export const PROMOTE_LOG_ROOT = path.join(LOCAL_DIR, "promote");

export const SUBMISSION_MANIFEST = path.join(STATE_DIR, "submission_check_manifest.json");

export const CORRECTION_MANIFEST = path.join(STATE_DIR, "correction_check_manifest.json");

export const ADDITIVE_MANIFEST = path.join(STATE_DIR, "additive_check_manifest.json");

export const META_CHECK_MANIFEST = path.join(STATE_DIR, "meta_check_manifest.json");

export const SCHEMA_PATH = path.join(REPO_ROOT, "notation", "erd_schlageter.json");

export const INSTANCE_SCHEMA_PATH = path.join(REPO_ROOT, "notation", "erd_schlageter.instance.schema.json");

export const DIFF_SCHEMA_PATH = path.join(REPO_ROOT, "notation", "erd_diff.json");

export const CACHE_PATH = path.join(LOCAL_DIR, "dashboard-cache", "overview_nx_cache.json");

// Bibliotheken werden vom jsx-Server schon unter denselben Pfaden gepflegt --
// nx liest und schreibt dieselben Dateien, damit beide Dashboards dieselbe
// Notations- und Fehlerklassen-Lib teilen.
export const NOTATION_PATH = path.join(STATE_DIR, "notation.json");

export const FEHLERKLASSEN_PATH = path.join(STATE_DIR, "fehlerklassen.json");

// Seed-Liste fuer den ersten Aufruf -- sobald die Datei existiert, ist sie
// die Wahrheit. Damit sieht der Reviewer auch ohne vorinstallierte Lib
// brauchbare Defaults.
export const NOTATION_SEED = ["Crow's-Foot", "Chen"];

export const COMPARATOR_URL = process.env.COMPARATOR_URL || "http://localhost:8000";

export const PYTHON_BIN = process.env.PYTHON_BIN || "python";

export const ITEM_PNGS = new Set(["submission.png", "correction.png"]);

export const TASK_RE = /^[a-z]+$/;

export const ID_RE = /^\d{3}$/;

// Export-Constants. Spiegeln das CLI (export_set.py). Backend ist die zweite
// Validation-Ebene gegen Path-Traversal -- Frontend prueft fuer UX, Backend
// fuer Sicherheit. Short-ID ist hier optional (Suffix), nicht Pflicht.
export const SHORT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const REFERENCE_FILES = ["reference.json", "reference.png"];
