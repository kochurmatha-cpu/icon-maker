// js/canvas.js
import { state, emit } from './state.js';

const NS = 'http://www.w3.org/2000/svg';
export const canvas = document.getElementById('canvas');
export const hud = document.getElementById('hud');

// viewport transform
export const view = { x: 0, y: 0, scale: 1 };
let content = null;

export function ensureContentLayer() {
  if (content) return content;
  content = document.createElementNS(NS, 'g');
  content.id = 'content';
  canvas.appendChild(content);
  applyView();
  return content;
}

export function contentLayer() { return ensureContentLayer(); }

export function applyView() {
  ensureContentLayer();
  content.setAttribute('transform',
    `translate(${view.x} ${view.y}) scale(${view.scale})`);
  hud.textContent = `${Math.round(view.scale * 100)}%`;
}

export function screenToWorld(px, py) {
  return {
    x: (px - view.x) / view.scale,
    y: (py - view.y) / view.scale,
  };
}

export function createShape(type, attrs = {}) {
  const el = document.createElementNS(NS, type);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// ---- Gesture handling (pinch zoom / pan / draw) ----
const pointers = new Map();
let gesture = null;   // { type, startDist, startScale, startX, startY, midX, midY }

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 1) {
    const rect = canvas.getBoundingClientRect();
    gesture = {
      type: 'single',
      x0: e.clientX, y0: e.clientY,
      vx0: view.x, vy0: view.y,
      localX: e.clientX - rect.left, localY: e.clientY - rect.top,
    };
    canvas.dispatchEvent(new CustomEvent('edit:down', {
      detail: { x: e.clientX - rect.left, y: e.clientY - rect.top, screen: { x: e.clientX, y: e.clientY } }
    }));
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    gesture = {
      type: 'pinch',
      startDist: Math.hypot(a.x - b.x, a.y - b.y),
      startScale: view.scale,
      startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      vx0: view.x, vy0: view.y,
    };
    canvas.dispatchEvent(new CustomEvent('edit:down', { detail: null }));
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (gesture && gesture.type === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ratio = dist / gesture.startDist;
    const newScale = Math.min(20, Math.max(0.1, gesture.startScale * ratio));
    // keep midpoint fixed
    const rect = canvas.getBoundingClientRect();
    const mx = mid.x - rect.left, my = mid.y - rect.top;
    view.scale = newScale;
    view.x = mx - (mx - gesture.vx0) * (newScale / gesture.startScale);
    view.y = my - (my - gesture.vy0) * (newScale / gesture.startScale);
    applyView();
    return;
  }

  if (gesture && gesture.type === 'single') {
    const rect = canvas.getBoundingClientRect();
    const dx = e.clientX - gesture.x0;
    const dy = e.clientY - gesture.y0;

    // If current tool is select/node and nothing to edit, pan with drag
    if (state.tool === 'select' || state.tool === 'node') {
      view.x = gesture.vx0 + dx;
      view.y = gesture.vy0 + dy;
      applyView();
    } else {
      canvas.dispatchEvent(new CustomEvent('edit:move', {
        detail: { x: e.clientX - rect.left, y: e.clientY - rect.top, dx, dy }
      }));
    }
  }
});

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size < 2 && gesture && gesture.type === 'pinch') {
    gesture = null;
    return;
  }
  if (pointers.size === 0 && gesture) {
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new CustomEvent('edit:up', {
      detail: { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }));
    gesture = null;
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// Wheel zoom (desktop)
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left, my = e.clientY - rect.top;
  const delta = -e.deltaY * 0.0015;
  const newScale = Math.min(20, Math.max(0.1, view.scale * (1 + delta)));
  view.x = mx - (mx - view.x) * (newScale / view.scale);
  view.y = my - (my - view.y) * (newScale / view.scale);
  view.scale = newScale;
  applyView();
}, { passive: false });

export function fitView() {
  const bbox = contentLayer().getBBox();
  if (!bbox.width || !bbox.height) { view.x = 0; view.y = 0; view.scale = 1; applyView(); return; }
  const rect = canvas.getBoundingClientRect();
  const s = Math.min(rect.width / bbox.width, rect.height / bbox.height) * 0.85;
  view.scale = s;
  view.x = (rect.width - bbox.width * s) / 2 - bbox.x * s;
  view.y = (rect.height - bbox.height * s) / 2 - bbox.y * s;
  applyView();
}