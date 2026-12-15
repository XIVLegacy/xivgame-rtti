/** Diagram rules, shared by the page and by exported SVG files. */
export const DIAGRAM_CSS = `
.dg { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.dg text { fill: var(--ink); font-size: 12px; }
.dg .box { fill: var(--node); stroke: var(--node-line); stroke-width: 1.2; }
.dg .head { fill: var(--node-head); }
.dg .node { cursor: pointer; outline: none; }
.dg .node:hover .box, .dg .node:focus-visible .box { stroke: var(--accent); stroke-width: 2.2; }
.dg .focus .box { stroke: var(--accent); stroke-width: 2.4; }
.dg .focus .head { fill: var(--accent-soft); }
.dg .external .box { stroke-dasharray: 4 3; }
.dg .name { font-weight: 700; }
.dg .abstract .name { font-style: italic; }
.dg text.dim { fill: var(--dim); font-size: 10px; }
.dg text.member { font-size: 10px; }
.dg .sep { stroke: var(--node-line); }
.dg .edge { fill: none; stroke: var(--edge); stroke-width: 1.3; }
.dg .edge.dependency, .dg .edge.bind { stroke-dasharray: 6 4; }
.dg .edge.extra { stroke: var(--accent-2); }
.dg text.edge-label { fill: var(--dim); font-size: 10px; paint-order: stroke; stroke: var(--canvas); stroke-width: 4px; }
.dg .tri { fill: var(--canvas); stroke: var(--edge); stroke-width: 1.2; }
.dg .open { fill: none; stroke: var(--edge); stroke-width: 1.4; }
.dg .params { fill: var(--canvas); stroke: var(--node-line); stroke-dasharray: 4 3; }
.dg .btn { cursor: pointer; outline: none; }
.dg .btn rect { fill: var(--canvas); stroke: var(--node-line); }
.dg .btn:hover rect, .dg .btn:focus-visible rect { stroke: var(--accent); stroke-width: 2; }
.dg .btn text { font-size: 10px; fill: var(--accent); font-weight: 700; }
`
