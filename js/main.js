// js/main.js
// Entry point. Import side-effect modules in dependency order.
import './canvas.js';
import './tools.js';
import './invert.js';
import './ui.js';

// expose for debugging in devtools (optional)
import { state } from './state.js';
import { contentLayer } from './canvas.js';
window.__svgEditor = { state, contentLayer };