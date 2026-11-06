// Entry for the vendored dagre bundle (built with the project's esbuild, see render.mjs).
import { layout } from 'dagre-d3-es/src/dagre/index.js';
import { Graph } from 'dagre-d3-es/src/graphlib/index.js';
window.dagre = { layout, Graph };
