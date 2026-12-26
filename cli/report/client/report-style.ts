import { LAYOUT_STYLE } from './styles/layout-style'
import { UI_STYLE } from './styles/ui-style'
import { FLOW_STYLE } from './styles/flow-style'
import { SIDE_PANEL_STYLE } from './styles/side-panel-style'
import { TEMPLATES_STYLE } from './styles/templates-style'
import { MISTAKES_STYLE } from './styles/mistakes-style'
import { HARNESS_ALL_STYLE } from './styles/harness-all-style'
import { SCORE_STYLE } from './styles/score-style'
import { RUNS_STYLE } from './styles/runs-style'
import { COST_STYLE } from './styles/cost-style'
import { JUDGE_STYLE } from './styles/judge-style'
import { FILES_STYLE } from './styles/files-style'
import { EVIDENCE_STYLE } from './styles/evidence-style'
import { OVERVIEW_FLOW_STYLE } from './styles/overview-flow-style'
import { TASKS_STYLE } from './styles/tasks-style'
import { TOKEN_EFFICIENCY_STYLE } from './styles/token-efficiency-style'

const BASE_STYLE = `
.tm-app { display: flex; flex-direction: column; min-height: 100vh; background: var(--page); color: var(--ink); font: 400 14px/1.45 "IBM Plex Sans", system-ui, sans-serif; }
.tm-top { display: flex; flex-direction: column; background: var(--page); position: relative; z-index: 20; }
.tm-top-brand { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 48px; padding: 8px max(var(--w-margin), calc((100% - var(--w-page)) / 2)) 4px; border-bottom: 1px solid var(--hairline); }
.tm-brand { display: flex; align-items: baseline; gap: 12px; min-width: 0; flex: 1 1 auto; }
.tm-brand h1 { margin: 0; font-size: 16px; font-weight: 700; color: var(--ink); white-space: nowrap; }
.tm-subtitle { font-size: 12.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 340px; }
.tm-nav-bar { display: flex; flex-direction: column; border-bottom: 1px solid var(--hairline); background: var(--page); }
.tm-tabs { display: flex; align-items: stretch; gap: 24px; padding: 0 max(var(--w-margin), calc((100% - var(--w-page)) / 2)); min-width: 0; overflow-x: auto; scrollbar-width: none; }
.tm-tab { position: relative; display: inline-flex; align-items: center; padding: 11px 0; font-size: 14px; font-weight: 500; color: var(--muted); text-decoration: none; white-space: nowrap; }
.tm-tab:hover { color: var(--ink); }
.tm-tab.active { color: var(--accent); font-weight: 700; }
.tm-tab.active::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--accent); }
.tm-hdr-controls { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; position: relative; }
.tm-hdr-btn { appearance: none; background: transparent; border: 0; color: var(--ink); font: 500 13px "IBM Plex Sans", system-ui, sans-serif; padding: 6px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.tm-hdr-btn:hover, .tm-hdr-btn[aria-expanded="true"] { background: var(--panel); color: var(--accent); }
.tm-hdr-btn:focus-visible, .tm-tab:focus-visible, .tm-section-link:focus-visible, .tm-btn-primary:focus-visible, .tm-btn-link:focus-visible, .tm-hover-trigger:focus-visible, .tm-back-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@keyframes tm-sec-open { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
.tm-sections { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; min-height: 40px; padding: 0 max(var(--w-margin), calc((100% - var(--w-page)) / 2)); border-top: 1px solid var(--hairline); background: var(--panel); position: relative; z-index: 15; }
.tm-sections.animate { animation: tm-sec-open 160ms ease-out; }
.tm-menu-anchor { position: relative; display: inline-flex; align-items: center; }
.tm-popover.tm-popover-left { left: 0; right: auto; top: calc(100% + 6px); }
.tm-section-links { display: flex; align-items: center; gap: 20px; flex: 0 1 auto; overflow-x: auto; scrollbar-width: none; }
.tm-section-link { position: relative; padding: 10px 0; font-size: 13px; color: var(--muted); text-decoration: none; white-space: nowrap; }
.tm-section-link:hover { color: var(--ink); }
.tm-section-link.active { color: var(--accent); font-weight: 700; }
.tm-section-link.active::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--accent); }
.tm-section-controls { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; border-left: 1px solid var(--hairline); padding-left: 14px; }
.tm-back-bar { margin: -8px 0 14px; }
.tm-back-link { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; font-weight: 500; color: var(--muted); text-decoration: none; }
.tm-back-link:hover { color: var(--accent); }
.tm-content { min-width: 0; padding: 24px var(--w-margin) 48px; max-width: calc(var(--w-page) + 2 * var(--w-margin)); width: 100%; margin: 0 auto; }
.tm-overlay { position: relative; height: 0; z-index: 40; }
.tm-popover { position: absolute; top: 4px; right: max(var(--w-margin), calc((100% - var(--w-page)) / 2)); width: min(420px, calc(100vw - 32px)); max-height: 70vh; overflow-y: auto; padding: 16px; background: var(--panel); border: 1px solid var(--hairline); border-radius: 10px; box-shadow: 0 10px 28px var(--shadow); color: var(--ink); }
.tm-popover.tm-popover-wide { width: min(560px, calc(100vw - 32px)); }
.tm-popover[hidden] { display: none; }
.tm-pop-title { font-size: 13px; font-weight: 700; margin: 0 0 10px; color: var(--ink); }
.tm-pop-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
.tm-pop-row:last-child { border-bottom: 0; }
.tm-pop-link { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 4px; color: var(--ink); text-decoration: none; border-bottom: 1px solid var(--hairline); font-size: 13px; cursor: pointer; background: transparent; border-left: 0; border-right: 0; border-top: 0; width: 100%; text-align: left; font-family: inherit; }
.tm-pop-link:hover { color: var(--accent); }
.tm-pop-note { margin: 10px 0 0; font-size: 12px; color: var(--muted); }
.tm-pop-input { width: 100%; padding: 7px 10px; font: inherit; font-size: 13px; background: var(--page); color: var(--ink); border: 1px solid var(--hairline); border-radius: 6px; margin-bottom: 10px; }
.tm-pop-tabs { display: flex; gap: 16px; border-bottom: 1px solid var(--hairline); margin-bottom: 10px; }
.tm-pop-tab { background: none; border: 0; padding: 6px 0; font: 500 13px "IBM Plex Sans", system-ui, sans-serif; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; }
.tm-pop-tab.active { color: var(--accent); font-weight: 700; border-bottom-color: var(--accent); }
.tm-btn-primary { appearance: none; display: inline-flex; align-items: center; justify-content: center; padding: 8px 16px; border: 0; border-radius: 6px; background: var(--accent); color: var(--page); font: 600 13px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; text-decoration: none; white-space: nowrap; }
.tm-btn-link { appearance: none; background: none; border: 0; padding: 0; color: var(--accent); font: 500 13px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; text-decoration: none; }
.tm-btn-subtle { appearance: none; background: transparent; border: 1px solid var(--hairline); color: var(--ink); padding: 5px 10px; border-radius: 6px; font: 500 12px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; }
.tm-btn-subtle.active { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.tm-dot { display: inline-block; width: 7px; height: 7px; border-radius: 999px; margin-right: 6px; background: var(--muted); vertical-align: middle; }
.tm-dot.good { background: var(--good); }
.tm-dot.warn { background: var(--warn); }
.tm-dot.bad { background: var(--bad); }
.tm-dot.accent { background: var(--accent); }
.tm-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 20px; padding: 10px 0; margin-bottom: 16px; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); background: transparent; font-size: 13px; color: var(--ink); }
.tm-banner.bad { border-bottom-color: var(--bad); color: var(--bad); }
.tm-banner.info { border-bottom-color: var(--hairline); }
.tm-banner.tm-banner-demo { padding: 8px 0; margin-bottom: 14px; }
.tm-banner-text { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; flex: 1 1 280px; }
.tm-banner-action { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; flex: 0 0 auto; }
.tm-banner-action .tm-cmd-box { margin: 0; padding: 4px 0; border-bottom: 1px solid var(--hairline); background: transparent; border-radius: 0; }
.tm-demo-btn { display: inline-flex; align-items: center; gap: 4px; color: var(--warn); font-weight: 600; }
.tm-demo-btn .tm-dot { margin-right: 2px; }
.tm-cmd-copy { flex: 0 0 auto; }
.tm-hover-wrap { position: relative; display: inline-block; }
.tm-hover-trigger { appearance: none; background: transparent; border: 0; border-bottom: 1px dotted var(--muted); padding: 0 2px; font: 500 12px "IBM Plex Sans", system-ui, sans-serif; color: var(--warn); cursor: help; }
.tm-hover-tip { position: absolute; left: 0; top: calc(100% + 6px); z-index: 60; width: 280px; padding: 10px 12px; background: var(--panel); border: 1px solid var(--hairline); border-radius: 8px; box-shadow: 0 8px 24px var(--shadow); color: var(--ink); font-size: 12px; line-height: 1.45; font-weight: 400; text-align: left; }
.tm-hover-tip[hidden] { display: none; }
.tm-hover-title { display: block; margin-bottom: 4px; font-weight: 700; }
.tm-hover-body { display: block; color: var(--muted); }
.tm-mono { font-family: "IBM Plex Mono", ui-monospace, monospace; }
.tm-cmd-box { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; background: var(--panel); border-bottom: 1px solid var(--hairline); margin: 6px 0; }
.tm-cmd-code { font: 400 12px/1.4 "IBM Plex Mono", ui-monospace, monospace; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; }
.tm-cmd-box { min-width: 0; }
.tm-page-h { margin: 0 0 4px; font-size: 21px; font-weight: 700; color: var(--ink); letter-spacing: -0.01em; }
.tm-page-sub { margin: 0 0 18px; font-size: 13px; color: var(--muted); }
.tm-divider { border: 0; border-top: 1px solid var(--hairline); margin: 20px 0; }
.tm-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tm-table th { text-align: left; padding: 8px 10px 8px 0; font-size: 12px; font-weight: 600; color: var(--muted); border-bottom: 1px solid var(--hairline); white-space: nowrap; }
.tm-table td { padding: 10px 10px 10px 0; border-bottom: 1px solid var(--hairline); vertical-align: top; }
.tm-table tr.selected td { background: var(--panel); }
.tm-kpi-row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); margin: 16px 0 8px; }
.tm-kpi { display: flex; flex-direction: column; gap: 2px; padding: 16px 16px 14px 0; margin-right: 16px; border-right: 1px solid var(--hairline); text-decoration: none; color: inherit; position: relative; }
.tm-kpi:last-child { border-right: 0; margin-right: 0; }
.tm-kpi-val { font: 700 28px/1.15 "IBM Plex Sans", system-ui, sans-serif; color: var(--ink); }
.tm-kpi-val.accent { color: var(--accent); }
.tm-kpi-lbl { font-size: 12px; color: var(--muted); }
.tm-kpi-trend { font-size: 12px; font-weight: 600; color: var(--muted); }
.tm-kpi-trend.good { color: var(--good); }
.tm-kpi-trend.bad { color: var(--bad); }
.tm-kpi-chev { position: absolute; right: 14px; top: 20px; color: var(--muted); font-size: 18px; }
.tm-grid-2 { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); gap: 36px; align-items: start; }
.tm-grid-5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 20px; }
.tm-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
.tm-bar-track { height: 6px; background: var(--hairline); border-radius: 3px; overflow: hidden; }
.tm-bar-fill { height: 100%; background: var(--accent); }
.tm-bar-fill.bad { background: var(--bad); }
.tm-bar-fill.good { background: var(--good); }
.tm-bar-fill.warn { background: var(--warn); }
.tm-muted { color: var(--muted); }
.tm-good { color: var(--good); }
.tm-bad { color: var(--bad); }
.tm-warn { color: var(--warn); }
.tm-placeholder { padding: 32px 0; color: var(--muted); font-size: 14px; }
.tm-empty-note { color: var(--muted); font-size: 13px; padding: 12px 0; }
.sessions-list { max-height: 45vh; overflow-y: auto; }
.sessions-row { display: flex; align-items: center; gap: 8px; padding: 6px 4px; font-size: 13px; border-bottom: 1px solid var(--hairline); }
.sessions-group { padding: 8px 4px 4px; font-size: 12px; font-weight: 700; color: var(--muted); }
.sessions-meta { margin-left: auto; font-size: 11px; color: var(--muted); white-space: nowrap; }
.tm-pill-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 16px; }
.tm-details { border-bottom: 1px solid var(--hairline); padding: 8px 0; }
.tm-details summary { cursor: pointer; font-weight: 600; font-size: 13px; color: var(--ink); }
/* Overview alignment & radar equity */
.tm-overview-split { grid-template-columns: minmax(0, 1.35fr) minmax(300px, 1fr); gap: 32px; }
.tm-attn-row { display: grid; grid-template-columns: 196px minmax(0, 1fr) auto 58px; gap: 14px; align-items: baseline; padding: 13px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
.tm-attn-tag { font-weight: 600; display: flex; align-items: baseline; gap: 2px; min-width: 0; }
.tm-attn-detail { min-width: 0; color: var(--ink); }
.tm-attn-stat { font-size: 12px; white-space: nowrap; }
.tm-attn-action { font-weight: 600; white-space: nowrap; text-align: right; }
.tm-overview-radar { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.tm-overview-radar-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 4px; }
.tm-subtabs { display: flex; align-items: center; gap: 20px; border-bottom: 1px solid var(--hairline); margin-bottom: 16px; }
.tm-subtab { appearance: none; background: transparent; border: 0; border-bottom: 2px solid transparent; padding: 10px 0; font: 500 13px "IBM Plex Sans", system-ui, sans-serif; color: var(--muted); cursor: pointer; }
.tm-subtab.active { color: var(--accent); font-weight: 700; border-bottom-color: var(--accent); }
/* Work > Paths (board 09) */
.tm-work-paths { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
/* on a narrow screen the paths table scrolls inside its own area, never the page */
@media (max-width: 900px) { .tm-paths-table { display: block; overflow-x: auto; max-width: 100%; } }
.tm-paths-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; padding: 8px 0 14px; border-bottom: 1px solid var(--hairline); }
.tm-paths-toggle { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.tm-paths-caption { font-size: 12px; color: var(--muted); margin-left: 6px; }
.tm-paths-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; font-size: 13px; color: var(--ink); }
.tm-paths-legend-item { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
.tm-paths-table th, .tm-paths-table td { padding: 14px 16px 14px 0; }
.tm-paths-table th:last-child, .tm-paths-table td:last-child { padding-right: 0; }
.tm-path-cell { min-width: 260px; max-width: 440px; }
.tm-path-label { font-weight: 600; color: var(--ink); margin-bottom: 4px; line-height: 1.4; }
.tm-path-examples { margin-top: 2px; }
.tm-path-examples summary { cursor: pointer; font-size: 12px; color: var(--muted); list-style: none; }
.tm-path-examples summary::-webkit-details-marker { display: none; }
.tm-path-task-list { margin: 8px 0 0; padding-left: 16px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.tm-ending-wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; min-width: 240px; }
.tm-ending-bar { display: flex; align-items: stretch; gap: 2px; width: 180px; height: 10px; border-radius: 2px; overflow: hidden; background: var(--hairline); flex: 0 0 auto; }
.tm-ending-part { display: block; height: 100%; min-width: 3px; }
.tm-ending-part.corrected { background: var(--bad); }
.tm-ending-part.failing { background: var(--warn); }
.tm-ending-part.committed { background: var(--good); }
.tm-ending-part.none { background: var(--node-stroke); }
.tm-paths-oneoff { margin-top: 6px; }
.tm-paths-footer { margin: 8px 0 0; font-size: 12px; }
/* Work > Helpers (board 10) */
.tm-work-helpers { display: flex; flex-direction: column; gap: 16px; }
.tm-agent-table th, .tm-agent-table td { padding: 12px 14px 12px 0; vertical-align: middle; }
.tm-agent-row { cursor: pointer; }
.tm-agent-row:hover td { background: var(--panel); }
.tm-agent-axis-head { text-align: right; font-size: 11px; color: var(--muted); min-width: 180px; }
.tm-agent-timeline-cell { min-width: 180px; padding-right: 0 !important; }
.tm-agent-track { position: relative; display: block; width: 100%; height: 10px; border-radius: 3px; background: var(--hairline); overflow: hidden; }
.tm-agent-bar { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
.tm-agent-detail { padding: 18px 0 0; border-top: 1px solid var(--hairline); display: flex; flex-direction: column; gap: 8px; }
.tm-agent-detail-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 12px; }
.tm-agent-detail-stats { font-size: 13px; color: var(--ink); }
/* Work > Event detail (board 11) & Step drawer (board 12) */
.tm-event-split { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(300px, 1fr); gap: 32px; align-items: start; }
.tm-event-trace { display: flex; flex-direction: column; gap: 8px; }
.tm-event-trace-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.tm-trace-list { display: flex; flex-direction: column; border-top: 1px solid var(--hairline); }
.tm-trace-row { display: grid; grid-template-columns: 66px 10px 150px minmax(0, 1fr) 52px; gap: 10px; padding: 8px 6px; overflow-wrap: anywhere; border-bottom: 1px solid var(--hairline); font-size: 12px; color: var(--ink); text-decoration: none; }
.tm-trace-row:hover, .tm-trace-row.selected { background: var(--panel); }
.tm-event-drawer, .tm-step-drawer { background: transparent; border-left: 1px solid var(--hairline); padding: 4px 0 4px 24px; display: flex; flex-direction: column; gap: 12px; }
.tm-event-drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.tm-event-kv { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 6px 12px; padding: 8px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
.tm-event-k { color: var(--muted); }
.tm-event-v { color: var(--ink); word-break: break-word; }
.tm-event-nav { display: flex; gap: 14px; }
/* Work > Flow: embedded full state graph */
.tm-full-graph { display: flex; flex-direction: column; gap: 14px; }
.tm-full-graph-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 20px; padding-bottom: 10px; border-bottom: 1px solid var(--hairline); }
.tm-full-graph-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.tm-full-graph-group { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
.tm-full-graph-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(260px, 320px); gap: 24px; align-items: start; }
.tm-full-graph-canvas { min-width: 0; height: 540px; max-height: 68vh; overflow: auto; background: var(--page); padding: 8px 0; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); }
.tm-full-graph-canvas .graph-svg { display: block; max-width: 100%; max-height: 490px; width: auto; height: auto; margin: 0 auto; }
.tm-full-graph-canvas .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; margin-top: 10px; font-size: 12px; color: var(--muted); }
.tm-full-graph-node-panel { background: transparent; border-left: 1px solid var(--hairline); padding: 4px 0 4px 20px; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.tm-full-graph-side-tabs { display: flex; gap: 16px; border-bottom: 1px solid var(--hairline); margin-bottom: 4px; }
.tm-full-graph-scroll-box { max-height: 420px; overflow-y: auto; padding-right: 4px; }
.tm-side-subhead { margin: 0 0 6px; font-size: 12px; font-weight: 700; color: var(--ink); }
.tm-side-list-row { display: flex; justify-content: space-between; gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--hairline); font-size: 12px; }
.tm-full-graph-canvas[data-zoomed="true"] .graph-svg { margin: 0; max-width: none; max-height: none; }
.tm-zoom-group { gap: 4px; }
.tm-zoom-label { display: inline-block; min-width: 40px; text-align: center; font-size: 12px; }
.tm-score-mode-hint { font-size: 11px; color: var(--muted); max-width: 280px; line-height: 1.35; }
.tm-sticky-panel { position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; }
/* Score (Penpot board 04) */
.tm-score-layout { display: grid; grid-template-columns: minmax(230px, 260px) minmax(0, 1.45fr) minmax(260px, 310px); gap: 32px; align-items: start; }
.tm-score-summary { display: flex; flex-direction: column; align-items: stretch; gap: 6px; min-width: 0; }
.tm-score-heading { margin: 0 0 2px; font-size: 14px; font-weight: 700; color: var(--ink); }
.tm-score-hero { display: flex; align-items: baseline; gap: 10px; margin: 2px 0 0; }
.tm-score-big { font: 700 48px/1 "IBM Plex Sans", system-ui, sans-serif; color: var(--accent); letter-spacing: -0.02em; }
.tm-score-grade { font: 700 24px/1 "IBM Plex Sans", system-ui, sans-serif; color: var(--ink); }
.tm-score-grade-lbl { font-size: 12px; color: var(--muted); }
.tm-score-meta { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
.tm-grade-scale { display: flex; flex-direction: column; gap: 3px; margin: 4px 0 2px; }
.tm-grade-track { position: relative; display: flex; width: 100%; height: 6px; border-radius: 3px; background: var(--hairline); overflow: visible; }
.tm-grade-seg { display: block; height: 100%; border-right: 1px solid var(--page); }
.tm-grade-seg:first-child { border-radius: 3px 0 0 3px; }
.tm-grade-seg:last-of-type { border-right: 0; border-radius: 0 3px 3px 0; }
.tm-grade-seg.e, .tm-grade-seg.d { background: var(--bad-fill); }
.tm-grade-seg.c { background: var(--node-fill); }
.tm-grade-seg.b, .tm-grade-seg.a { background: var(--asagi); opacity: 0.45; }
.tm-grade-usual { position: absolute; top: -2px; bottom: -2px; width: 1.5px; background: var(--muted); transform: translateX(-50%); }
.tm-grade-marker { position: absolute; top: 50%; width: 10px; height: 10px; border-radius: 999px; border: 2px solid var(--page); transform: translate(-50%, -50%); background: var(--accent); }
.tm-grade-marker.good { background: var(--good); }
.tm-grade-marker.warn { background: var(--warn); }
.tm-grade-marker.bad { background: var(--bad); }
.tm-grade-ticks > span { position: absolute; top: 0; white-space: nowrap; }
.tm-grade-ticks { position: relative; height: 14px; font-size: 10px; color: var(--muted); font-family: "IBM Plex Mono", ui-monospace, monospace; }
.tm-score-tier { display: block; line-height: 1.4; padding: 6px 0; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); margin: 4px 0 0; }
.tm-score-delta { margin: 0 0 4px; font-size: 12.5px; font-weight: 600; }
.tm-score-note { margin: 0; font-size: 12px; color: var(--muted); line-height: 1.4; }
.tm-score-flag { display: flex; align-items: center; gap: 4px; padding: 2px 0; font-size: 12px; }
.tm-score-scope-tabs { display: flex; gap: 16px; border-bottom: 1px solid var(--hairline); margin-top: 10px; }
.tm-score-list-caption { font-size: 11px; color: var(--muted); padding-top: 6px; }
.tm-score-scope-list { display: flex; flex-direction: column; min-height: 116px; max-height: 184px; overflow-y: auto; border-bottom: 1px solid var(--hairline); padding-right: 2px; }
.tm-score-scope-row { appearance: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 7px 2px; border: 0; border-bottom: 1px solid var(--hairline); background: transparent; color: var(--ink); font: 400 13px "IBM Plex Sans", system-ui, sans-serif; text-align: left; cursor: pointer; }
.tm-score-scope-row:last-child { border-bottom: 0; }
.tm-score-scope-row:hover { color: var(--accent); }
.tm-score-scope-row.active { color: var(--accent); font-weight: 600; }
.tm-score-scope-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.tm-score-export { margin: 8px 0 4px; font-size: 12px; color: var(--muted); }
.tm-score-behind { margin-top: 4px; }
.tm-score-behind summary { font-size: 12.5px; color: var(--muted); }
.tm-score-method-link { margin: 6px 0 0; font-size: 12.5px; }
.tm-score-radar { display: flex; flex-direction: column; gap: 8px; min-width: 0; border-left: 1px solid var(--hairline); border-right: 1px solid var(--hairline); padding: 0 24px; }
.tm-score-center-bar { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px 16px; border-bottom: 1px solid var(--hairline); padding-bottom: 8px; }
.tm-score-mode-wrap { display: flex; flex-direction: column; gap: 4px; }
.tm-score-mode-select { padding: 5px 8px; font: 600 12.5px "IBM Plex Sans", system-ui, sans-serif; background: var(--page); color: var(--ink); border: 1px solid var(--hairline); border-radius: 6px; }
.tm-score-view-tabs { display: flex; gap: 18px; }
.tm-score-radar-wrap { display: flex; justify-content: center; padding: 6px 0 2px; }
.tm-score-legend { margin: 0; text-align: center; font-size: 12px; color: var(--muted); }
.tm-score-hover-readout { margin: 0; text-align: center; font-size: 12px; color: var(--ink); min-height: 18px; }
.tm-score-table-details { margin-top: 4px; }
.tm-score-table-details summary { font-size: 12.5px; color: var(--accent); }
.tm-score-axes-list { display: flex; flex-direction: column; margin-top: 8px; border-top: 1px solid var(--hairline); }
.tm-score-axis-row { appearance: none; display: grid; grid-template-columns: 110px 64px minmax(0, 1fr); gap: 8px; align-items: center; padding: 7px 2px; border: 0; border-bottom: 1px solid var(--hairline); background: transparent; color: var(--ink); font: 400 12.5px "IBM Plex Sans", system-ui, sans-serif; text-align: left; cursor: pointer; }
.tm-score-axis-row:hover, .tm-score-axis-row.active { color: var(--accent); font-weight: 600; }
.tm-score-caption { margin: 6px 0 0; text-align: center; font-size: 12px; color: var(--muted); }
.tm-score-inline-bench { display: flex; flex-direction: column; gap: 12px; padding: 8px 0; }
.tm-score-inline-bench-foot { margin: 0; font-size: 12.5px; }
.tm-bench-result + .tm-bench-result { margin-top: 6px; }
.tm-bench-guide { display: flex; flex-direction: column; gap: 8px; }
.tm-bench-step { display: flex; flex-direction: column; gap: 2px; }
.tm-bench-step-head { display: flex; align-items: baseline; gap: 8px; font-size: 13px; color: var(--ink); }
.tm-score-detail { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.tm-score-detail-h { margin: 0; font-size: 18px; font-weight: 700; color: var(--ink); display: flex; align-items: center; gap: 4px; }
.tm-score-axis-desc { margin: 0; font-size: 13px; color: var(--ink); line-height: 1.45; }
.tm-score-causes { display: flex; flex-direction: column; border-top: 1px solid var(--hairline); margin-top: 2px; }
.tm-score-why-link { margin: 2px 0 0; font-size: 13px; }
.tm-score-source-details { margin-top: 2px; }
.tm-score-source-details summary { font-size: 12.5px; color: var(--muted); }
.tm-score-divider { margin: 8px 0 4px; }
.tm-score-others { display: flex; flex-direction: column; border-top: 1px solid var(--hairline); }
/* Problems, Compare, First-run shared layout helpers */
.tm-findings-layout { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(260px, 1fr); gap: 28px; align-items: start; }
.tm-files-layout { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(280px, 340px); gap: 28px; align-items: start; }
.tm-files-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px 18px; }
.tm-files-header .tm-page-sub { margin-bottom: 6px; }
.tm-files-header .tm-pill-row { margin: 0; }
.tm-files-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 10px 0 8px; }
.tm-files-kpis .tm-kpi { padding: 10px 12px 10px 0; }
.tm-files-kpis .tm-kpi-val { font-size: 22px; }
.tm-file-breakdown { border-left: 1px solid var(--hairline); padding: 0 0 0 22px; }
.tm-findings-side { display: flex; flex-direction: column; gap: 12px; }
.tm-signal-row { display: flex; flex-direction: column; align-items: stretch; gap: 4px; padding: 8px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
.tm-signal-row .tm-pop-row { width: 100%; border-bottom: 0; padding: 0; display: grid; grid-template-columns: minmax(120px, 1.3fr) minmax(48px, 1fr) auto auto; gap: 10px; align-items: center; }
.tm-rule-row { display: grid; grid-template-columns: minmax(0, 1fr) 240px 150px 110px; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
@media (max-width: 720px) { .tm-rule-row { grid-template-columns: minmax(0, 1fr) 120px; } }
.tm-guard-row td { padding: 12px 14px 12px 0; vertical-align: top; }
.tm-guard-row td:last-child { padding-right: 0; }
.tm-guard-row .tm-pill-row { margin: 0; }
.tm-signal-track, .tm-rule-track { flex: 1 1 auto; height: 6px; background: var(--hairline); border-radius: 3px; overflow: hidden; }
.tm-why-chain { display: flex; flex-direction: column; gap: 0; padding: 4px 0; border-top: 1px solid var(--hairline); }
.tm-why-step { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 16px; padding: 10px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
.tm-why-step-last { font-weight: 600; color: var(--ink); }
.tm-fix-item { padding: 12px 0; border-bottom: 1px solid var(--hairline); display: flex; flex-direction: column; gap: 6px; }
.tm-fix-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.tm-fix-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.tm-compare-controls, .tm-compare-selectors { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 18px; margin: 12px 0; }
.tm-compare-stats { display: flex; flex-wrap: wrap; gap: 24px; padding: 12px 0; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); }
.tm-mirror-row { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--hairline); }
.tm-first-run { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(260px, 1fr); gap: 36px; align-items: start; }
.tm-first-steps { display: flex; flex-direction: column; gap: 12px; margin: 12px 0; }
.tm-first-step { display: flex; align-items: baseline; gap: 12px; }
.tm-first-step-num { font-weight: 700; color: var(--accent); font-family: "IBM Plex Mono", ui-monospace, monospace; }
.tm-first-cmd-item { display: flex; flex-direction: column; gap: 4px; margin: 10px 0; }
.tm-first-preview { display: flex; flex-direction: column; gap: 8px; }
@media (max-width: 1120px) {
  .tm-score-layout { grid-template-columns: 1fr; }
  .tm-score-radar { border-left: 0; border-right: 0; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); padding: 18px 0; }
}
@media (max-width: 960px) {
  .tm-event-split, .tm-full-graph-layout, .tm-findings-layout, .tm-files-layout, .tm-first-run, .tm-overview-split { grid-template-columns: 1fr; }
  .tm-trace-row { grid-template-columns: 62px 10px 110px minmax(0, 1fr) 48px; gap: 8px; }
  .tm-attn-row { grid-template-columns: 1fr auto; }
  .tm-file-breakdown { border-left: 0; border-top: 1px solid var(--hairline); padding: 14px 0 0; }
  .tm-sticky-panel { position: static; max-height: none; overflow: visible; }
}
@media (max-width: 960px) {
  .tm-top-brand, .tm-tabs, .tm-sections, .tm-content { padding-left: 16px; padding-right: 16px; }
  .tm-section-controls { border-left: 0; padding-left: 0; }
  .tm-kpi-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tm-kpi { border-right: 0; border-bottom: 1px solid var(--hairline); }
  .tm-grid-2, .tm-grid-3, .tm-grid-5 { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  * { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
}
${SIDE_PANEL_STYLE}${TEMPLATES_STYLE}${MISTAKES_STYLE}${FLOW_STYLE}`

export const REPORT_STYLE = [LAYOUT_STYLE, BASE_STYLE, UI_STYLE, SCORE_STYLE, RUNS_STYLE, COST_STYLE, JUDGE_STYLE, FILES_STYLE, EVIDENCE_STYLE, OVERVIEW_FLOW_STYLE, HARNESS_ALL_STYLE, TASKS_STYLE, TOKEN_EFFICIENCY_STYLE].join('\n')
