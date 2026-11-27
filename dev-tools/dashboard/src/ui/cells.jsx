import React from "react";

// Klick-Handler fuer SPA-Links, die trotzdem "in neuem Tab oeffnen" zulassen.
// Nur der schlichte Links-Klick wird abgefangen und intern navigiert; ein
// modifizierter Klick (Ctrl/Cmd/Shift/Alt) bleibt Browser-Default und oeffnet
// das href in einem neuen Tab. Der Mittelklick loest onClick gar nicht erst
// aus -- er wird vom Browser ohnehin als Neuer-Tab behandelt.
export function spaNavClick(navigate) {
  return (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate();
  };
}

// ●/· -- File-Praesenz (Pattern aus jsx/Overview.jsx, hier neu mit title).
export function Dot({ on, label }) {
  return (
    <span
      title={label}
      style={{
        display: "inline-block", width: 14, textAlign: "center",
        color: on ? "#1f883d" : "#999", fontWeight: on ? 600 : 400,
      }}
    >
      {on ? "●" : "·"}
    </span>
  );
}

// Drei-Wert-Badge fuer schema_ok / notation_ok: true | false | null.
// null = nicht geprueft (z.B. submission fehlt) ODER Transport-Fehler beim
// Comparator-Call. Beides ist NICHT "fail" -- nur unbekannt -- und wird
// optisch von echten Fehlern getrennt, damit der Reviewer sie unterscheiden
// kann.
export function OkBadge({ value, problems, error }) {
  const probTip = problems && problems.length ? problems.join("\n") : "";
  let bg = "#f6f8fa", color = "#999", text = "—";
  // Bei value=null hat das Backend oft trotzdem einen konkreten Grund im
  // problems-Array (z.B. "submission.json fehlt"). Den wollen wir lesen,
  // bevor wir auf den generischen Default zurueckfallen.
  let tooltip = probTip || "nicht prüfbar";
  if (value === true) {
    bg = "#dafbe1"; color = "#1f883d"; text = "ok"; tooltip = probTip || "ok";
  } else if (value === false) {
    bg = "#ffebe9"; color = "#cf222e"; text = "fail";
    tooltip = probTip || "fehlgeschlagen";
  } else if (error) {
    // value === null und Transport-/Comparator-Fehler -> sichtbar als "err"
    // statt stillem "—", damit man die Items spotted und den Service prueft.
    bg = "#fff8c5"; color = "#9a6700"; text = "err"; tooltip = error;
  }
  return (
    <span
      title={tooltip}
      style={{
        display: "inline-block", padding: "1px 6px", borderRadius: 4,
        background: bg, color, fontSize: 11, fontWeight: 600,
        minWidth: 32, textAlign: "center",
      }}
    >
      {text}
    </span>
  );
}

// Stage-Status-Pille -- gemeinsam fuer submission/correction/additive.
// Strikt 1:1 das Manifest-Feld `status`. Keine abgeleiteten Sonderfaelle
// (kein "ohne Bild-Haken"-Override aus image_checked). Zusatzfelder wie
// ausschlusskriterien, image_checked, check_passed erscheinen NUR im Tooltip,
// nicht in Pillen-Text oder -Farbe.
export function StagePill({ entry, extra, size = "md" }) {
  const big = size === "lg";
  if (!entry) {
    return (
      <span
        title="kein Manifest-Eintrag"
        style={{
          color: "#999", fontSize: big ? 13 : 12, fontWeight: big ? 600 : 400,
        }}
      >
        —
      </span>
    );
  }
  const { status } = entry;
  let bg = "#eee", color = "#444";
  if (status === "greenlit")        { bg = "#dafbe1"; color = "#1f883d"; }
  else if (status === "in_Arbeit")  { bg = "#fff8c5"; color = "#9a6700"; }
  else if (status === "geblockt")   { bg = "#ffebe9"; color = "#cf222e"; }
  else if (status === "offen")      { bg = "#ddf4ff"; color = "#0969da"; }
  const text = status || "?";
  const tooltip = [
    entry.greenlit_at ? `greenlit_at: ${entry.greenlit_at}` : null,
    entry.ausschlusskriterien
      ? `ausschlusskriterien: ${entry.ausschlusskriterien}` : null,
    entry.image_checked != null ? `image_checked: ${entry.image_checked}` : null,
    entry.check_passed != null ? `check_passed: ${entry.check_passed}` : null,
    extra || null,
  ].filter(Boolean).join("\n");
  return (
    <span
      title={tooltip || undefined}
      style={{
        display: "inline-block",
        padding: big ? "3px 10px" : "1px 6px",
        borderRadius: big ? 5 : 4,
        background: bg, color,
        fontSize: big ? 12 : 11,
        fontWeight: big ? 600 : 500,
        letterSpacing: big ? 0.2 : 0,
      }}
    >
      {text}
    </span>
  );
}

