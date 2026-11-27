// Meta-Check-Seite. Zweck: Reviewer kuckt sich die akkumulierte meta.json an
// (alle Felder, ueber alle Stages hinweg gewachsen) und sichtet sie ab.
// Layout bewusst minimal: links die correction.png als visuelle Referenz,
// rechts der volle MetaEditBlock; oben TopNav + Speichern. Speichern setzt
// das Meta-Check-Manifest direkt auf greenlit -- es gibt weder Status-Radios
// noch einen separaten Greenlight-Button noch Confetti.
//
// Persistenz:
//   * meta.json                    -- ueberschrieben via /api/meta_check/.../meta
//   * meta_check_manifest.json     -- Workflow-State (status=greenlit, greenlit_at)
import React from "react";
import { Save } from "lucide-react";
import { LogProvider } from "../log.jsx";
import ImageStage from "../ui/canvas/ImageStage.jsx";
import MetaEditBlock from "../ui/MetaEditBlock.jsx";
import StagesNav from "../ui/StagesNav.jsx";
import Banner from "../ui/Banner.jsx";
import Box from "../ui/Box.jsx";
import Empty from "../ui/Empty.jsx";
import { btnStyle } from "../ui/buttons.js";
import { COL_MUTED } from "../ui/theme.js";

import { useMetaCheck } from "../hooks/useMetaCheck.jsx";

function MetaCheckBody({ uid, onBack, onNavigate }) {
  const { log, loading, error, data, meta, saving, toast, overviewItems, notations, bausteine, onChangeMeta, onSave, onSaveNotationsLib, onSaveBausteineLib } = useMetaCheck({ uid, onBack, onNavigate });

  if (loading || error || !data) {
    return (
      <div style={{ padding: 16, fontFamily: "system-ui, sans-serif", color: COL_MUTED, fontSize: 13 }}>
        <StagesNav
          uid={uid}
          items={overviewItems}
          currentStage="meta"
          onBack={onBack}
          onNavigate={onNavigate}
          onLog={log}
        />
        {error
          ? <Banner kind="red" message={`Fehler beim Laden: ${error}`} />
          : "laedt …"}
      </div>
    );
  }

  return (
    <div style={{
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
      padding: 16, background: "#fff", color: "#1f2328",
    }}>
      <StagesNav
        uid={uid}
        items={overviewItems}
        currentStage="meta"
        onBack={onBack}
        onNavigate={onNavigate}
        onLog={log}
      />

      {/* Speichern-Zeile. Meta-Check hat kein Status-Modell -- Speichern
          setzt das Manifest direkt auf greenlit. */}
      <div style={{
        display: "flex", alignItems: "center", gap: 10, marginBottom: 10,
        flexWrap: "wrap",
      }}>
        <span style={{ flex: 1 }} />
        <button onClick={onSave} disabled={saving}
                style={btnStyle("#dafbe1", "#11471f")}>
          <Save size={13} /> {saving ? "speichert …" : "Speichern (= greenlit)"}
        </button>
      </div>

      {/* 2 Spalten: Canvas links | MetaEditBlock rechts.
          1fr / 1fr -- Meta-Felder brauchen mehr Platz als die Op-Liste,
          deshalb kein 1.6/1-Split wie bei den Correction-/Additive-Views. */}
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr",
        gap: 10, minHeight: 620,
      }}>
        <Box title="Canvas (correction.png)">
          {data.correction_png_url ? (
            <ImageStage
              pngUrl={data.correction_png_url}
              strokes={[]}
              onStrokesChange={() => { /* Meta-Check zeichnet nicht */ }}
              label="correction.png"
              minHeight={560}
            />
          ) : (
            <Empty>keine correction.png vorhanden</Empty>
          )}
        </Box>

        <Box title="Metadaten">
          <MetaEditBlock
            value={meta}
            onChange={onChangeMeta}
            onLog={log}
            notations={notations}
            onSaveNotations={onSaveNotationsLib}
            bausteine={bausteine}
            onSaveBausteine={onSaveBausteineLib}
          />
        </Box>
      </div>

      {toast && (
        <div style={{
          position: "fixed", left: "50%", bottom: 24,
          transform: "translateX(-50%)",
          background: toast.kind === "danger" ? "#cf222e"
            : toast.kind === "warn" ? "#9a6700"
            : toast.kind === "ok" ? "#1f883d" : "#1f2328",
          color: "white", padding: "8px 14px", borderRadius: 8,
          fontSize: 13, boxShadow: "0 8px 28px rgba(0,0,0,.28)", zIndex: 70,
        }}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}

export default function MetaCheck({ uid, onBack, onNavigate }) {
  return (
    <LogProvider view="meta" uid={uid}>
      <MetaCheckBody uid={uid} onBack={onBack} onNavigate={onNavigate} />
    </LogProvider>
  );
}
