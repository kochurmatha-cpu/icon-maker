// js/path.js
// SVG path parser, node model, shape→path conversion, hit-testing.

const CMD_RE = /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g;
const NUM_RE = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;

// Parse a d-string into a list of { cmd, args:[numbers] }
export function tokenize(d) {
  const out = [];
  let m;
  CMD_RE.lastIndex = 0;
  while ((m = CMD_RE.exec(d))) {
    const cmd = m[1];
    const nums = (m[2].match(NUM_RE) || []).map(Number);
    out.push({ cmd, args: nums });
  }
  return out;
}

// Convert a d-string into a normalized node model:
//   nodes = [{ x, y, in: {x,y}|null, out: {x,y}|null }]
//   closed = bool
// Supports M L H V C S Q T A Z (absolute + relative).
// Q/T are elevated to cubic. A is approximated by cubic segments.
export function parsePath(d) {
  const nodes = [];
  let closed = false;
  let cur = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let prevCtrl = null;      // last cubic control point (for S)
  let prevQCtrl = null;     // last quad control (for T)
  let lastCmd = '';

  function pushNode(x, y, inH, outH) {
    nodes.push({ x, y, in: inH || null, out: outH || null });
  }

  for (const { cmd, args } of tokenize(d)) {
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    let i = 0;

    if (C === 'M') {
      while (i + 1 < args.length) {
        const x = rel ? cur.x + args[i] : args[i];
        const y = rel ? cur.y + args[i + 1] : args[i + 1];
        if (i === 0) {
          pushNode(x, y, null, null);
          start = { x, y };
        } else {
          // implicit L
          pushNode(x, y, null, null);
        }
        cur = { x, y };
        i += 2;
      }
    } else if (C === 'L') {
      while (i + 1 < args.length) {
        const x = rel ? cur.x + args[i] : args[i];
        const y = rel ? cur.y + args[i + 1] : args[i + 1];
        pushNode(x, y, null, null);
        cur = { x, y };
        i += 2;
      }
    } else if (C === 'H') {
      while (i < args.length) {
        const x = rel ? cur.x + args[i] : args[i];
        pushNode(x, cur.y, null, null);
        cur = { x, y: cur.y };
        i += 1;
      }
    } else if (C === 'V') {
      while (i < args.length) {
        const y = rel ? cur.y + args[i] : args[i];
        pushNode(cur.x, y, null, null);
        cur = { x: cur.x, y };
        i += 1;
      }
    } else if (C === 'C') {
      while (i + 5 < args.length) {
        const c1 = {
          x: rel ? cur.x + args[i] : args[i],
          y: rel ? cur.y + args[i + 1] : args[i + 1],
        };
        const c2 = {
          x: rel ? cur.x + args[i + 2] : args[i + 2],
          y: rel ? cur.y + args[i + 3] : args[i + 3],
        };
        const end = {
          x: rel ? cur.x + args[i + 4] : args[i + 4],
          y: rel ? cur.y + args[i + 5] : args[i + 5],
        };
        // set 'out' on previous node, 'in' on new node
        const prev = nodes[nodes.length - 1];
        if (prev) prev.out = c1;
        pushNode(end.x, end.y, c2, null);
        prevCtrl = c2;
        cur = end;
        i += 6;
      }
    } else if (C === 'S') {
      while (i + 3 < args.length) {
        const c2 = {
          x: rel ? cur.x + args[i] : args[i],
          y: rel ? cur.y + args[i + 1] : args[i + 1],
        };
        const end = {
          x: rel ? cur.x + args[i + 2] : args[i + 2],
          y: rel ? cur.y + args[i + 3] : args[i + 3],
        };
        const prev = nodes[nodes.length - 1];
        const c1 = prevCtrl
          ? { x: 2 * cur.x - prevCtrl.x, y: 2 * cur.y - prevCtrl.y }
          : { x: cur.x, y: cur.y };
        if (prev) prev.out = c1;
        pushNode(end.x, end.y, c2, null);
        prevCtrl = c2;
        cur = end;
        i += 4;
      }
    } else if (C === 'Q') {
      while (i + 3 < args.length) {
        const q = {
          x: rel ? cur.x + args[i] : args[i],
          y: rel ? cur.y + args[i + 1] : args[i + 1],
        };
        const end = {
          x: rel ? cur.x + args[i + 2] : args[i + 2],
          y: rel ? cur.y + args[i + 3] : args[i + 3],
        };
        // elevate quad to cubic
        const c1 = { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) };
        const c2 = { x: end.x + (2 / 3) * (q.x - end.x), y: end.y + (2 / 3) * (q.y - end.y) };
        const prev = nodes[nodes.length - 1];
        if (prev) prev.out = c1;
        pushNode(end.x, end.y, c2, null);
        prevQCtrl = q;
        prevCtrl = c2;
        cur = end;
        i += 4;
      }
    } else if (C === 'T') {
      while (i + 1 < args.length) {
        const end = {
          x: rel ? cur.x + args[i] : args[i],
          y: rel ? cur.y + args[i + 1] : args[i + 1],
        };
        const q = prevQCtrl
          ? { x: 2 * cur.x - prevQCtrl.x, y: 2 * cur.y - prevQCtrl.y }
          : { x: cur.x, y: cur.y };
        const c1 = { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) };
        const c2 = { x: end.x + (2 / 3) * (q.x - end.x), y: end.y + (2 / 3) * (q.y - end.y) };
        const prev = nodes[nodes.length - 1];
        if (prev) prev.out = c1;
        pushNode(end.x, end.y, c2, null);
        prevQCtrl = q;
        prevCtrl = c2;
        cur = end;
        i += 2;
      }
    } else if (C === 'A') {
      // Approximate arc with cubic segments via sampled points
      while (i + 6 < args.length) {
        const rx = Math.abs(args[i]);
        const ry = Math.abs(args[i + 1]);
        const rot = args[i + 2] * Math.PI / 180;
        const large = args[i + 3];
        const sweep = args[i + 4];
        const end = {
          x: rel ? cur.x + args[i + 5] : args[i + 5],
          y: rel ? cur.y + args[i + 6] : args[i + 6],
        };
        const pts = arcToCubic(cur, rx, ry, rot, large, sweep, end);
        for (let k = 0; k < pts.length; k += 3) {
          const c1 = pts[k], c2 = pts[k + 1], e = pts[k + 2];
          const prev = nodes[nodes.length - 1];
          if (prev) prev.out = c1;
          pushNode(e.x, e.y, c2, null);
        }
        prevCtrl = null;
        cur = end;
        i += 7;
      }
    } else if (C === 'Z') {
      closed = true;
      // If last node equals start, merge its 'in' into start's 'in'
      const last = nodes[nodes.length - 1];
      const first = nodes[0];
      if (last && first && Math.hypot(last.x - first.x, last.y - first.y) < 0.01) {
        if (last.in) first.in = last.in;
        nodes.pop();
      }
      cur = { ...start };
    }

    if (cmd !== 'C' && cmd !== 'c' && cmd !== 'S' && cmd !== 's') {
      if (cmd !== 'Q' && cmd !== 'q' && cmd !== 'T' && cmd !== 't') prevCtrl = null;
    }
    if (cmd !== 'Q' && cmd !== 'q' && cmd !== 'T' && cmd !== 't') prevQCtrl = null;

    lastCmd = cmd;
  }

  return { nodes, closed };
}

