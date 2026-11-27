import { jget, jpost } from "./client.js";

// Promote + Set-Export. Zwei Schritte, die frueher einer waren:
//
//   promote -- faehrt das Kuratierungs-Gate (greenlit-Status aus den
//              Manifesten + Live-Match gegen die Musterloesung) und schreibt
//              die Gewinner nach data/07-final. Braucht den comparator-service
//              und dauert entsprechend. Einziger Schreiber von 07-final.
//   export  -- packt das ZIP: Ordner + PNGs aus 06-jsoned, JSONs aus dem
//              promoteten 07-final. Reine Dateioperation, laeuft auch bei
//              gestopptem Comparator.
//
// inventory bleibt die statische Vorschau (nur Manifest-Status, kein
// Comparator-Call) -- sie zeigt, was ein Promote mitnehmen wuerde.
export const fetchExportInventory = () => jget("/api/export/inventory");
export const fetchPromoteStatus = () => jget("/api/promote/status");
export const runPromote = (body) => jpost("/api/promote/run", body);
export const runExport = (body) => jpost("/api/export/run", body);
