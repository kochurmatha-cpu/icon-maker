// js/io.js
import { contentLayer, fitView, ensureContentLayer } from './canvas.js';
import { emit } from './state.js';

const STORAGE_KEY = 'svg-editor-content';

export function exportSVG() {
  const g = contentLayer();
  const bbox = g.getBBox();
  const pad = 20;
  const vb = {
    x: (bbox.width ? bbox.x : 0) - pad,
    y: (bbox.height ? bbox.y : 0) - pad,
    w: (bbox.width || 400) + pad * 2,
    h: (bbox.height || 300) + pad * 2,
  };
  const inner = g.innerHTML;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${vb.w}" height="${vb.h}">
${inner}
</svg>`;
  download(svg, 'drawing.svg', 'image/svg+xml');
}

function download(data, name, type) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importSVG(text) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) { alert('No <svg> found in file'); return; }
  ensureContentLayer();
  const g = contentLayer();
  while (svg.firstChild) {
    const node = svg.firstChild;
    svg.removeChild(node);
    if (node.nodeType === 1) {
      g.appendChild(document.importNode(node, true));
    }
  }
  fitView();
  emit();
}

export function saveLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, contentLayer().innerHTML);
    return true;
  } catch {
    return false;
  }
}

export function loadLocal() {
  const data = localStorage.getItem(STORAGE_KEY);
  if (!data) return false;
  ensureContentLayer().innerHTML = data;
  fitView();
  emit();
  return true;
}

export function clearCanvas() {
  ensureContentLayer().innerHTML = '';
  fitView();
  emit();
}

export function readFile(file) {
  const reader = new FileReader();
  reader.onload = () => importSVG(reader.result);
  reader.readAsText(file);
}