// Arc → cubic bezier approximation (returns flat list of [c1,c2,end] triples)
function arcToCubic(p0, rx, ry, rot, large, sweep, p1) {
  if (!rx || !ry) return [{ x: p0.x, y: p0.y }, { x: p1.x, y: p1.y }, { x: p1.x, y: p1.y }];
  const cosR = Math.cos(rot), sinR = Math.sin(rot);
  const dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2;
  const x1 = cosR * dx + sinR * dy;
  const y1 = -sinR * dx + cosR * dy;
  let rx2 = rx * rx, ry2 = ry * ry;
  const x1s = x1 * x1, y1s = y1 * y1;
  let factor = (rx2 * ry2 - rx2 * y1s - ry2 * x1s) / (rx2 * y1s + ry2 * x1s);
  if (factor < 0) factor = 0;
  const root = Math.sqrt(factor);
  let cx1 = root * (rx * y1) / ry;
  let cy1 = root * (-ry * x1) / rx;
  if (large === sweep) { cx1 = -cx1; cy1 = -cy1; }
  const cx = cosR * cx1 - sinR * cy1 + (p0.x + p1.x) / 2;
  const cy = sinR * cx1 + cosR * cy1 + (p0.y + p1.y) / 2;
  const theta = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  let delta = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - theta;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;

  const segs = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
  const out = [];
  const d = delta / segs;
  const t = (4 / 3) * Math.tan(d / 4);
  let a = theta;
  let from = { x: p0.x, y: p0.y };
  for (let s = 0; s < segs; s++) {
    const b = a + d;
    const e = {
      x: cx + rx * Math.cos(b) * cosR - ry * Math.sin(b) * sinR,
      y: cy + rx * Math.cos(b) * sinR + ry * Math.sin(b) * cosR,
    };
    const c1 = {
      x: from.x - t * (rx * Math.sin(a) * cosR + ry * Math.cos(a) * sinR),
      y: from.y - t * (rx * Math.sin(a) * sinR - ry * Math.cos(a) * cosR),
    };
    const c2 = {
      x: e.x + t * (rx * Math.sin(b) * cosR + ry * Math.cos(b) * sinR),
      y: e.y + t * (rx * Math.sin(b) * sinR - ry * Math.cos(b) * cosR),
    };
    out.push(c1, c2, e);
    a = b;
    from = e;
  }
  return out;
}

