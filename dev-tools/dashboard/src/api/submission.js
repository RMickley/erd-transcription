import { jget, jpost, jdelete } from "./client.js";

// uid = "task/id" (z.B. "autovermietung/001"). Liefert
// { uid, submission, draft, meta, manifest_entry, png_url, has_reference }.
export const fetchSubmission = (uid) => jget(`/api/submission/${uid}`);

// Musterloesung eines Sets (Task-Level, nicht pro UID). Wirft 404, wenn das Set
// keine reference.json hat. Einziger Consumer ist der Seed-Button der
// Submission-Seite, deshalb hier und nicht in einem eigenen Modul.
export const fetchReference = (task) => jget(`/api/reference/${task}`);

// Draft = denormalisierter nx-Graph. Wird debounced bei jeder Edit gespeichert
// und beim Save geloescht.
export const saveDraft     = (uid, graph)  => jpost(`/api/submission/${uid}/draft`, graph);
export const deleteDraft   = (uid)         => jdelete(`/api/submission/${uid}/draft`);

// Save = atomarer Overwrite von submission.json. Backend ladet Cache fuer
// diese UID neu.
export const saveSubmission = (uid, graph) => jpost(`/api/submission/${uid}/save`, graph);

// Meta = inhaltliche Reviewer-Felder (notation, fehlerklassen, kommentar...).
export const saveMeta       = (uid, meta)  => jpost(`/api/submission/${uid}/meta`, meta);

// Finish = Workflow-Eintrag im submission_check_manifest.json.
export const finishSubmission = (uid, entry) => jpost(`/api/submission/${uid}/finish`, entry);