// Klein-Anzeige fuer meta.notation_set / einsendungsqualitaet_set.
// Bewusst kompakter als StagePill -- Validierungs-Block soll dem Workflow-Block
// nicht visuell die Show stehlen.
export function MetaFlag({ on }) {
  return (
    <span
      style={{
        display: "inline-block", padding: "0 4px", borderRadius: 3,
        background: on ? "#dafbe1" : "transparent",
        color: on ? "#1f883d" : "#bbb",
        fontSize: 11, fontWeight: 600, minWidth: 16, textAlign: "center",
      }}
    >
      {on ? "✓" : "·"}
    </span>
  );
}

// Tri-State-Mini-Lampe fuer die per-Datei-Validierungen in der Overview-
// Files-Spalte. true = gruen, false = rot, null = grauer Strich
// ("nicht pruefbar"). Bei false werden problems[] in den title-Tooltip gehaengt,
// damit der Reviewer rot mit Grund sieht.
export function MicroLamp({ value, label, problems }) {
  const SIZE = 8;
  const tipBase = label || "";
  if (value === null || value === undefined) {
    return (
      <span
        title={tipBase ? `${tipBase}\nN/A bzw. nicht prüfbar` : "N/A bzw. nicht prüfbar"}
        style={{
          display: "inline-block",
          width: SIZE, height: 2,
          background: "#bbb",
          borderRadius: 1,
          margin: "0 2px",
          verticalAlign: "middle",
        }}
      />
    );
  }
  const ok = value === true;
  const probs = Array.isArray(problems) ? problems : [];
  const tip = ok
    ? (tipBase || "ok")
    : (probs.length
        ? `${tipBase ? tipBase + "\n" : ""}${probs.join("\n")}`
        : (tipBase || "fail"));
  return (
    <span
      title={tip}
      style={{
        display: "inline-block",
        width: SIZE, height: SIZE,
        borderRadius: "50%",
        background: ok ? "#1f883d" : "#cf222e",
        border: `1px solid ${ok ? "#1a7f37" : "#a40e26"}`,
        margin: "0 1px",
        verticalAlign: "middle",
      }}
    />
  );
}

// Stage-Mini-Lampe -- gleiche Geometrie wie MicroLamp, aber 4-Werte-Farbskala
// aus dem Manifest-Status (analog StagePill).
//   offen=grau, in_Arbeit=gelb, geblockt=rot, greenlit=gruen.
// extraTooltip: zusaetzliche Zeilen fuer den title (z.B. Meta-Flags).
export function StageDot({ entry, label, extraTooltip }) {
  const SIZE = 8;
  let bg = "#d0d7de", border = "#afb8c1";
  if (entry) {
    const status = entry.status;
    if (status === "greenlit") { bg = "#1f883d"; border = "#1a7f37"; }
    else if (status === "in_Arbeit") { bg = "#d4a72c"; border = "#9a6700"; }
    else if (status === "geblockt") { bg = "#cf222e"; border = "#a40e26"; }
    else if (status === "offen") { bg = "#d0d7de"; border = "#afb8c1"; }
  }
  const tip = [
    label || null,
    entry ? `Status: ${entry.status || "—"}` : "kein Manifest-Eintrag",
    entry && entry.ausschlusskriterien
      ? `Ausschluss: ${entry.ausschlusskriterien}` : null,
    entry && entry.greenlit_at ? `greenlit_at: ${entry.greenlit_at}` : null,
    extraTooltip || null,
  ].filter(Boolean).join("\n");
  return (
    <span
      title={tip}
      style={{
        display: "inline-block",
        width: SIZE, height: SIZE,
        borderRadius: "50%",
        background: bg,
        border: `1px solid ${border}`,
        margin: "0 1px",
        verticalAlign: "middle",
      }}
    />
  );
}

// Leerer grauer Sprung-Button -- 8x12px, kein Inhalt, kein Icon, nur Tooltip.
// Bewusst minimalistisch (User-Wahl): zeigt nur, dass an dieser Stelle ein
// Sprung in die Detail-View moeglich ist; Semantik laeuft komplett ueber
// das title-Attribut.
//
// Wird ein href uebergeben, rendert der Button als <a> -- so oeffnet Mittel-/
// Ctrl-Klick die Ziel-View in einem neuen Tab. Der schlichte Links-Klick wird
// weiterhin von onClick als SPA-Navigation abgefangen.
export function JumpButton({ onClick, href, title }) {
  const style = {
    display: "inline-block",
    width: 8, height: 12,
    padding: 0,
    border: "1px solid #d0d7de",
    background: "#f6f8fa",
    cursor: onClick || href ? "pointer" : "default",
    verticalAlign: "middle",
    marginLeft: 4,
  };
  if (href) {
    return (
      <a
        href={href}
        onClick={onClick ? spaNavClick(onClick) : undefined}
        title={title}
        style={style}
      />
    );
  }
  return <button type="button" onClick={onClick} title={title} style={style} />;
}
