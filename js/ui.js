// js/ui.js
import { state, emit } from './state.js';
import { clearSelection, selectElement, setSheetUpdater, invertElement } from './tools.js';
import { toggleCanvasInvert } from './invert.js';
import { exportSVG, readFile, saveLocal, loadLocal, clearCanvas } from './io.js';
import { contentLayer, fitView } from './canvas.js';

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

// ---- Top bar ----
document.getElementById('btn-invert-all').addEventListener('click', toggleCanvasInvert);

document.getElementById('btn-theme').addEventListener('click', () => {
  document.body.classList.toggle('dark');
});

document.getElementById('btn-menu').addEventListener('click', () => {
  document.getElementById('menu-modal').classList.remove('hidden');
});

document.getElementById('m-close').addEventListener('click', () => {
  document.getElementById('menu-modal').classList.add('hidden');
});

document.getElementById('menu-modal').addEventListener('click', (e) => {
  if (e.target.id === 'menu-modal') e.target.classList.add('hidden');
});

// ---- Menu actions ----
document.getElementById('m-export').addEventListener('click', () => {
  exportSVG();
  document.getElementById('menu-modal').classList.add('hidden');
});

document.getElementById('m-import').addEventListener('click', () => {
  document.getElementById('file-input').click();
});

document.getElementById('file-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) readFile(file);
  e.target.value = '';
  document.getElementById('menu-modal').classList.add('hidden');
});

document.getElementById('m-save').addEventListener('click', () => {
  const ok = saveLocal();
  if (!ok) alert('Could not save (storage full or blocked).');
  document.getElementById('menu-modal').classList.add('hidden');
});

document.getElementById('m-load').addEventListener('click', () => {
  if (!loadLocal()) alert('Nothing saved yet.');
  document.getElementById('menu-modal').classList.add('hidden');
});

document.getElementById('m-clear').addEventListener('click', () => {
  if (confirm('Clear the whole canvas?')) clearCanvas();
  document.getElementById('menu-modal').classList.add('hidden');
});

// ---- Bottom sheet ----
const sheet = document.getElementById('sheet');
const handle = document.getElementById('sheet-handle');
handle.addEventListener('click', () => sheet.classList.toggle('open'));

const propFill = document.getElementById('prop-fill');
const propStroke = document.getElementById('prop-stroke');
const propWidth = document.getElementById('prop-stroke-width');
const propOpacity = document.getElementById('prop-opacity');

function bindProp(input, attr, transform) {
  input.addEventListener('input', () => {
    const el = state.selection;
    if (!el) return;
    let v = input.value;
    if (transform) v = transform(v);
    el.setAttribute(attr, v);
  });
}

bindProp(propFill, 'fill');
bindProp(propStroke, 'stroke');
bindProp(propWidth, 'stroke-width');
bindProp(propOpacity, 'opacity', v => (v / 100).toString());

document.getElementById('btn-invert-el').addEventListener('click', () => {
  if (state.selection) {
    invertElement(state.selection);
    syncSheet();
  }
});

document.getElementById('btn-delete').addEventListener('click', () => {
  if (state.selection) {
    state.selection.remove();
    clearSelection();
    sheet.classList.remove('open');
  }
});

// Update sheet when a selection changes
setSheetUpdater((sel) => {
  if (!sel) {
    sheet.classList.remove('open');
    return;
  }
  syncSheet();
  sheet.classList.add('open');
});

function syncSheet() {
  const el = state.selection;
  if (!el) return;
  propFill.value = normalizeColor(el.getAttribute('fill'), '#6c5ce7');
  propStroke.value = normalizeColor(el.getAttribute('stroke'), '#2d3436');
  propWidth.value = parseFloat(el.getAttribute('stroke-width')) || 0;
  propOpacity.value = Math.round((parseFloat(el.getAttribute('opacity') ?? '1')) * 100);
}

function normalizeColor(c, fallback) {
  if (!c || c === 'none') return fallback;
  if (c.startsWith('#') && (c.length === 7 || c.length === 4)) return c;
  if (c.startsWith('rgb')) return fallback;
  return fallback;
}

// Fit view once the DOM is ready
setTimeout(fitView, 50);