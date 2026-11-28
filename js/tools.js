// js/tools.js
import { state, snapshot, emit } from './state.js';
import { canvas, contentLayer, screenToWorld, createShape, ensureContentLayer, view } from './canvas.js';
import {
  parsePath, nodesToPath, shapeToPath, nearestNode,
  nearestSegment, insertNodeAt,
} from './path.js';

// ---- Draft state (drawing) ----
let draft = null;
let draftStart = null;
let freehandPoints = [];

// ---- Node-edit internal state ----
let editModel = null;   // { nodes, closed }
let editTarget = null;  // <path>

// ---- Sheet binding ----
let sheetUpdate = () => {};
export function setSheetUpdater(fn) { sheetUpdate = fn; }

// ---- Selection API ----
export function clearSelection() {
  document.querySelectorAll('.sel-outline, .sel-handle').forEach(n => n.remove());
  exitNodeMode();
  state.selection = null;
  state.moveMode = false;
  state.nodes = [];
  sheetUpdate();
  emit();
}

export function selectElement(el) {
  clearSelection();
  if (!el) return;
  state.selection = { kind: 'element', el };
  state.moveMode = false;
  drawSelectionBox(el);
  sheetUpdate();
  emit();
}

export function selectNode(path, index) {
  if (!editModel || editTarget !== path) return;
  state.selection = { kind: 'node', path, index };
  state.moveMode = false;
  renderHandles();
  sheetUpdate();
  emit();
}

export function startMoveMode() {
  if (!state.selection) return;
  state.moveMode = true;
  emit();
}

export function stopMoveMode() {
  state.moveMode = false;
  emit();
}

export function deleteSelectedNode() {
  if (!editModel || !state.selection || state.selection.kind !== 'node') return false;
  if (editModel.nodes.length <= 2) return false;
  editModel.nodes.splice(state.selection.index, 1);
  state.selection = { kind: 'element', el: editTarget };
  applyModel();
  renderHandles();
  snapshot(serialize);
  sheetUpdate();
  emit();
  return true;
}

export function deleteSelectedElement() {
  if (!state.selection) return;
  if (state.selection.kind === 'element') {
    state.selection.el.remove();
    clearSelection();
    snapshot(serialize);
  }
}

export function enterNodeMode(el) {
  clearSelection();
  const pathEl = shapeToPath(el);
  if (!pathEl) return;
  if (pathEl !== el) el.parentNode.replaceChild(pathEl, el);
  editTarget = pathEl;
  editModel = parsePath(pathEl.getAttribute('d') || '');
  state.selection = { kind: 'element', el: pathEl };
  renderHandles();
  sheetUpdate();
  emit();
}

export function exitNodeMode() {
  document.querySelectorAll('.node-anchor, .node-ctrl, .node-hit, .node-line').forEach(n => n.remove());
  editModel = null;
  editTarget = null;
}

export function isNodeMode() { return !!editModel; }

// ---- Canvas events ----
canvas.addEventListener('edit:down', onDown);
canvas.addEventListener('edit:move', onMove);
canvas.addEventListener('edit:up', onUp);

function onDown(e) {
  if (!e.detail) return;
  const p = screenToWorld(e.detail.x, e.detail.y);
  const tool = state.tool;

  if (tool === 'select') {
    if (state.moveMode && state.selection && state.selection.kind === 'element') {
      const el = state.selection.el;
      const start = { x: e.detail.screen.x, y: e.detail.screen.y };
      const initial = el.getAttribute('transform') || '';
      moveDragging = { el, start, initial };
      return;
    }
    const hit = hitElement(e.detail.x, e.detail.y);
    if (hit) selectElement(hit);
    else clearSelection();
    return;
  }

  if (tool === 'node') {
    // node mode active?
    if (editModel) {
      // Move-mode: dragging the currently selected node
      if (state.moveMode && state.selection && state.selection.kind === 'node') {
        nodeDragging = { index: state.selection.index };
        return;
      }
      const tol = 14 / view.scale;
      const idx = nearestNode(editModel.nodes, p, tol);
      if (idx >= 0) {
        selectNode(editTarget, idx);
        return;
      }
      const seg = nearestSegment(editModel.nodes, editModel.closed, p);
      if (seg.index >= 0 && seg.dist < 10 / view.scale) {
        insertNodeAt(editModel.nodes, editModel.closed, seg.index, seg.t);
        applyModel();
        renderHandles();
        snapshot(serialize);
        return;
      }
      clearSelection();
      return;
    }
    // not in node mode → enter it on tapped element
    const hit = hitElement(e.detail.x, e.detail.y);
    if (hit) enterNodeMode(hit);
    return;
  }

  // Drawing tools
  draftStart = p;
  if (tool === 'rect') {
    draft = createShape('rect', { x: p.x, y: p.y, width: 0, height: 0, fill: '#6c5ce7', opacity: 0.9 });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'circle') {
    draft = createShape('circle', { cx: p.x, cy: p.y, r: 0, fill: '#00b894', opacity: 0.9 });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'line') {
    draft = createShape('line', { x1: p.x, y1: p.y, x2: p.x, y2: p.y, stroke: '#2d3436', 'stroke-width': 2 });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'freehand') {
    freehandPoints = [p];
    draft = createShape('path', {
      d: `M ${p.x} ${p.y}`, fill: 'none', stroke: '#2d3436', 'stroke-width': 3,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    });
    ensureContentLayer().appendChild(draft);
  } else if (tool === 'path') {
    if (!draft) {
      freehandPoints = [p];
      draft = createShape('path', {
        d: `M ${p.x} ${p.y}`, fill: 'none', stroke: '#e17055', 'stroke-width': 2,
      });
      ensureContentLayer().appendChild(draft);
    } else {
      freehandPoints.push(p);
      draft.setAttribute('d', pathFromPoints(freehandPoints));
    }
  }
}

