// Smoke-Test fuer den normalizer.js-Roundtrip: load -> normalize ->
// denormalize -> AJV-validate gegen erd_schlageter.instance.schema.json,
// dann Node-/Edge-Count vs. Original berichten. Wird nicht von Vite gebaut --
// laeuft direkt: `node scripts/roundtrip_check.mjs`.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import Ajv from "ajv/dist/2020.js";

import { normalizeFromNxV1, denormalizeStateToNx } from "../src/domain/normalizer.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../../..");
const INSTANCE_SCHEMA = path.resolve(
  REPO_ROOT,
  "graph-comparator-service/src/schemata/ERD/erd_schlageter.instance.schema.json",
);
const DATA_DIR = path.resolve(REPO_ROOT, "data-prep/data/06-jsoned");

const TARGETS = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["autovermietung/001", "autovermietung/004", "autovermietung/010"];

const ajv = new Ajv({ allErrors: true, strict: false });
const schema = JSON.parse(await readFile(INSTANCE_SCHEMA, "utf-8"));
const validate = ajv.compile(schema);

let total = 0; let okCount = 0;
for (const uid of TARGETS) {
  total += 1;
  const subPath = path.join(DATA_DIR, uid, "submission.json");
  const original = JSON.parse(await readFile(subPath, "utf-8"));
  const state = normalizeFromNxV1(original, uid);
  const roundtripped = denormalizeStateToNx(state);
  const valid = validate(roundtripped);
  const origNodes = (original.nodes || []).length;
  const origEdges = (original.edges || []).length;
  const newNodes = roundtripped.nodes.length;
  const newEdges = roundtripped.edges.length;
  const status = valid && origNodes === newNodes && origEdges === newEdges
    ? "ok" : "DIFF";
  if (status === "ok") okCount += 1;
  console.log(`${uid.padEnd(28)}  ${status}  nodes ${origNodes}->${newNodes}  edges ${origEdges}->${newEdges}`);
  if (!valid) {
    for (const e of (validate.errors || []).slice(0, 5)) {
      console.log("  schema:", e.instancePath, e.message, JSON.stringify(e.params));
    }
  }
}
console.log(`\n${okCount}/${total} ok`);
process.exit(okCount === total ? 0 : 1);
