// js/tools.js
import { state, emit, snapshot } from './state.js';
import { canvas, contentLayer, screenToWorld, createShape, ensureContentLayer } from './canvas.js';

const NS = 'http://www.w3.org/2000/svg';

let draft = null;          // in-progress shape
let draftStart = null;     // world coords
let freehandPoints = [];   // for freehand / path points
let nodeHandles = [];      // node-edit handles
let dragState = null;      // selecting/moving

// ---- Selection helpers ----
export function clearSelection() {
  document.querySelectorAll('.sel-outline, .sel-handle, .node-handle').forEach(n => n.remove());
  state.selection = null;
  state.nodes = [];
  updateSheet();
}

export function selectElement(el) {
  clearSelection();
  if (!el) return;
  state.selection = el;
  drawSelectionBox(el);
  updateSheet();
}

function drawSelectionBox(el) {
  if (!el || !el.getBBox) return;
  const bbox = el.getBBox();
  const outline = createShape('rect', {
    class: 'sel-outline',
    x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height,
  });
  contentLayer().appendChild(outline);

  const handles = [
    [bbox.x, bbox.y],
    [bbox.x + bbox.width, bbox.y],
    [bbox.x, bbox.y + bbox.height],
    [bbox.x + bbox.width, bbox.y + bbox.height],
  ];
  for (const [hx, hy] of handles) {
    const h = createShape('circle', {
      class: 'sel-handle', cx: hx, cy: hy, r: 6,
      'data-handle': 'resize',
    });
    h.dataset.hx = hx;
    h.dataset.hy = hy;
    h.addEventListener('pointerdown', startResize);
    contentLayer().appendChild(h);
  }
}

function startResize(e) {
  e.stopPropagation();
  const rect = canvas.getBoundingClientRect();
  const start = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  const el = state.selection;
  if (!el) return;
  const corner = { x: parseFloat(e.target.dataset.hx), y: parseFloat(e.target.dataset.hy) };

  const onMove = (ev) => {
    const p = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    const sx = (p.x - corner.x) / (start.x - corner.x || 1) || 1;
    const sy = (p.y - corner.y) / (start.y - corner.y || 1) || 1;
    el.setAttribute('transform',
      `translate(${corner.x} ${corner.y}) scale(${sx} ${sy}) translate(${-corner.x} ${-corner.y})`);
    clearSelection();
    selectElement(el);
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    snapshot(serialize);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

// ---- Sheet binding (ui.js supplies the updater) ----
let sheetUpdate = () => {};
export function setSheetUpdater(fn) { sheetUpdate = fn; }
function updateSheet() { sheetUpdate(state.selection); }

// ---- Tool event handling ----
canvas.addEventListener('edit:down', onDown);
canvas.addEventListener('edit:move', onMove);
canvas.addEventListener('edit:up', onUp);

function onDown(e) {
  if (!e.detail) return;
  const p = screenToWorld(e.detail.x, e.detail.y);
  const tool = state.tool;

  if (tool === 'select') {
    const rect = canvas.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + e.detail.x, rect.top + e.detail.y);
    if (hit && hit.closest('#content') &&
        hit.tagName !== 'svg' && hit.tagName !== 'g' &&
        !hit.classList.contains('sel-handle')) {
      selectElement(hit);
      const start = { x: e.detail.screen.x, y: e.detail.screen.y };
      const initial = hit.getAttribute('transform') || '';
      dragState = { el: hit, start, initial };
    } else {
      clearSelection();
    }
    return;
  }

  if (tool === 'node') {
    const rect = canvas.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + e.detail.x, rect.top + e.detail.y);
    if (hit && hit.tagName === 'path' && hit.closest('#content')) {
      enterNodeMode(hit);
    }
    return;
  }

  draftStart = p;

  if (tool === 'rect') {
    draft = createShape('rect', {
      x: p.x, y: p.y, width: 0, height: 0,
      fill: '#6c5ce7', opacity: 0.9,
    });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'circle') {
    draft = createShape('circle', {
      cx: p.x, cy: p.y, r: 0, fill: '#00b894', opacity: 0.9,
    });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'line') {
    draft = createShape('line', {
      x1: p.x, y1: p.y, x2: p.x, y2: p.y,
      stroke: '#2d3436', 'stroke-width': 2,
    });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'path') {
    if (!draft) {
      freehandPoints = [p];
      draft = createShape('path', {
        d: `M ${p.x} ${p.y}`,
        fill: 'none', stroke: '#e17055', 'stroke-width': 2,
      });
      ensureContentLayer().appendChild(draft);
    } else {
      freehandPoints.push(p);
      draft.setAttribute('d', pathFromPoints(freehandPoints));
    }
  } else if (tool === 'freehand') {
    freehandPoints = [p];
    draft = createShape('path', {
      d: `M ${p.x} ${p.y}`,
      fill: 'none', stroke: '#2d3436', 'stroke-width': 3,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    });
    ensureContentLayer().appendChild(draft);
  }
}

