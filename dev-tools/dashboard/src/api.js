// Barrel fuer die api/-Schicht. Die eigentlichen Calls leben in src/api/*.js,
// pro Backend-Domaene ein Modul. Bestehende Importe `from "./api.js"` bleiben
// damit unveraendert gueltig.
export * from "./api/index.js";
