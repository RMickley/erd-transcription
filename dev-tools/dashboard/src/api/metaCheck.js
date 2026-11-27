import { jget, jpost } from "./client.js";

// uid = "task/id". Liefert
// { uid, meta, manifest_entry, correction_png_url }. Die View zeigt links
// die correction.png und rechts den vollen MetaEditBlock (alle Felder).
export const fetchMetaCheck = (uid) => jget(`/api/meta_check/${uid}`);

// Save = atomarer Overwrite von meta.json. /finish updated den Workflow-
// Eintrag im meta_check_manifest.json (status, greenlit_at).
export const saveMetaCheckMeta = (uid, meta) => jpost(`/api/meta_check/${uid}/meta`, meta);
export const finishMetaCheck   = (uid, e)    => jpost(`/api/meta_check/${uid}/finish`, e);
