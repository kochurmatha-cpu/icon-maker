// js/tools.js
import { state, snapshot } from './state.js';
import { canvas, contentLayer, screenToWorld, createShape, ensureContentLayer, view } from './canvas.js';
import {
  parsePath, nodesToPath, shapeToPath, nearestNode,
  nearestSegment, insertNodeAt,
} from './path.js';

const NS = 'http://www.w3.org/2000/svg';

let draft = null;
let draftStart = null;
let freehandPoints = [];
let dragState = null;

// ---- Node-edit state ----
let editModel = null;       // { nodes, closed }
let editTarget = null;      // the <path> being edited
let handles = [];           // { kind:'anchor'|'ctrl', idx, key:'in'|'out', el }
let activeNode = -1;

// ---- Sheet binding ----
let sheetUpdate = () => {};
export function setSheetUpdater(fn) { sheetUpdate = fn; }
function updateSheet() { sheetUpdate(state.selection); }

// ---- Selection ----
export function clearSelection() {
  document.querySelectorAll('.sel-outline, .sel-handle').forEach(n => n.remove());
  exitNodeMode();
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

// ---- Canvas events ----
canvas.addEventListener('edit:down', onDown);
canvas.addEventListener('edit:move', onMove);
canvas.addEventListener('edit:up', onUp);

function onDown(e) {
  if (!e.detail) return;
  const p = screenToWorld(e.detail.x, e.detail.y);
  const tool = state.tool;

  if (tool === 'select') {
    const hit = hitElement(e.detail.x, e.detail.y);
    if (hit) {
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
    // If in node mode, try to grab a node or handle
    if (editModel) {
      const tol = 12 / view.scale;
      const idx = nearestNode(editModel.nodes, p, tol);
      if (idx >= 0) {
        activeNode = idx;
        startNodeDrag(idx, e.detail.screen);
        return;
      }
      // try segment tap → insert node
      const seg = nearestSegment(editModel.nodes, editModel.closed, p);
      if (seg.index >= 0 && seg.dist < 10 / view.scale) {
        insertNodeAt(editModel.nodes, editModel.closed, seg.index, seg.t);
        applyModel();
        renderHandles();
        snapshot(serialize);
        return;
      }
      // tap outside — deselect
      exitNodeMode();
      return;
    }
    // Not yet in node mode: tap element to enter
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

// ---- Node mode ----
export function enterNodeMode(el) {
  clearSelection();
  const pathEl = shapeToPath(el);
  if (!pathEl) return;

  // Replace original with the path if converted
  if (pathEl !== el) {
    el.parentNode.replaceChild(pathEl, el);
  }
  editTarget = pathEl;
  state.selection = pathEl;
  editModel = parsePath(pathEl.getAttribute('d') || '');
  renderHandles();
  sheetUpdate(pathEl);
}

export function exitNodeMode() {
  document.querySelectorAll('.node-anchor, .node-ctrl, .node-hit, .node-line').forEach(n => n.remove());
  handles = [];
  editModel = null;
  editTarget = null;
  activeNode = -1;
}

function renderHandles() {
  document.querySelectorAll('.node-anchor, .node-ctrl, .node-hit, .node-line').forEach(n => n.remove());
  handles = [];
  if (!editModel) return;
  const g = contentLayer();
  const rA = 7 / view.scale;
  const rH = 4 / view.scale;
  const hitR = 14 / view.scale;

  // handle lines (anchor→ctrl)
  editModel.nodes.forEach(n => {
    if (n.in) {
      const l = createShape('line', {
        class: 'node-line',
        x1: n.x, y1: n.y, x2: n.in.x, y2: n.in.y,
      });
      g.appendChild(l);
    }
    if (n.out) {
      const l = createShape('line', {
        class: 'node-line',
        x1: n.x, y1: n.y, x2: n.out.x, y2: n.out.y,
      });
      g.appendChild(l);
    }
  });

  // anchors
  editModel.nodes.forEach((n, i) => {
    const anchor = createShape('circle', {
      class: 'node-anchor' + (i === activeNode ? ' active' : ''),
      cx: n.x, cy: n.y, r: rA,
    });
    anchor.dataset.idx = i; anchor.dataset.kind = 'anchor';
    g.appendChild(anchor);
    handles.push({ kind: 'anchor', idx: i, el: anchor });

    const hit = createShape('circle', {
      class: 'node-hit', cx: n.x, cy: n.y, r: hitR,
    });
    hit.dataset.idx = i; hit.dataset.kind = 'anchor';
    hit.style.fill = 'transparent';
    g.appendChild(hit);

    // ctrl handles
    if (n.in) addCtrlHandle(i, 'in', n.in, rH);
    if (n.out) addCtrlHandle(i, 'out', n.out, rH);
  });
}

function addCtrlHandle(idx, key, pt, r) {
  const c = createShape('circle', {
    class: 'node-ctrl', cx: pt.x, cy: pt.y, r,
  });
  c.dataset.idx = idx; c.dataset.key = key; c.dataset.kind = 'ctrl';
  contentLayer().appendChild(c);
  handles.push({ kind: 'ctrl', idx, key, el: c });
}

function startNodeDrag(idx, screenStart) {
  const rect = canvas.getBoundingClientRect();
  const node = editModel.nodes[idx];
  const onMove = (ev) => {
    const p = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    const dx = p.x - node.x;
    const dy = p.y - node.y;
    node.x = p.x; node.y = p.y;
    if (node.in) { node.in.x += dx; node.in.y += dy; }
    if (node.out) { node.out.x += dx; node.out.y += dy; }
    applyModel();
    renderHandles();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    snapshot(serialize);
    activeNode = idx;
    renderHandles();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

// Wire ctrl-handle dragging via delegated listener on content layer
canvas.addEventListener('pointerdown', (e) => {
  const target = e.target;
  if (!target || !target.classList) return;
  if (!target.classList.contains('node-ctrl')) return;
  e.stopPropagation();
  const idx = parseInt(target.dataset.idx, 10);
  const key = target.dataset.key;
  const node = editModel.nodes[idx];
  if (!node || !node[key]) return;
  const rect = canvas.getBoundingClientRect();
  const onMove = (ev) => {
    const p = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
    node[key] = { x: p.x, y: p.y };
    applyModel();
    renderHandles();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    snapshot(serialize);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}, true);

function applyModel() {
  if (!editModel || !editTarget) return;
  editTarget.setAttribute('d', nodesToPath(editModel.nodes, editModel.closed));
}

// Delete currently active node
export function deleteActiveNode() {
  if (!editModel || activeNode < 0) return false;
  if (editModel.nodes.length <= 2) return false;
  editModel.nodes.splice(activeNode, 1);
  activeNode = -1;
  applyModel();
  renderHandles();
  snapshot(serialize);
  return true;
}

export function isNodeMode() { return !!editModel; }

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