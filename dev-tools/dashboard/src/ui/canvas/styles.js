// Eigenstaendiges Styling fuer ImageStage (Praefix imgst-), damit die
// Komponente weder von .erd-root noch von .cc-root abhaengt.
export const CSS = `
.imgst-wrap{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
.imgst-toolbar{display:flex;align-items:center;gap:4px;margin-bottom:6px;flex-wrap:wrap}
.imgst-btn{font-family:inherit;background:#ffffff;border:.5px solid rgba(0,0,0,.22);
  border-radius:8px;padding:5px 7px;font-size:13px;color:#1a1a18;cursor:pointer;
  display:inline-flex;align-items:center;gap:6px;line-height:1.1;transition:background .12s}
.imgst-btn:hover{background:#f2f0ea}
.imgst-btn:disabled{cursor:not-allowed;opacity:.45}
.imgst-btn.is-on{background:#faeeda;color:#633806;border-color:#854f0b}
.imgst-sep{width:1px;height:18px;background:rgba(0,0,0,.12);margin:0 3px}
.imgst-hint{font-size:11px;color:#888780;margin-left:4px}
.imgst-stage{position:relative;flex:1;min-height:560px;border:1px dashed rgba(0,0,0,.22);
  border-radius:8px;background:#faf9f5;overflow:hidden;touch-action:none}
.imgst-stagelbl{position:absolute;top:7px;left:9px;font-size:10.5px;color:#888780;z-index:2;
  background:rgba(250,249,245,.85);padding:1px 5px;border-radius:4px;pointer-events:none}
`;
