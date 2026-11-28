// js/invert.js
import { state, emit } from './state.js';
import { canvas } from './canvas.js';

export function toggleCanvasInvert() {
  state.inverted = !state.inverted;
  canvas.classList.toggle('dark', state.inverted);
  emit();
}

export function isCanvasInverted() {
  return state.inverted;
}