function pathFromPoints(pts) {
  return pts.map((pt, i) => (i === 0 ? `M ${pt.x} ${pt.y}` : `L ${pt.x} ${pt.y}`)).join(' ');
}

function onMove(e) {
  if (!e.detail) return;

  if (dragState) {
    const dx = e.detail.screen.x - dragState.start.x;
    const dy = e.detail.screen.y - dragState.start.y;
    dragState.el.setAttribute('transform', `translate(${dx} ${dy}) ${dragState.initial}`);
    clearSelection();
    selectElement(dragState.el);
    return;
  }

  if (state.tool === 'select' || state.tool === 'node') return;
  if (!draft) return;

  const p = screenToWorld(e.detail.x, e.detail.y);
  const tool = state.tool;

  if (tool === 'rect') {
    const x = Math.min(draftStart.x, p.x);
    const y = Math.min(draftStart.y, p.y);
    draft.setAttribute('x', x);
    draft.setAttribute('y', y);
    draft.setAttribute('width', Math.abs(p.x - draftStart.x));
    draft.setAttribute('height', Math.abs(p.y - draftStart.y));
  } else if (tool === 'circle') {
    const r = Math.hypot(p.x - draftStart.x, p.y - draftStart.y);
    draft.setAttribute('r', r);
  } else if (tool === 'line') {
    draft.setAttribute('x2', p.x);
    draft.setAttribute('y2', p.y);
  } else if (tool === 'freehand') {
    freehandPoints.push(p);
    draft.setAttribute('d', pathFromPoints(freehandPoints));
  }
}

function onUp() {
  if (dragState) {
    snapshot(serialize);
    dragState = null;
    clearSelection();
    return;
  }
  if (!draft) return;

  if (state.tool === 'path') {
    snapshot(serialize);
    draft = null;
    freehandPoints = [];
    return;
  }

  const bbox = draft.getBBox();
  if (bbox.width < 2 && bbox.height < 2 && state.tool !== 'freehand') {
    draft.remove();
  } else {
    snapshot(serialize);
  }
  draft = null;
  freehandPoints = [];
}

// ---- Node editing ----
function enterNodeMode(path) {
  clearSelection();
  state.selection = path;
  const nodes = samplePathNodes(path);
  state.nodes = nodes;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const h = createShape('circle', {
      class: 'node-handle', cx: n.x, cy: n.y, r: 6,
    });
    h.dataset.index = i;
    h.addEventListener('pointerdown', startNodeDrag);
    contentLayer().appendChild(h);
    nodeHandles.push(h);
  }
  sheetUpdate(path);
}

function samplePathNodes(path) {
  const d = path.getAttribute('d');
  const nodes = [];
  const re = /([ML])\s*([-\d.]+)[ ,]+([-\d.]+)/g;
  let m;
  while ((m = re.exec(d))) nodes.push({ x: parseFloat(m[2]), y: parseFloat(m[3]) });
  return nodes;
}

function startNodeDrag(e) {
  e.stopPropagation();
  const idx = parseInt(e.target.dataset.index, 10);
  const path = state.selection;
  const rect = canvas.getBoundingClientRect();

  const onMove = (ev) => {
    const p = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    state.nodes[idx] = p;
    const d = state.nodes.map((n, i) => i === 0 ? `M ${n.x} ${n.y}` : `L ${n.x} ${n.y}`).join(' ');
    path.setAttribute('d', d);
    nodeHandles[idx].setAttribute('cx', p.x);
    nodeHandles[idx].setAttribute('cy', p.y);
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    snapshot(serialize);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

// ---- Invert one element ----
export function invertElement(el) {
  const fill = el.getAttribute('fill');
  const stroke = el.getAttribute('stroke');
  if (fill && fill !== 'none') el.setAttribute('fill', invertColor(fill));
  if (stroke && stroke !== 'none') el.setAttribute('stroke', invertColor(stroke));
  snapshot(serialize);
}

function invertColor(c) {
  if (c.startsWith('#')) {
    const h = c.length === 4
      ? '#' + [...c.slice(1)].map(x => x + x).join('')
      : c;
    const r = 255 - parseInt(h.slice(1, 3), 16);
    const g = 255 - parseInt(h.slice(3, 5), 16);
    const b = 255 - parseInt(h.slice(5, 7), 16);
    return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
  }
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  if (m) return `rgb(${255 - m[1]}, ${255 - m[2]}, ${255 - m[3]})`;
  return c;
}

// ---- Serialize (for history) ----
export function serialize() {
  return contentLayer().innerHTML;
}