let moveDragging = null;
let nodeDragging = null;

function onMove(e) {
  if (!e.detail) return;

  if (moveDragging) {
    const dx = e.detail.screen.x - moveDragging.start.x;
    const dy = e.detail.screen.y - moveDragging.start.y;
    moveDragging.el.setAttribute('transform', `translate(${dx} ${dy}) ${moveDragging.initial}`);
    return;
  }

  if (nodeDragging) {
    const p = screenToWorld(e.detail.x, e.detail.y);
    const node = editModel.nodes[nodeDragging.index];
    if (node) {
      const dx = p.x - node.x;
      const dy = p.y - node.y;
      node.x = p.x; node.y = p.y;
      if (node.in) { node.in.x += dx; node.in.y += dy; }
      if (node.out) { node.out.x += dx; node.out.y += dy; }
      applyModel();
      renderHandles();
    }
    return;
  }

  if (state.tool === 'select' || state.tool === 'node') return;
  if (!draft) return;

  const p = screenToWorld(e.detail.x, e.detail.y);
  const tool = state.tool;
  if (tool === 'rect') {
    draft.setAttribute('x', Math.min(draftStart.x, p.x));
    draft.setAttribute('y', Math.min(draftStart.y, p.y));
    draft.setAttribute('width', Math.abs(p.x - draftStart.x));
    draft.setAttribute('height', Math.abs(p.y - draftStart.y));
  } else if (tool === 'circle') {
    draft.setAttribute('r', Math.hypot(p.x - draftStart.x, p.y - draftStart.y));
  } else if (tool === 'line') {
    draft.setAttribute('x2', p.x);
    draft.setAttribute('y2', p.y);
  } else if (tool === 'freehand') {
    freehandPoints.push(p);
    draft.setAttribute('d', pathFromPoints(freehandPoints));
  }
}