// Serialize node model back to d-string
export function nodesToPath(nodes, closed) {
  if (!nodes.length) return '';
  const parts = [`M ${fmt(nodes[0].x)} ${fmt(nodes[0].y)}`];
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1];
    const n = nodes[i];
    if (prev.out || n.in) {
      const c1 = prev.out || prev;
      const c2 = n.in || n;
      parts.push(`C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(n.x)} ${fmt(n.y)}`);
    } else {
      parts.push(`L ${fmt(n.x)} ${fmt(n.y)}`);
    }
  }
  if (closed) {
    const last = nodes[nodes.length - 1];
    const first = nodes[0];
    if (last.out || first.in) {
      const c1 = last.out || last;
      const c2 = first.in || first;
      parts.push(`C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(first.x)} ${fmt(first.y)}`);
    }
    parts.push('Z');
  }
  return parts.join(' ');
}

function fmt(n) { return Math.round(n * 1000) / 1000; }

// Convert any SVG shape into a path element (returns new path element or null)
export function shapeToPath(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'path') return el;
  const NS = 'http://www.w3.org/2000/svg';
  let d = null;

  const attr = (n, def = 0) => {
    const v = el.getAttribute(n);
    return v == null || v === '' ? def : parseFloat(v);
  };

  if (tag === 'rect') {
    const x = attr('x'), y = attr('y'), w = attr('width'), h = attr('height');
    if (!w || !h) return null;
    let rx = attr('rx', 0), ry = attr('ry', 0);
    if (rx && !ry) ry = rx;
    if (ry && !rx) rx = ry;
    rx = Math.min(rx, w / 2);
    ry = Math.min(ry, h / 2);
    if (!rx || !ry) {
      d = `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
    } else {
      d = [
        `M ${x + rx} ${y}`,
        `L ${x + w - rx} ${y}`,
        `A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry}`,
        `L ${x + w} ${y + h - ry}`,
        `A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}`,
        `L ${x + rx} ${y + h}`,
        `A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry}`,
        `L ${x} ${y + ry}`,
        `A ${rx} ${ry} 0 0 1 ${x + rx} ${y}`,
        'Z',
      ].join(' ');
    }
  } else if (tag === 'circle') {
    const cx = attr('cx'), cy = attr('cy'), r = attr('r');
    if (!r) return null;
    d = [
      `M ${cx + r} ${cy}`,
      `A ${r} ${r} 0 1 0 ${cx - r} ${cy}`,
      `A ${r} ${r} 0 1 0 ${cx + r} ${cy}`,
      'Z',
    ].join(' ');
  } else if (tag === 'ellipse') {
    const cx = attr('cx'), cy = attr('cy'), rx = attr('rx'), ry = attr('ry');
    if (!rx || !ry) return null;
    d = [
      `M ${cx + rx} ${cy}`,
      `A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy}`,
      `A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy}`,
      'Z',
    ].join(' ');
  } else if (tag === 'line') {
    const x1 = attr('x1'), y1 = attr('y1'), x2 = attr('x2'), y2 = attr('y2');
    d = `M ${x1} ${y1} L ${x2} ${y2}`;
  } else if (tag === 'polyline' || tag === 'polygon') {
    const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
    if (pts.length < 4) return null;
    let s = `M ${pts[0]} ${pts[1]}`;
    for (let i = 2; i + 1 < pts.length; i += 2) s += ` L ${pts[i]} ${pts[i + 1]}`;
    if (tag === 'polygon') s += ' Z';
    d = s;
  }

  if (!d) return null;
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  for (const a of el.attributes) {
    if (a.name === 'x' || a.name === 'y' || a.name === 'width' || a.name === 'height' ||
        a.name === 'cx' || a.name === 'cy' || a.name === 'r' ||
        a.name === 'rx' || a.name === 'ry' || a.name === 'points' ||
        a.name === 'x1' || a.name === 'y1' || a.name === 'x2' || a.name === 'y2') continue;
    path.setAttribute(a.name, a.value);
  }
  return path;
}

// Point-in-path test (for hit testing), sampled distance check to nodes
export function nearestNode(nodes, pt, tol) {
  let best = -1, bestD = tol;
  for (let i = 0; i < nodes.length; i++) {
    const d = Math.hypot(nodes[i].x - pt.x, nodes[i].y - pt.y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Approximate segment midpoint (for insert-node-on-segment)
export function nearestSegment(nodes, closed, pt) {
  let best = -1, bestD = Infinity, bestT = 0;
  const count = closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < count; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    // sample 8 points on segment
    for (let s = 0; s <= 8; s++) {
      const t = s / 8;
      const p = a.out && b.in ? bezierPoint(a, a.out, b.in, b, t) : {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d < bestD) { bestD = d; best = i; bestT = t; }
    }
  }
  return { index: best, t: bestT, dist: bestD };
}

function bezierPoint(p0, c1, c2, p1, t) {
  const u = 1 - t;
  return {
    x: u*u*u*p0.x + 3*u*u*t*c1.x + 3*u*t*t*c2.x + t*t*t*p1.x,
    y: u*u*u*p0.y + 3*u*u*t*c1.y + 3*u*t*t*c2.y + t*t*t*p1.y,
  };
}

// de Casteljau split — inserts a node at t on segment i without changing shape
export function insertNodeAt(nodes, closed, index, t) {
  const a = nodes[index];
  const b = nodes[(index + 1) % nodes.length];
  if (!a.out && !b.in) {
    // linear segment — simple split
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    nodes.splice(index + 1, 0, { x: p.x, y: p.y, in: null, out: null });
    return;
  }
  const c1 = a.out || a;
  const c2 = b.in || b;
  const p0 = a, p1 = b;
  const lerp = (u, v, s) => ({ x: u.x + (v.x - u.x) * s, y: u.y + (v.y - u.y) * s });
  const p01 = lerp(p0, c1, t);
  const p12 = lerp(c1, c2, t);
  const p23 = lerp(c2, p1, t);
  const p012 = lerp(p01, p12, t);
  const p123 = lerp(p12, p23, t);
  const mid = lerp(p012, p123, t);

  a.out = p01;
  b.in = p23;
  nodes.splice(index + 1, 0, {
    x: mid.x, y: mid.y,
    in: p012,
    out: p123,
  });
}