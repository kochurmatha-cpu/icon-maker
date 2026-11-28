// js/state.js
export const state = {
  tool: 'select',
  selection: null,      // null | { kind:'element', el } | { kind:'node', path, index }
  nodes: [],            // node model while in node mode
  moveMode: false,      // true when the selected item follows the finger
  inverted: false,
  history: [],
  redoStack: [],
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit() { listeners.forEach(fn => fn()); }

export function snapshot(serializeFn) {
  state.history.push(serializeFn());
  if (state.history.length > 50) state.history.shift();
  state.redoStack = [];
  emit();
}

export function undo(restoreFn) {
  if (!state.history.length) return;
  state.redoStack.push(restoreFn());
  restoreFn(state.history.pop());
  emit();
}

export function redo(restoreFn) {
  if (!state.redoStack.length) return;
  state.history.push(restoreFn());
  restoreFn(state.redoStack.pop());
  emit();
}