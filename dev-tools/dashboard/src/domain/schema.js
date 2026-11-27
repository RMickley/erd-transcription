// Laedt das ERD-Schema einmalig via /api/schema (Domain-Form, mit
// Property-Defs) und das Instance-Schema via /api/schema/instance (Wire-Form-
// Vertrag fuer Validierung) und stellt Helper fuer Add-Node/Add-Edge bereit.
// Wird nur vom Modal-Form konsumiert -- die Element-Liste selbst zeigt das
// Schema nicht durch.
//
// Cache haengt am Modul-Scope. Aufrufer halten beim Mount einmalig promise
// und ziehen daraus die Helper. Beide Schemas sind statisch, kein Re-Fetch
// im Lebenszyklus.

import { jget } from "../api/client.js";

let cached = null;
let pending = null;
let cachedInstance = null;
let pendingInstance = null;

export async function loadSchema() {
  if (cached) return cached;
  if (pending) return pending;
  pending = (async () => {
    try {
      cached = await jget("/api/schema");
      return cached;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

// Instance-Schema (erd_schlageter.instance.schema.json) -- die Wire-Form, gegen
// die das Dashboard POST-Bodies validiert. Frontend kann es z.B. an den
// JsonEditor weiterreichen, der dann strukturelle Fehler live anzeigt.
export async function loadInstanceSchema() {
  if (cachedInstance) return cachedInstance;
  if (pendingInstance) return pendingInstance;
  pendingInstance = (async () => {
    try {
      cachedInstance = await jget("/api/schema/instance");
      return cachedInstance;
    } finally {
      pendingInstance = null;
    }
  })();
  return pendingInstance;
}

export function nodeTypes(schema) {
  const types = schema?.node_types || {};
  return Object.keys(types);
}

// Properties eines Knotentyps -- {name, type:"boolean"|"enum"|"string", enum?,
// default?}. Wird vom Modal in Toggle/Dropdown/Text-Input gemappt.
export function nodeProps(schema, type) {
  const def = schema?.node_types?.[type];
  if (!def?.properties) return [];
  return Object.entries(def.properties).map(([name, spec]) => {
    if (Array.isArray(spec.enum)) {
      return { name, type: "enum", enum: spec.enum, default: spec.default ?? spec.enum[0] };
    }
    if (spec.type === "boolean") {
      return { name, type: "boolean", default: spec.default ?? false };
    }
    if (Array.isArray(spec.tuple)) {
      // Tupel-Properties am Node sind im aktuellen Schema nicht vorgesehen,
      // aber falls jemand sie ergaenzt -- fallthrough als string.
      return { name, type: "string", default: "" };
    }
    return { name, type: "string", default: spec.default ?? "" };
  });
}

// Werte des key-Enum am Attribut -- Dropdown im Add-Node-Modal fuer
// type=attribute. Fallback []
export function keyValues(schema) {
  const spec = schema?.node_types?.attribute?.properties?.key;
  if (spec && Array.isArray(spec.enum)) return spec.enum.slice();
  return [];
}

// Kardinalitaeten am Edge -- Tupel von Enums. Wir geben die beiden Enum-
// Listen direkt zurueck, das Modal bindet sie an zwei Dropdowns.
export function cardinalityOptions(schema) {
  const tuple = schema?.edge_properties?.cardinality?.tuple;
  if (Array.isArray(tuple) && tuple.length === 2) {
    return [tuple[0].enum || [], tuple[1].enum || []];
  }
  return [["", "1", "n", "m"], ["", "1", "n", "m"]];
}
