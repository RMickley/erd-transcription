import { jget, jpost } from "./client.js";

// uid = "task/id". Liefert
// { uid, correction_additive, meta, manifest_entry,
//   correction_png_url, reference_png_url }.
// correction_additive ist ein Array nach erd_diff.json -- oder null, wenn die
// Datei noch nicht existiert.
export const fetchCorrectionAdditive = (uid) => jget(`/api/correction_additive/${uid}`);

// Save = atomarer Overwrite von correction_additive.json. ops ist ein nacktes
// Array. /finish updated den Workflow-Eintrag im additive_check_manifest.json
// und reicht bestehende Felder (z.B. check_result aus Auto-Pipelines) durch.
export const saveCorrectionAdditive     = (uid, ops)  => jpost(`/api/correction_additive/${uid}/save`, ops);
export const saveCorrectionAdditiveMeta = (uid, meta) => jpost(`/api/correction_additive/${uid}/meta`, meta);
export const finishCorrectionAdditive   = (uid, e)    => jpost(`/api/correction_additive/${uid}/finish`, e);
