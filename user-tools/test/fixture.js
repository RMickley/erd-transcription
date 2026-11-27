// Synthetische Musterlösung. Enthält absichtlich genau die drei Fälle, an
// denen der Altbestand Daten verlor oder verlieren würde:
//
//   * `vermittelt` — ternär (drei Teilnehmer)
//   * `leitet`     — reflexiv (beide Teilnehmer dieselbe Entität)
//   * `isa_person` — ISA mit Super- und Subtyp
//
// Echte Daten lagen nicht bei; sobald eine reference.json aus dem Hauptrepo
// verfügbar ist, gehört sie hier daneben.

export const reference = {
  schema: "erd_schlageter.v1",
  graph: {},
  nodes: [
    { id: "kunde", type: "entity", label: "Kunde" },
    { id: "fahrzeug", type: "entity", label: "Fahrzeug" },
    { id: "mitarbeiter", type: "entity", label: "Mitarbeiter" },
    { id: "fahrer", type: "entity", label: "Fahrer" },
    { id: "buchungsposten", type: "entity", label: "Buchungsposten", weak: true },

    { id: "kunde_kdnr", type: "attribute", label: "KdNr", key: "primary" },
    { id: "kunde_name", type: "attribute", label: "Name", key: "none" },
    { id: "fahrzeug_kennzeichen", type: "attribute", label: "Kennzeichen", key: "primary" },
    { id: "fahrzeug_baujahr", type: "attribute", label: "Baujahr", key: "none" },
    { id: "mietet_von", type: "attribute", label: "von", key: "none" },

    { id: "mietet", type: "relationship", label: "mietet" },
    { id: "vermittelt", type: "relationship", label: "vermittelt" },
    { id: "leitet", type: "relationship", label: "leitet" },

    { id: "isa_person", type: "isa", label: "ISA" },
  ],
  edges: [
    { endpoints: [{ id: "kunde" }, { id: "kunde_kdnr" }] },
    { endpoints: [{ id: "kunde" }, { id: "kunde_name" }] },
    { endpoints: [{ id: "fahrzeug" }, { id: "fahrzeug_kennzeichen" }] },
    { endpoints: [{ id: "fahrzeug" }, { id: "fahrzeug_baujahr" }] },
    { endpoints: [{ id: "mietet" }, { id: "mietet_von" }] },

    { endpoints: [{ id: "kunde" }, { id: "mietet" }], properties: { cardinality: ["n", ""] } },
    { endpoints: [{ id: "fahrzeug" }, { id: "mietet" }], properties: { cardinality: ["m", ""] } },

    // ternär
    { endpoints: [{ id: "kunde" }, { id: "vermittelt" }], properties: { cardinality: ["n", ""] } },
    { endpoints: [{ id: "fahrzeug" }, { id: "vermittelt" }], properties: { cardinality: ["m", ""] } },
    { endpoints: [{ id: "mitarbeiter" }, { id: "vermittelt" }], properties: { cardinality: ["1", ""] } },

    // reflexiv
    { endpoints: [{ id: "mitarbeiter" }, { id: "leitet" }], properties: { cardinality: ["1", ""] } },
    { endpoints: [{ id: "mitarbeiter" }, { id: "leitet" }], properties: { cardinality: ["n", ""] } },

    { endpoints: [{ id: "mitarbeiter" }, { id: "isa_person" }], properties: { supertype: true } },
    { endpoints: [{ id: "fahrer" }, { id: "isa_person" }] },
  ],
};

export function shuffled(wire, seed = 7) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const mix = (arr) => arr.map((v) => ({ v, k: rnd() })).sort((a, b) => a.k - b.k).map((x) => x.v);
  return { ...wire, nodes: mix(wire.nodes.slice()), edges: mix(wire.edges.slice()) };
}
