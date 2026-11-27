import { spawn } from "node:child_process";
import { CACHE_PATH, COMPARATOR_URL, DATA_DIR, EXPORT_DIR, EXPORT_LOG_ROOT, FINAL_DIR, PROMOTE_LOG_ROOT, PYTHON_BIN, PYTHON_DIR, STATE_DIR } from "./paths.js";

// Python-CLI-Runner: generischer spawn-Wrapper (runCli) plus Overview-Scan,
// Reference-Match, Promote und Export-Zip ueber die CLIs in dev-tools/python/.

// Allgemeiner Python-CLI-Wrapper: spawnt PYTHON_BIN mit args (cwd=dev-tools/python/),
// optional mit JSON-Body auf stdin, parsed die letzte stdout-Zeile als JSON.
// Wird vom overview_scan und von den Phase-C-Wrappern (validate_one,
// render_dot) genutzt -- dieselbe Fehler-Semantik fuer alle Spawns.
export function runCli(args, { stdinJson = null } = {}) {
  return new Promise((resolve) => {
    const child = spawn(PYTHON_BIN, args, {
      cwd: PYTHON_DIR,
      env: process.env,
      windowsHide: true,
    });
    let stdout = "", stderr = "";
    child.stdout.on("data", (b) => { stdout += b.toString("utf-8"); });
    child.stderr.on("data", (b) => { stderr += b.toString("utf-8"); });
    child.on("error", (ex) => {
      resolve({ ok: false, error_type: "SpawnError",
                error: `${PYTHON_BIN} nicht ausfuehrbar: ${ex.message}` });
    });
    child.on("close", (code) => {
      const last = stdout.trim().split(/\r?\n/).pop() || "";
      try {
        const parsed = JSON.parse(last);
        if (stderr.trim()) parsed.stderr = stderr.trim();
        if (code !== 0 && parsed.ok !== false) parsed.exit_code = code;
        resolve(parsed);
      } catch {
        resolve({
          ok: false,
          error_type: "InvalidPythonOutput",
          error: stderr.trim() || stdout.trim() || `exit ${code} ohne JSON-Output`,
          exit_code: code,
        });
      }
    });
    if (stdinJson != null) {
      child.stdin.write(JSON.stringify(stdinJson));
    }
    child.stdin.end();
  });
}

export function runOverviewScan({ fresh = false } = {}) {
  const args = [
    "-m", "graph_comparator_tools.cli.overview_scan",
    "--root", DATA_DIR,
    "--state-dir", STATE_DIR,
    "--cache", CACHE_PATH,
    "--comparator", COMPARATOR_URL,
    "--workers", "8",
  ];
  if (fresh) args.push("--no-cache");
  return runCli(args);
}

export function runReferenceMatch() {
  // Batch-Match aller Items mit submission.json gegen <task>/reference.json.
  // Stage-unabhaengig -- auch in_Arbeit/offen wird gematcht. submission +
  // correction + additive gehen in den Build. Output nicht persistiert; der
  // Button zeigt das Ergebnis live an.
  return runCli([
    "-m", "graph_comparator_tools.cli.reference_match",
    "--root", DATA_DIR,
    "--comparator", COMPARATOR_URL,
    "--workers", "4",
  ]);
}

// Promote: faehrt das Kuratierungs-Gate (greenlit + isomorph gegen die
// Musterloesung) ueber die gewaehlten Sets und schreibt die Gewinner nach
// data/07-final. Braucht den comparator-service -- hier faellt die
// Entscheidung, die Eval und Export danach nur noch nachlesen.
// Ohne sets promotet das CLI alle Sets unter --root.
export function runPromoteFinal({ sets = [] } = {}) {
  const args = [
    "-m", "graph_comparator_tools.cli.promote_final",
    "--root", DATA_DIR,
    "--target", FINAL_DIR,
    "--state-dir", STATE_DIR,
    "--log-root", PROMOTE_LOG_ROOT,
    "--comparator", COMPARATOR_URL,
    "--workers", "4",
  ];
  for (const s of sets) args.push("--set", s);
  return runCli(args);
}

// Export eines oder mehrerer Sets (z.B. autovermietung) in ein gemeinsames
// ZIP. shortId ist optional (Default-Name nutzt nur den Zeitstempel).
// Ordner + PNGs kommen aus 06-jsoned, die JSONs aus dem promoteten
// 07-final -- kein Comparator-Call, der Export laeuft auch bei gestopptem
// Service durch.
export function runExportSet({ sets = [], shortId = "" } = {}) {
  const args = [
    "-m", "graph_comparator_tools.cli.export_set",
    "--root", DATA_DIR,
    "--json-root", FINAL_DIR,
    "--out", EXPORT_DIR,
    "--log-root", EXPORT_LOG_ROOT,
  ];
  for (const s of sets) args.push("--set", s);
  if (shortId) args.push("--id", shortId);
  return runCli(args);
}
