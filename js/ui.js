// js/ui.js
import { state, subscribe } from './state.js';
import {
  clearSelection, setSheetUpdater, invertElement,
  isNodeMode, enterNodeMode, startMoveMode, stopMoveMode,
  deleteSelectedNode, deleteSelectedElement,
} from './tools.js';
import { toggleCanvasInvert } from './invert.js';
import { exportSVG, readFile, saveLocal, loadLocal, clearCanvas } from './io.js';
import { fitView } from './canvas.js';

// ---- Tool palette ----
const tools = document.querySelectorAll('#tools .tool');
tools.forEach(btn => {
  btn.addEventListener('click', () => {
    tools.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.tool = btn.dataset.tool;
    clearSelection();
  });
});

// ---- Top bar / menu ----
document.getElementById('btn-invert-all').addEventListener('click', toggleCanvasInvert);
document.getElementById('btn-theme').addEventListener('click', () => document.body.classList.toggle('dark'));
document.getElementById('btn-menu').addEventListener('click', () => document.getElementById('menu-modal').classList.remove('hidden'));
document.getElementById('m-close').addEventListener('click', () => document.getElementById('menu-modal').classList.add('hidden'));
document.getElementById('menu-modal').addEventListener('click', (e) => {
  if (e.target.id === 'menu-modal') e.target.classList.add('hidden');
});
document.getElementById('m-export').addEventListener('click', () => { exportSVG(); hideMenu(); });
document.getElementById('m-import').addEventListener('click', () => document.getElementById('file-input').click());
document.getElementById('file-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) readFile(file);
  e.target.value = '';
  hideMenu();
});
document.getElementById('m-save').addEventListener('click', () => { if (!saveLocal()) alert('Could not save.'); hideMenu(); });
document.getElementById('m-load').addEventListener('click', () => { if (!loadLocal()) alert('Nothing saved yet.'); hideMenu(); });
document.getElementById('m-clear').addEventListener('click', () => { if (confirm('Clear the whole canvas?')) clearCanvas(); hideMenu(); });
function hideMenu() { document.getElementById('menu-modal').classList.add('hidden'); }

// ---- Bottom sheet ----
const sheet = document.getElementById('sheet');
document.getElementById('sheet-handle').addEventListener('click', () => sheet.classList.toggle('open'));

const sheetTitle = document.getElementById('sheet-title');
const btnMove = document.getElementById('btn-move');
const btnDelete = document.getElementById('btn-delete');
const btnDelNode = document.getElementById('btn-del-node');
const btnConvert = document.getElementById('btn-convert-path');
const btnDone = document.getElementById('btn-done');

const propFill = document.getElementById('prop-fill');
const propStroke = document.getElementById('prop-stroke');
const propWidth = document.getElementById('prop-stroke-width');
const propOpacity = document.getElementById('prop-opacity');

function currentEl() {
  if (!state.selection) return null;
  return state.selection.kind === 'element' ? state.selection.el : state.selection.path;
}

propFill.addEventListener('input', () => { const el = currentEl(); if (el) el.setAttribute('fill', propFill.value); });
propStroke.addEventListener('input', () => { const el = currentEl(); if (el) el.setAttribute('stroke', propStroke.value); });
propWidth.addEventListener('input', () => { const el = currentEl(); if (el) el.setAttribute('stroke-width', propWidth.value); });
propOpacity.addEventListener('input', () => { const el = currentEl(); if (el) el.setAttribute('opacity', (propOpacity.value / 100).toString()); });

document.getElementById('btn-invert-el').addEventListener('click', () => {
  const el = currentEl();
  if (el) { invertElement(el); syncSheet(); }
});

btnMove.addEventListener('click', () => {
  if (!state.selection) return;
  if (state.moveMode) { stopMoveMode(); }
  else { startMoveMode(); }
  syncSheet();
});

btnDelete.addEventListener('click', () => {
  if (state.selection && state.selection.kind === 'element') {
    deleteSelectedElement();
    sheet.classList.remove('open');
  }
});

btnDelNode.addEventListener('click', () => {
  deleteSelectedNode();
  syncSheet();
});

btnConvert.addEventListener('click', () => {
  const el = currentEl();
  if (el && !isNodeMode()) enterNodeMode(el);
  syncSheet();
});

btnDone.addEventListener('click', () => {
  clearSelection();
  sheet.classList.remove('open');
});

// ---- Sheet sync ----
setSheetUpdater(() => syncSheet());
subscribe(() => syncSheet());

function syncSheet() {
  const sel = state.selection;
  if (!sel) { sheet.classList.remove('open'); return; }
  sheet.classList.add('open');

  const el = currentEl();
  if (!el) return;

  // Title
  if (sel.kind === 'node') {
    sheetTitle.textContent = `Node ${sel.index + 1} of ${countNodes()}`;
  } else {
    sheetTitle.textContent = labelFor(el);
  }

  // Action buttons visibility
  const isNode = sel.kind === 'node';
  btnMove.textContent = state.moveMode ? 'Done moving' : (isNode ? 'Move node' : 'Move');
  btnMove.style.display = 'inline-block';
  btnDelete.style.display = isNode ? 'none' : 'inline-block';
  btnDelNode.style.display = isNode ? 'inline-block' : 'none';
  btnConvert.style.display = (!isNode && !isNodeMode()) ? 'inline-block' : 'none';

  // Style values
  propFill.value = normalizeColor(el.getAttribute('fill'), '#6c5ce7');
  propStroke.value = normalizeColor(el.getAttribute('stroke'), '#2d3436');
  propWidth.value = parseFloat(el.getAttribute('stroke-width')) || 0;
  propOpacity.value = Math.round((parseFloat(el.getAttribute('opacity') ?? '1')) * 100);
}

function countNodes() {
  // editModel lives in tools; we only need a count for the label
  // Use DOM node-anchor count as a proxy (cheap & correct)
  return document.querySelectorAll('.node-anchor').length || 0;
}

function labelFor(el) {
  const tag = el.tagName.toLowerCase();
  const map = { rect: 'Rectangle', circle: 'Circle', ellipse: 'Ellipse', line: 'Line', path: 'Path', polygon: 'Polygon', polyline: 'Polyline' };
  return map[tag] || 'Element';
}

function normalizeColor(c, fallback) {
  if (!c || c === 'none') return fallback;
  if (c.startsWith('#') && (c.length === 7 || c.length === 4)) return c;
  return fallback;
}

setTimeout(fitView, 50);