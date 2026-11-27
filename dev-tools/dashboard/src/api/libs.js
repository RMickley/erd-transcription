import { jget, jpost } from "./client.js";

// Notations- und Fehlerklassen-Library. Beide gegen
// sindbad/dataprep/dashboard-state/{notation,fehlerklassen}.json -- dieselben
// Dateien, die der jsx-Server pflegt. POST ueberschreibt mit der gereinigten
// Liste und liefert den persistierten Stand zurueck.
export const loadNotations     = ()      => jget("/api/notation");
export const saveNotations     = (list)  => jpost("/api/notation", list);
export const loadFehlerklassen = ()      => jget("/api/fehlerklassen");
export const saveFehlerklassen = (list)  => jpost("/api/fehlerklassen", list);
