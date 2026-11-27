import { jget, jpost } from "./client.js";

// uid = "task/id". Liefert
// { uid, correction, meta, manifest_entry, correction_png_url }.
// correction ist ein Array nach erd_diff.json -- oder null, wenn die Datei
// noch nicht existiert (step6 hat fuer die UID noch keine correction.json).
export const fetchCorrection = (uid) => jget(`/api/correction/${uid}`);

// Save = atomarer Overwrite von correction.json. ops ist ein nacktes Array.
export const saveCorrection      = (uid, ops)  => jpost(`/api/correction/${uid}/save`, ops);
export const saveCorrectionMeta  = (uid, meta) => jpost(`/api/correction/${uid}/meta`, meta);
export const finishCorrection    = (uid, e)    => jpost(`/api/correction/${uid}/finish`, e);
