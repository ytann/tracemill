/** Score › Token efficiency (board 12): one stream of all output, then a line for each feature. No boxes; numbers regular weight.
 * --te-tan is the neutral tan leaning to the muted ink: the plain token all but disappears on the page. */
export const TOKEN_EFFICIENCY_STYLE = `
.tm-content:has(.tm-te) { padding-bottom: 20px; }
.tm-te { --te-tan: color-mix(in srgb, var(--node-outline) 72%, var(--muted)); --te-side: 250px; --te-h: clamp(130px, calc(100vh - var(--hdr-h) - 592px), 250px); }
.tm-te .tm-page-top { margin-bottom: 14px; }
.tm-te-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 24px; margin-bottom: 8px; padding-right: calc(var(--te-side) + 20px); }
.tm-te-all { margin: 0; font-size: var(--fs-body); color: var(--ink); }
.tm-te-all-note, .tm-te-readout, .tm-te-note { font-size: var(--fs-label); color: var(--muted); }
.tm-te-stream[data-on] .tm-te-readout { color: var(--ink); }
.tm-te-plot { display: grid; grid-template-columns: minmax(0, 1fr) var(--te-side); gap: 0 20px; }
.tm-te-flow { min-width: 0; }
.tm-te-svg { display: block; width: 100%; height: calc(var(--te-h) * var(--tall, 1)); }
.tm-te-band { cursor: pointer; transition: opacity 120ms ease-out; }
.tm-te-band.reached { fill: var(--good); }
.tm-te-band.unproven { fill: var(--te-tan); }
.tm-te-band.wasted { fill: var(--bad); }
.tm-te-stream[data-on] .tm-te-band:not([data-lit]) { opacity: 0.35; }
.tm-te-side { position: relative; min-width: 0; min-height: var(--te-h); }
.tm-te-below { display: grid; align-items: start; margin-top: 6px; }
.tm-te-label { appearance: none; display: grid; justify-items: start; gap: 2px; min-width: 0; padding: 0 8px 0 0; background: none; border: 0; font: inherit; color: var(--ink); text-align: left; cursor: pointer; }
/* each label beside the middle of its band, kept inside the stream and off the other one: 70 and 46 are their heights */
.tm-te-side > .tm-te-label { position: absolute; left: 0; right: 0; top: clamp(0px, calc(var(--te-h) * var(--mid) - 35px), calc(var(--te-h) - 70px)); }
.tm-te-side > .tm-te-label.unproven { top: clamp(0px, calc(var(--te-h) * var(--mid) - 23px), calc(var(--te-h) - 46px)); }
.tm-te-side.both { --top: clamp(0px, calc(var(--te-h) * var(--first) - 35px), calc(var(--te-h) - 124px)); }
.tm-te-side.both > .tm-te-label.reached { top: var(--top); }
.tm-te-side.both > .tm-te-label.unproven { top: max(calc(var(--top) + 78px), min(calc(var(--te-h) * var(--mid) - 23px), calc(var(--te-h) - 46px))); }
.tm-te-pct { font-size: 22px; font-weight: 400; line-height: 1.15; }
.tm-te-word { font-size: var(--fs-label); line-height: 1.35; overflow-wrap: anywhere; }
.tm-te-pct { white-space: nowrap; }
.tm-te-label.reached .tm-te-pct { font-size: 40px; color: var(--good); }
.tm-te-label.reached .tm-te-word { font-size: var(--fs-body); }
.tm-te-label.wasted .tm-te-pct { color: var(--bad); }
.tm-te-label:hover .tm-te-word, .tm-te-stream[data-on] .tm-te-label:focus .tm-te-word { text-decoration: underline dotted var(--accent); text-underline-offset: 4px; }
.tm-te-label:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.tm-te-stream.in .tm-te-svg { animation: tm-te-draw 1200ms cubic-bezier(0.4, 0, 0.3, 1) both; }
.tm-te-stream.in .tm-te-below > .tm-te-label { animation: tm-te-label 240ms ease-out calc(1200ms * var(--at, 1)) backwards; }
.tm-te-stream.in .tm-te-side > .tm-te-label { animation: tm-te-label 240ms ease-out 1080ms backwards; }
@keyframes tm-te-draw { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
@keyframes tm-te-label { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .tm-te-stream.in .tm-te-svg, .tm-te-stream.in .tm-te-label { animation: none !important; } }

.tm-te-goals { margin-top: 16px; }
.tm-te-goals > p { margin: 0; }
.tm-te-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
.tm-te-table thead th { padding: 6px 16px 6px 0; font-size: var(--fs-label); font-weight: 400; text-align: left; color: var(--muted); border-bottom: 1px solid var(--hairline); vertical-align: bottom; }
.tm-te-table tbody th, .tm-te-table td { padding: 7px 16px 7px 0; font-size: var(--fs-body); font-weight: 400; text-align: left; border-bottom: 1px solid var(--hairline); vertical-align: middle; }
.tm-te-table .c-name { width: 32%; } .tm-te-table .c-proof { width: 11%; } .tm-te-table .c-bar { width: 20%; }
.tm-te-table .c-share { width: 11%; } .tm-te-table .c-output { width: 8%; } .tm-te-table .c-waste { width: 18%; padding-right: 0; }
.tm-te-table td.c-share, .tm-te-table td.c-output { font-variant-numeric: tabular-nums; }
.tm-te-table .c-waste .tm-hint { left: auto; right: 0; }
.tm-te-table td.none { color: var(--muted); }
.tm-te-namecell { display: flex; align-items: baseline; gap: 12px; }
.tm-te-name { appearance: none; min-width: 0; padding: 0; background: none; border: 0; cursor: pointer; text-align: left; color: var(--accent); font: 400 14px/1.4 "IBM Plex Mono", ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-te-name.rest { font: 400 var(--fs-body)/1.4 "IBM Plex Sans", system-ui, sans-serif; }
.tm-te-name:focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; }
.tm-te-row:hover .tm-te-name { text-decoration: underline; text-underline-offset: 3px; }
.tm-te-row > td:nth-child(n+3) { cursor: pointer; }
.tm-te-date { flex: 0 0 auto; font-size: var(--fs-label); color: var(--muted); white-space: nowrap; }
.tm-te-bar { display: flex; height: 8px; background: var(--track); }
.tm-te-bar > span { flex: 0 0 auto; min-width: 2px; }
.tm-te-bar .reached { background: var(--good); } .tm-te-bar .unproven { background: var(--te-tan); }
.tm-te-goals > .tm-te-more { display: flex; gap: 20px; align-items: baseline; margin-top: 10px; }
.tm-te .tm-panel-more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tm-te-foot { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 24px; margin-top: 12px; }
.tm-te-foot .tm-te-note { margin-left: auto; }

.tm-te-panel > p + p { margin-top: 10px; }
.tm-side-panel-body .tm-te-line { display: grid; grid-template-columns: minmax(0, 1fr) max-content; gap: 16px; padding: 7px 0; border-bottom: 1px solid var(--hairline); font-weight: 400; color: var(--ink); }
.tm-te-line-name { font: 400 var(--fs-mono)/1.45 "IBM Plex Mono", ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
a.tm-te-line .tm-te-line-name { color: var(--accent); }
a.tm-te-line:hover .tm-te-line-name { text-decoration: underline; }
.tm-te-line-n { font-size: var(--fs-label); color: var(--muted); }
.tm-te-step { padding: 10px 0; border-bottom: 1px solid var(--hairline); }
.tm-side-panel-body .tm-te-step .tm-te-line { padding: 0; border: 0; }
.tm-side-panel-body .tm-te-step a { font-weight: 400; font-size: var(--fs-label); }
.tm-side-panel-body .tm-te-why { margin-top: 3px; font-size: var(--fs-label); color: var(--ink); }
.tm-side-panel-body .tm-te-sum { margin: 4px 0; font-size: var(--fs-label); }
.tm-side-panel-body .tm-te-plain { color: var(--ink); }
.tm-side-panel-body .tm-te-split { grid-template-columns: 76px minmax(0, 1fr) max-content; font-size: var(--fs-body); }
.tm-te-task { display: grid; grid-template-columns: minmax(0, 1fr) max-content; gap: 16px; align-items: baseline; padding: 7px 0; border-bottom: 1px solid var(--hairline); }
.tm-te-task-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body); }
.tm-te-task code { font: 400 var(--fs-mono)/1.45 "IBM Plex Mono", ui-monospace, monospace; color: var(--muted); }
.tm-side-panel-body .tm-te-open { margin-top: 10px; }
.tm-te-wide { margin: -6px 0 12px; font-size: var(--fs-label); color: var(--muted); }
.tm-te-wide p { margin: 0; max-width: 1100px; }
.tm-te-wide .tm-judge-cmd { padding: 2px 0 0; } .tm-te-wide .tm-judge-cmd code { flex: 0 1 auto; }
.tm-te-terms { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 6px 16px; margin: 10px 0 12px; font-size: var(--fs-body); }
.tm-te-terms dt { color: var(--ink); } .tm-te-terms dd { margin: 0; color: var(--muted); }
.tm-te-aside { padding: 14px 0 8px; border-bottom: 1px solid var(--hairline); }
.tm-side-panel-body .tm-te-aside-name { color: var(--ink); }
@media (max-width: 1100px) {
  .tm-te { --te-side: 180px; }
  .tm-te-label.reached .tm-te-word { font-size: var(--fs-label); }
  .tm-te-label.reached .tm-te-pct.long { font-size: 30px; }
  .tm-te-label.wasted .tm-te-pct.long { font-size: 18px; line-height: 25px; }
  .tm-te-table .c-name { width: 28%; } .tm-te-table .c-proof { width: 13%; } .tm-te-table .c-bar { width: 15%; }
  .tm-te-namecell { flex-wrap: wrap; gap: 0 12px; } .tm-te-name { max-width: 100%; }
  .tm-te-table .c-share { width: 14%; } .tm-te-table .c-output { width: 9%; } .tm-te-table .c-waste { width: 21%; }
}
`
