/**
 * All CSS for the Map Studio editor.
 * Injected as a style tag so the HTML stays minimal.
 */
export function injectStyles() {
  const style = document.createElement('style')
  style.textContent = `
:root {
  --bg: #0e1117;
  --panel: #171b24;
  --panel-hover: #1f2532;
  --border: #2a3040;
  --text: #d0d4da;
  --text-dim: #8891a0;
  --accent: #f5c451;
  --accent-dim: rgba(245,196,81,0.15);
  --danger: #e0615d;
  --green: #4caf7d;
  --radius: 6px;
  --panel-width: 260px;
}
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { height: 100%; overflow: hidden; background: var(--bg); color: var(--text); font: 13px/1.5 system-ui, -apple-system, sans-serif; }
button, input, select, textarea { font: inherit; color: inherit; }
.hidden, [hidden] { display: none !important; }
#viewport { position: fixed; inset: 0; }
#viewport canvas { display: block; width: 100%; height: 100%; }

/* === Toolbar === */
#toolbar {
  position: fixed; top: 0; left: 0; right: 0; z-index: 100;
  height: 44px; display: flex; align-items: center; gap: 6px;
  padding: 0 10px; background: rgba(14,17,23,0.95);
  border-bottom: 1px solid var(--border); backdrop-filter: blur(8px);
}
#toolbar .logo { font-weight: 800; font-size: 14px; color: var(--accent); letter-spacing: 0.06em; margin-right: 10px; }
#toolbar .logo span { color: var(--text); font-weight: 400; }
.tb-spacer { flex: 1; }
#draft-state { font-size: 11px; color: var(--green); white-space: nowrap; }
#draft-state.is-draft { color: var(--accent); }
.tb-btn, .dropdown {
  background: transparent; border: 1px solid var(--border); border-radius: 5px;
  color: var(--text); padding: 5px 9px; font-size: 12px; cursor: pointer;
  transition: all 120ms ease; white-space: nowrap; line-height: 1.4;
}
.dropdown { padding-right: 26px; text-align: left; position: relative; }
.dropdown::after {
  content: ''; position: absolute; right: 10px; top: calc(50% - 4px); width: 5px; height: 5px;
  border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
}
.dropdown-list {
  position: fixed; inset: auto; max-height: 60vh; overflow-y: auto; padding: 4px;
  background: var(--panel); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius);
  box-shadow: 0 8px 24px rgba(0,0,0,0.5);
}
.dropdown-item {
  display: block; width: 100%; padding: 6px 10px; border: 0; border-radius: 4px;
  background: none; text-align: left; font-size: 12px; white-space: nowrap; cursor: pointer;
}
.dropdown-item:hover, .dropdown-item:focus { background: var(--panel-hover); }
.dropdown-item[aria-selected="true"] { color: var(--accent); }
.tb-btn:hover, .dropdown:hover { background: var(--panel-hover); border-color: var(--accent); color: #fff; }
.tb-btn.primary { background: var(--accent); color: #1a1206; font-weight: 700; border-color: var(--accent); }
.tb-btn.primary:hover { filter: brightness(1.1); }
.tb-btn:disabled { opacity: 0.4; cursor: default; }
.tb-btn:disabled:hover { background: transparent; border-color: var(--border); color: var(--text); }
.tb-sep { width: 1px; height: 24px; background: var(--border); margin: 0 4px; }
.tb-btn.active {
  background: var(--accent-dim);
  border-color: var(--accent);
  color: var(--accent);
}

/* === Left Panel (Assets + Scene) === */
#left-panel {
  position: fixed; left: 0; top: 44px; bottom: 0; z-index: 90;
  width: var(--panel-width);
  background: rgba(14,17,23,0.92); border-right: 1px solid var(--border);
  backdrop-filter: blur(8px);
  display: flex; flex-direction: column;
}
.panel-tabs {
  display: flex; border-bottom: 1px solid var(--border);
}
.panel-tab {
  flex: 1; background: transparent; border: none;
  color: var(--text-dim); padding: 8px 6px; font-size: 11px; cursor: pointer;
  font-weight: 600; transition: all 100ms ease;
}
.panel-tab:hover { color: var(--text); background: var(--panel-hover); }
.panel-tab.active { color: var(--accent); border-bottom: 2px solid var(--accent); }
.panel-content { display: none; flex: 1; overflow-y: auto; }
.panel-content.active { display: block; }
.panel-content::-webkit-scrollbar { width: 4px; }
.panel-content::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }

/* === Palette and entity list === */
#palette, #hierarchy { padding: 8px; }
.palette-section { margin-bottom: 8px; }
.palette-label {
  font-size: 12px; font-weight: 700; color: var(--text-dim);
  cursor: pointer; padding: 3px 4px; border-radius: 3px;
}
.palette-label:hover { color: var(--text); background: var(--panel-hover); }
.palette-item, .hierarchy-item {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 4px 8px;
  border: 0; border-radius: 4px; background: none; text-align: left; font-size: 12px; cursor: pointer;
}
.palette-item:hover, .hierarchy-item:hover { background: var(--panel-hover); }
.palette-item.active, .hierarchy-item.selected { background: var(--accent-dim); color: var(--accent); }
.dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.hierarchy-item .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.search-input {
  width: 100%; background: var(--bg); border: 1px solid var(--border);
  border-radius: 4px; padding: 5px 8px; font-size: 12px; margin-bottom: 8px;
}
:focus-visible { outline: 1px solid var(--accent); outline-offset: 1px; }

/* === Right Panel (Inspector) === */
#inspector-panel {
  position: fixed; right: 0; top: 44px; bottom: 0; z-index: 90;
  width: var(--panel-width);
  background: rgba(14,17,23,0.92); border-left: 1px solid var(--border);
  backdrop-filter: blur(8px);
  overflow-y: auto;
}
#inspector-panel::-webkit-scrollbar { width: 4px; }
#inspector-panel::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }
.inspector-empty {
  padding: 20px; text-align: center; color: var(--text-dim); font-size: 12px;
}
.inspector-section {
  border-bottom: 1px solid var(--border); padding: 8px 10px;
}
.inspector-section-title { font-size: 12px; font-weight: 700; margin-bottom: 8px; }
.inspector-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 12px; }
.inspector-row span { width: 90px; flex-shrink: 0; color: var(--text-dim); }
.inspector-row input:not([type=checkbox]), .inspector-row .dropdown {
  flex: 1; min-width: 0; background: var(--bg); border: 1px solid var(--border);
  border-radius: 4px; padding: 4px 6px;
}
.inspector-row input[type=checkbox] { accent-color: var(--accent); }
.inspector-buttons, .inspector-actions { display: flex; gap: 6px; margin-top: 6px; }
.inspector-buttons button, .inspector-actions button { flex: 1; }
.inspector-actions { margin: 0; padding: 10px; }
.tb-btn.delete { border-color: var(--danger); color: var(--danger); }
.hint { font-size: 12px; color: var(--text-dim); }

/* === Guns page === */
a.tb-btn { text-decoration: none; }
#viewport.beside-panel { inset: 44px var(--panel-width) 0 0; }
.aim-dot { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px #000; pointer-events: none; }
.choices { display: flex; gap: 4px; }
.tb-check { display: flex; align-items: center; gap: 5px; margin-left: 6px; font-size: 12px; white-space: nowrap; }
.tb-check input { accent-color: var(--accent); }
.correct-head { display: flex; justify-content: space-between; align-items: center; }
.correct-head .inspector-section-title { margin: 0; }
.correct-row { display: grid; grid-template-columns: 62px 1fr 58px 16px; align-items: center; gap: 6px; margin-top: 5px; font-size: 12px; }
.correct-row span, .correct-row small { color: var(--text-dim); }
.correct-row input[type=range] { width: 100%; min-width: 0; accent-color: var(--accent); }
.correct-row input[type=number] { width: 100%; background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: 2px 4px; }

/* === Status Bar === */
#status {
  position: fixed; bottom: 6px; left: 50%; transform: translateX(-50%); z-index: 90;
  background: rgba(14,17,23,0.85); border: 1px solid var(--border);
  border-radius: 5px; padding: 4px 14px; font-size: 12px; color: var(--text-dim);
  backdrop-filter: blur(4px); white-space: nowrap; pointer-events: none;
}
#select-box { position: fixed; z-index: 50; border: 1px solid #4488ff; background: rgba(68,136,255,0.15); pointer-events: none; }
#loading-map {
  position: fixed; inset: 44px var(--panel-width) 0; z-index: 80; display: grid; place-items: center;
  background: rgba(14,17,23,0.6); font-size: 15px;
}
#toast {
  position: fixed; bottom: 42px; left: 50%; transform: translateX(-50%); z-index: 95; max-width: 480px;
  background: var(--panel); border: 1px solid var(--green); border-radius: 5px; padding: 8px 16px;
  opacity: 0; transition: opacity 150ms ease; pointer-events: none;
}
#toast.visible { opacity: 1; }
#toast.is-error { border-color: var(--danger); }

/* === Dialogs === */
dialog {
  margin: auto; padding: 0; width: min(520px, 90vw); color: var(--text);
  background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
}
dialog::backdrop { background: rgba(0,0,0,0.6); }
.modal { padding: 20px; }
.modal h2 { margin-bottom: 10px; font-size: 16px; }
.modal p { color: var(--text-dim); margin-bottom: 12px; }
.modal textarea {
  width: 100%; background: var(--bg); border: 1px solid var(--border);
  border-radius: 4px; padding: 8px; font: 12px/1.4 monospace; resize: vertical;
}
.field { display: grid; gap: 6px; margin-bottom: 14px; border: 0; }
.field legend { margin-bottom: 6px; }
.field input:not([type=radio]) { background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: 7px 9px; }
.field input[type=radio] { accent-color: var(--accent); margin-right: 4px; }
#export-text, #import-text { min-height: 240px; }
#ai-result { white-space: pre-line; max-height: 30vh; overflow-y: auto; }
/* Used by "npm run map -- picture". */
.is-picture body > :not(#viewport, #loading-map) { display: none; }
.modal-actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 12px; }
#check-list { max-height: 50vh; overflow-y: auto; }
.problem {
  display: block; width: 100%; padding: 8px; background: none; border: 0;
  border-top: 1px solid var(--border); text-align: left; cursor: pointer;
}
.problem:hover:enabled { background: var(--panel-hover); }
.problem:disabled { cursor: default; }
`
  document.head.appendChild(style)
}