function onUp() {
  if (moveDragging) {
    snapshot(serialize);
    moveDragging = null;
    if (state.selection && state.selection.kind === 'element') {
      const el = state.selection.el;
      drawSelectionBox(el);
    }
    return;
  }
  if (nodeDragging) {
    snapshot(serialize);
    nodeDragging = null;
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

function hitElement(localX, localY) {
  const rect = canvas.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + localX, rect.top + localY);
  if (!hit) return null;
  if (!hit.closest('#content')) return null;
  if (hit.tagName === 'svg' || hit.tagName === 'g') return null;
  if (hit.classList.contains('sel-handle') || hit.classList.contains('node-anchor') ||
      hit.classList.contains('node-ctrl') || hit.classList.contains('node-hit') ||
      hit.classList.contains('sel-outline')) return null;
  return hit;
}

// Ctrl-handle drag (delegated)
canvas.addEventListener('pointerdown', (e) => {
  const target = e.target;
  if (!target || !target.classList || !target.classList.contains('node-ctrl')) return;
  e.stopPropagation();
  const idx = parseInt(target.dataset.idx, 10);
  const key = target.dataset.key;
  const node = editModel && editModel.nodes[idx];
  if (!node || !node[key]) return;
  const rect = canvas.getBoundingClientRect();
  const onMv = (ev) => {
    const p = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    node[key] = { x: p.x, y: p.y };
    applyModel();
    renderHandles();
  };
  const onUpC = () => {
    window.removeEventListener('pointermove', onMv);
    window.removeEventListener('pointerup', onUpC);
    snapshot(serialize);
  };
  window.addEventListener('pointermove', onMv);
  window.addEventListener('pointerup', onUpC);
}, true);

// ---- Rendering helpers ----
function drawSelectionBox(el) {
  document.querySelectorAll('.sel-outline, .sel-handle').forEach(n => n.remove());
  if (!el || !el.getBBox) return;
  const bbox = el.getBBox();
  const outline = createShape('rect', {
    class: 'sel-outline',
    x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height,
  });
  contentLayer().appendChild(outline);
  const pts = [
    [bbox.x, bbox.y], [bbox.x + bbox.width, bbox.y],
    [bbox.x, bbox.y + bbox.height], [bbox.x + bbox.width, bbox.y + bbox.height],
  ];
  for (const [hx, hy] of pts) {
    const h = createShape('circle', {
      class: 'sel-handle', cx: hx, cy: hy, r: 6 / view.scale,
    });
    h.dataset.hx = hx; h.dataset.hy = hy;
    h.addEventListener('pointerdown', startResize);
    contentLayer().appendChild(h);
  }
}

function startResize(e) {
  e.stopPropagation();
  const rect = canvas.getBoundingClientRect();
  const start = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  const el = state.selection && state.selection.el;
  if (!el) return;
  const corner = { x: parseFloat(e.target.dataset.hx), y: parseFloat(e.target.dataset.hy) };
  const onMv = (ev) => {
    const p = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    const sx = (p.x - corner.x) / (start.x - corner.x || 1) || 1;
    const sy = (p.y - corner.y) / (start.y - corner.y || 1) || 1;
    el.setAttribute('transform',
      `translate(${corner.x} ${corner.y}) scale(${sx} ${sy}) translate(${-corner.x} ${-corner.y})`);
    drawSelectionBox(el);
  };
  const onUpC = () => {
    window.removeEventListener('pointermove', onMv);
    window.removeEventListener('pointerup', onUpC);
    snapshot(serialize);
  };
  window.addEventListener('pointermove', onMv);
  window.addEventListener('pointerup', onUpC);
}

function renderHandles() {
  document.querySelectorAll('.node-anchor, .node-ctrl, .node-hit, .node-line').forEach(n => n.remove());
  if (!editModel) return;
  const g = contentLayer();
  const rA = 7 / view.scale;
  const rH = 4 / view.scale;
  const hitR = 14 / view.scale;

  editModel.nodes.forEach(n => {
    if (n.in) g.appendChild(createShape('line', { class: 'node-line', x1: n.x, y1: n.y, x2: n.in.x, y2: n.in.y }));
    if (n.out) g.appendChild(createShape('line', { class: 'node-line', x1: n.x, y1: n.y, x2: n.out.x, y2: n.out.y }));
  });

  const selIdx = state.selection && state.selection.kind === 'node' ? state.selection.index : -1;
  editModel.nodes.forEach((n, i) => {
    const anchor = createShape('circle', {
      class: 'node-anchor' + (i === selIdx ? ' active' : ''),
      cx: n.x, cy: n.y, r: rA,
    });
    g.appendChild(anchor);
    const hit = createShape('circle', { class: 'node-hit', cx: n.x, cy: n.y, r: hitR });
    hit.style.fill = 'transparent';
    g.appendChild(hit);
    if (n.in) addCtrlHandle(i, 'in', n.in, rH);
    if (n.out) addCtrlHandle(i, 'out', n.out, rH);
  });
}

function addCtrlHandle(idx, key, pt, r) {
  const c = createShape('circle', { class: 'node-ctrl', cx: pt.x, cy: pt.y, r });
  c.dataset.idx = idx; c.dataset.key = key;
  contentLayer().appendChild(c);
}

function applyModel() {
  if (!editModel || !editTarget) return;
  editTarget.setAttribute('d', nodesToPath(editModel.nodes, editModel.closed));
}

// ---- Invert single element ----
export function invertElement(el) {
  const fill = el.getAttribute('fill');
  const stroke = el.getAttribute('stroke');
  if (fill && fill !== 'none') el.setAttribute('fill', invertColor(fill));
  if (stroke && stroke !== 'none') el.setAttribute('stroke', invertColor(stroke));
  snapshot(serialize);
}

function invertColor(c) {
  if (c.startsWith('#')) {
    const h = c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c;
    const r = 255 - parseInt(h.slice(1, 3), 16);
    const g = 255 - parseInt(h.slice(3, 5), 16);
    const b = 255 - parseInt(h.slice(5, 7), 16);
    return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
  }
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  if (m) return `rgb(${255 - m[1]}, ${255 - m[2]}, ${255 - m[3]})`;
  return c;
}

export function serialize() {
  return contentLayer().innerHTML;
}