// SpiralSlicer core: mesh -> sections -> solid layers printed from the middle outwards.
// Every line is laid against one that is already there. Runs in Web Workers (see the end of the file) or in node.
import CL from './clipper.min.js';
const S = 10000, TAU = Math.PI * 2, MINW = 0.15;
const toI = p => p.map(q => ({ X: Math.round(q[0] * S), Y: Math.round(q[1] * S) }));
const toF = p => p.map(q => [q.X / S, q.Y / S]);
const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------- sections ----------
export function meshVolume(s) { let v = 0; for (let i = 0; i < s.length; i += 9) v += s[i] * (s[i + 4] * s[i + 8] - s[i + 5] * s[i + 7]) - s[i + 1] * (s[i + 3] * s[i + 8] - s[i + 5] * s[i + 6]) + s[i + 2] * (s[i + 3] * s[i + 7] - s[i + 4] * s[i + 6]); return v / 6; }
// Returns for every z a list of islands {o: outer CCW, h: [holes]} (integer Clipper paths)
export function sections(soup, zs, onProgress) {
  const flip = meshVolume(soup) < 0, n = soup.length / 9, bucket = zs.map(() => []); let open = 0; zs = zs.map(z => z + 0.0000137);
  const h = zs.length > 1 ? zs[1] - zs[0] : 1;
  for (let t = 0; t < n; t++) {
    const a = soup[t * 9 + 2], b = soup[t * 9 + 5], c = soup[t * 9 + 8], lo = Math.min(a, b, c), hi = Math.max(a, b, c);
    for (let k = Math.max(0, Math.floor((lo - zs[0]) / h)); k < zs.length && zs[k] <= hi; k++) if (zs[k] >= lo) bucket[k].push(t);
  }
  const V = (t, i) => { const o = t * 9 + i * 3; return [soup[o], soup[o + 1], soup[o + 2]]; };
  const layers = zs.map((z, k) => {
    const segs = [], at = new Map(), key = p => Math.round(p[0] * 5000) + ',' + Math.round(p[1] * 5000);
    for (const t of bucket[k]) {
      const v = [V(t, 0), V(t, 1), V(t, 2)], hit = [];
      for (let i = 0; i < 3; i++) {
        let p = v[i], q = v[(i + 1) % 3]; if ((p[2] > z) === (q[2] > z)) continue;
        if (p[0] > q[0] || (p[0] === q[0] && (p[1] > q[1] || (p[1] === q[1] && p[2] > q[2])))) [p, q] = [q, p];
        const f = (z - p[2]) / (q[2] - p[2]); hit.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
      }
      if (hit.length !== 2) continue;
      const [A, B, C] = v, nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
      let [p, q] = hit; if (((q[0] - p[0]) * -ny + (q[1] - p[1]) * nx < 0) !== flip) [p, q] = [q, p];   // material on the left
      const kp = key(p), kq = key(q); if (kp === kq) continue;
      const s = { p, q, kq, used: false }; segs.push(s); if (at.has(kp)) at.get(kp).push(s); else at.set(kp, [s]);
    }
    const loops = [];
    for (const s0 of segs) {
      if (s0.used) continue; const L = [s0.p]; let s = s0;
      for (;;) {
        s.used = true; L.push(s.q);
        let nx = (at.get(s.kq) || []).find(x => !x.used);
        if (!nx && hyp(s.q, s0.p) > 0.001) { let bd = 0.3; for (const x of segs) if (!x.used) { const d = hyp(x.p, s.q); if (d < bd) { bd = d; nx = x; } } if (nx && hyp(s.q, s0.p) < bd) nx = null; }   // small cracks in the mesh
        if (!nx) break; s = nx;
      }
      if (hyp(L[0], L[L.length - 1]) > 0.3) open++;
      if (L.length > 3) loops.push(toI(L));
    }
    if (onProgress && k % 20 === 0) onProgress(k / zs.length);
    return islands(loops);
  });
  return { layers, open };
}
function islands(loops) {
  let out = [];
  for (const fill of [CL.PolyFillType.pftPositive, CL.PolyFillType.pftEvenOdd]) {
    const c = new CL.Clipper(), tree = new CL.PolyTree(); c.AddPaths(loops, CL.PolyType.ptSubject, true); c.Execute(CL.ClipType.ctUnion, tree, fill, fill);
    out = CL.JS.PolyTreeToExPolygons(tree).map(e => ({ o: clean(e.outer), h: e.holes.map(clean).filter(p => p.length > 2 && Math.abs(CL.Clipper.Area(p)) > 0.02 * S * S) })).filter(e => e.o.length > 2 && Math.abs(CL.Clipper.Area(e.o)) > 0.03 * S * S);
    if (out.length) break;
  }
  return out;
}
const clean = p => CL.Clipper.CleanPolygon(p, 0.004 * S);
function offset(paths, d, miter) { const co = new CL.ClipperOffset(2.5, 0.003 * S), r = new CL.Paths(); co.AddPaths(paths, miter ? CL.JoinType.jtMiter : CL.JoinType.jtRound, CL.EndType.etClosedPolygon); co.Execute(r, d * S); return r.map(clean).filter(q => q.length > 2); }   // cleaned: tiny edges make the next offset spike
function bool(type, a, b) { const c = new CL.Clipper(), r = new CL.Paths(); if (a.length) c.AddPaths(a, CL.PolyType.ptSubject, true); if (b.length) c.AddPaths(b, CL.PolyType.ptClip, true); c.Execute(type, r, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero); return r; }

// ---------- small geometry ----------
function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); }
function ringDist(p, r) { let d = Infinity; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const e = segDist(p, r[j], r[i]); if (e < d) d = e; } return d; }
function inRing(p, r) { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) s = !s; } return s; }
function centroid(r) { let A = 0, x = 0, y = 0; const o = r[0]; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const ax = r[j][0] - o[0], ay = r[j][1] - o[1], bx = r[i][0] - o[0], by = r[i][1] - o[1], c = ax * by - bx * ay; A += c; x += (ax + bx) * c; y += (ay + by) * c; } return [o[0] + x / (3 * A), o[1] + y / (3 * A), Math.abs(A / 2)]; }
// {c, r} when the loop is a circle (within the facets of a mesh), else null
function circle(r) { const c = centroid(r); let lo = Infinity, hi = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { hi = Math.max(hi, hyp(r[i], c)); lo = Math.min(lo, segDist(c, r[j], r[i])); } return hi - lo < 0.12 && hi - lo < hi * 0.15 ? { c: [c[0], c[1]], r: Math.sqrt(c[2] / Math.PI) } : null; }
// Deepest point of a ring (centre of the largest inscribed circle), centroid preferred on ties
function pole(r, holes = []) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const cell = (x, y, h) => { let d = ringDist([x, y], r) * (inRing([x, y], r) ? 1 : -1); for (const q of holes) { const e = ringDist([x, y], q) * (inRing([x, y], q) ? -1 : 1); if (e < d) d = e; } return { x, y, h, d, m: d + h * Math.SQRT2 }; };
  const c = centroid(r); let best = cell(c[0], c[1], 0), h = Math.min(x1 - x0, y1 - y0) / 2, q = [];
  for (let x = x0; x < x1; x += h * 2) for (let y = y0; y < y1; y += h * 2) q.push(cell(x + h, y + h, h));
  while (q.length) {
    let k = 0; for (let i = 1; i < q.length; i++) if (q[i].m > q[k].m) k = i;
    const b = q[k]; q[k] = q[q.length - 1]; q.pop(); if (b.d > best.d + 0.01) best = b; if (b.m - best.d < 0.04) continue;
    const e = b.h / 2; q.push(cell(b.x - e, b.y - e, e), cell(b.x + e, b.y - e, e), cell(b.x - e, b.y + e, e), cell(b.x + e, b.y + e, e));
  }
  return { c: [best.x, best.y], d: best.d };
}
// Polygon edges in a grid, for cutting polylines
class Region {
  constructor(rings) {
    this.rings = rings.filter(r => r.length > 2); const b = this.b = [Infinity, Infinity, -Infinity, -Infinity]; let n = 0;
    for (const r of this.rings) for (const p of r) { n++; b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
    this.g = Math.max(0.5, Math.max(b[2] - b[0], b[3] - b[1]) / 300); this.m = new Map(); this.empty = !n; if (!n) return;
    for (const r of this.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) this.walk(r[j], r[i], k => { const e = this.m.get(k); if (e) e.push(r[j], r[i]); else this.m.set(k, [r[j], r[i]]); });
  }
  walk(a, b, f) { // cells of the segment's bounding box, long segments in steps
    const L = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])), n = Math.max(1, Math.ceil(L / (2 * this.g))), g = this.g, seen = n > 1 ? new Set() : null;
    for (let s = 0; s < n; s++) {
      const x = [a[0] + (b[0] - a[0]) * s / n, a[0] + (b[0] - a[0]) * (s + 1) / n], y = [a[1] + (b[1] - a[1]) * s / n, a[1] + (b[1] - a[1]) * (s + 1) / n];
      for (let i = Math.floor(Math.min(...x) / g - 1e-6); i <= Math.floor(Math.max(...x) / g + 1e-6); i++) for (let j = Math.floor(Math.min(...y) / g - 1e-6); j <= Math.floor(Math.max(...y) / g + 1e-6); j++) { const k = (i + 5000) * 20000 + j + 5000; if (seen) { if (seen.has(k)) continue; seen.add(k); } f(k); }
    }
  }
  has(p) { if (this.empty || p[0] < this.b[0] || p[0] > this.b[2] || p[1] < this.b[1] || p[1] > this.b[3]) return false; let s = false; for (const r of this.rings) if (inRing(p, r)) s = !s; return s; }
  // Splits a polyline at the region border: [{in, pts}]
  split(pts) {
    const out = []; let cur = null, known = null;
    const add = (a, b, inside) => { if (cur && cur.in === inside) cur.pts.push(b); else out.push(cur = { in: inside, pts: [a, b] }); };
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], ts = [], dx = b[0] - a[0], dy = b[1] - a[1];
      if (!this.empty) this.walk(a, b, k => { const E = this.m.get(k); if (E) for (let e = 0; e < E.length; e += 2) { const p = E[e], q = E[e + 1], ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-14) continue; const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den, u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den; if (u >= -1e-9 && u <= 1 + 1e-9 && t >= 0 && t <= 1) ts.push(t); } });
      if (!ts.length) { if (known === null) known = this.has(mix(a, b, .5)); add(a, b, known); continue; }
      ts.sort((x, y) => x - y); let t0 = 0, last = a;
      for (const t of [...ts, 1]) { if (t - t0 < 1e-7) continue; const q = t === 1 ? b : mix(a, b, t); known = this.has(mix(a, b, (t0 + t) / 2)); add(last, q, known); last = q; t0 = t; }
      known = null;
    }
    return out;
  }
  inside(pts, closed) {
    const s = this.split(pts), r = s.filter(x => x.in).map(x => x.pts);
    if (closed && s.length > 1 && s[0].in && s[s.length - 1].in) { const l = r.pop(); r[0] = l.concat(r[0].slice(1)); }
    return { parts: r, whole: s.length === 1 && s[0].in };
  }
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const len = p => { let l = 0; for (let i = 1; i < p.length; i++) l += hyp(p[i - 1], p[i]); return l; };
const withW = (p, w) => p.map(q => [q[0], q[1], w]);
const shut = p => p.concat([p[0].slice()]);

// ---------- Archimedean spiral ----------
// Outer edge of the bead r = ri + w·θ/2π, inner edge = the previous turn. Clamped to ri and ro, so the first and last
// turn change width and end in exact circles.
function spiral(c, ri, ro, w, a0, fit) {
  const n = Math.max(1, Math.round((ro - ri) / w)), out = []; if (fit) w = (ro - ri) / n;
  if (fit && n === 1) { if (ro - ri < MINW) return []; const r = ri > 0 ? (ri + ro) / 2 : ro / 2, m = Math.max(16, Math.ceil(TAU * r / .3)); for (let i = 0; i <= m; i++) out.push([c[0] + r * Math.cos(a0 + TAU * i / m), c[1] + r * Math.sin(a0 + TAU * i / m), ri > 0 ? ro - ri : ro]); return out; }
  const min = Math.max(.1, w * .25), end = TAU * ((ro - ri) / w + 1);
  for (let t = TAU * min / w; t < end;) {
    const e = Math.min(ro, ri + w * t / TAU), i = Math.max(ri, ri + w * (t / TAU - 1)), r = (e + i) / 2;
    if (e - i < min - 1e-6 && t > TAU) break;
    out.push([c[0] + r * Math.cos(a0 + t), c[1] + r * Math.sin(a0 + t), Math.max(min, e - i), t]);
    t += Math.min(.35, Math.max(.12, Math.sqrt(.03 * r)) / Math.max(r, .05));
  }
  return out;
}

// ---------- one island -> list of lines {p:[[x,y,w]], cl, lv}; higher lv must be printed first ----------
function planIsland(isl, info, o, variant) {
  const W = o.width, outer = toF(isl.o), holes = isl.h.map(toF), L = [], a0 = TAU * .382 * variant;
  const oc = circle(outer), hc = holes.length === 1 ? circle(holes[0]) : null;
  if (oc && (!holes.length || (hc && hyp(hc.c, oc.c) < .08))) { const p = spiral(oc.c, hc ? hc.r : 0, oc.r, W, a0, true); return p.length ? [{ p, cl: false, lv: 0 }] : []; }
  let w = W, levelAt;
  if (info.mode === 'arch') {
    let c = info.c, ri = 0, rest = isl.h.slice(); const k = holes.findIndex(h => inRing(c, h));
    if (k >= 0) { const q = circle(holes[k]); if (q && hyp(q.c, c) < q.r) { c = q.c; ri = q.r; rest.splice(k, 1); } }
    const R = Math.max(...outer.map(p => hyp(p, c))) + W, nw = o.walls;
    let Q = offset([isl.o], -(nw + .35) * w); if (rest.length) Q = bool(CL.ClipType.ctDifference, Q, offset(rest.map(ccw), 1.35 * w));
    const reg = new Region(Q.map(toF));
    for (const p of reg.inside(spiral(c, ri, R, w, a0, false)).parts) if (len(p) > .5 * w) L.push({ p, cl: false, lv: -p[0][3] });
    if (rest.length) { const lim = new Region(offset([isl.o], -(nw + .4) * w).map(toF)); for (const r of offset(rest.map(ccw), .5 * w)) addLoop(L, toF(r), w, lim, null, w); }
    for (let i = nw - 1; i >= 0; i--) for (const r of offset([isl.o], -(i + .5) * w, true)) addLoop(L, toF(r), w, null, -1e7 + i, w);
    levelAt = p => -Math.max(0, (hyp(p, c) - ri) / w) * TAU;
  } else {
    // contours: keep a whole number of lines from the middle to the outline
    let t = info.d; if (holes.length) { const pt = info.c, k = holes.findIndex(h => inRing(pt, h)); if (k >= 0) t = Math.min(...holes[k].map(p => ringDist(p, outer))); }
    if (t > w * .5) w = Math.max(.85 * W, Math.min(1.2 * W, t / Math.max(1, Math.round(t / w))));
    const nh = 3 + variant % 2, keepH = holes.length ? new Region(bool(CL.ClipType.ctDifference, [isl.o], offset(isl.h.map(ccw), (nh + .45) * w)).map(toF)) : null;
    const whole = holes.length ? new Region(bool(CL.ClipType.ctDifference, [isl.o], offset(isl.h.map(ccw), .4 * w)).map(toF)) : null;
    for (let k = 0; ; k++) { const rs = offset([isl.o], -(k + .5) * w, true); if (!rs.length) break; for (const r of rs) addLoop(L, toF(r), w, k ? keepH : whole, (k + .5) * w, w); }
    if (holes.length) { const lim = new Region(offset([isl.o], -1.45 * w).map(toF)); for (let i = 0; i < nh; i++) for (const r of offset(isl.h.map(ccw), (i + .5) * w)) addLoop(L, toF(r), w, lim, 1e6 - i, w); }
    levelAt = p => ringDist(p, outer);
  }
  for (const p of fillers(outer, holes, L, w)) L.push({ p, cl: false, lv: levelAt(p[p.length >> 1]) + 1e-4, fill: true });
  return L;
}
const ccw = p => CL.Clipper.Orientation(p) ? p : p.slice().reverse();
function addLoop(L, r, w, region, lv, W) {
  if (r.length < 3) return; const p = withW(shut(r), w);
  if (!region) { if (len(p) > W) L.push({ p, cl: true, lv }); return; }
  const q = region.inside(p, true); if (q.whole) { if (len(p) > W) L.push({ p, cl: true, lv }); return; }
  for (const x of q.parts) if (len(x) > 1.2 * W) L.push({ p: x, cl: false, lv });
}

// ---------- gap filling: whatever the lines leave open gets one line of matching width along its middle ----------
function fillers(outer, holes, lines, w) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of outer) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const px = Math.max(w / 7, Math.sqrt((x1 - x0) * (y1 - y0) / 1.2e7)); x0 -= 3 * px; y0 -= 3 * px;
  const nx = Math.ceil((x1 - x0) / px) + 4, ny = Math.ceil((y1 - y0) / px) + 4, m = new Uint8Array(nx * ny);
  const rings = [outer, ...holes], cross = Array.from({ length: ny }, () => []);
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { let a = r[j], b = r[i]; if (a[1] > b[1]) [a, b] = [b, a]; for (let y = Math.max(0, Math.ceil((a[1] - y0) / px - .5)); y < ny; y++) { const Y = y0 + (y + .5) * px; if (Y >= b[1]) break; if (Y >= a[1]) cross[y].push(a[0] + (b[0] - a[0]) * (Y - a[1]) / (b[1] - a[1])); } }
  cross.forEach((c, y) => { c.sort((a, b) => a - b); for (let i = 0; i + 1 < c.length; i += 2) m.fill(1, y * nx + Math.ceil((c[i] - x0) / px - .5), y * nx + Math.ceil((c[i + 1] - x0) / px - .5)); });
  const grow = .6 * px;
  for (const l of lines) for (let i = 1; i < l.p.length; i++) {   // erase the bead: capsule, row by row
    const a = l.p[i - 1], b = l.p[i], r = (a[2] + b[2]) / 4 + grow, L = hyp(a, b), ux = L ? (b[0] - a[0]) / L * r : 0, uy = L ? (b[1] - a[1]) / L * r : 0;
    const c = [[a[0] - uy, a[1] + ux], [b[0] - uy, b[1] + ux], [b[0] + uy, b[1] - ux], [a[0] + uy, a[1] - ux]];
    for (let y = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - r - y0) / px - .5)); y < ny; y++) {
      const Y = y0 + (y + .5) * px; if (Y > Math.max(a[1], b[1]) + r) break; let lo = Infinity, hi = -Infinity;
      for (const q of [a, b]) { const d = r * r - (Y - q[1]) ** 2; if (d >= 0) { const s = Math.sqrt(d); lo = Math.min(lo, q[0] - s); hi = Math.max(hi, q[0] + s); } }
      if (L) for (let e = 0; e < 4; e++) { const p = c[e], q = c[(e + 1) % 4]; if ((p[1] > Y) !== (q[1] > Y)) { const X = p[0] + (q[0] - p[0]) * (Y - p[1]) / (q[1] - p[1]); lo = Math.min(lo, X); hi = Math.max(hi, X); } }
      const i0 = Math.max(0, Math.ceil((lo - x0) / px - .5)), i1 = Math.min(nx, Math.floor((hi - x0) / px - .5) + 1); if (i1 > i0) m.fill(0, y * nx + i0, y * nx + i1);
    }
  }
  let act = []; for (let i = 0; i < m.length; i++) if (m[i]) act.push(i); if (!act.length) return [];
  const gap = m.slice(), N = [-nx, -nx + 1, 1, nx + 1, nx, nx - 1, -1, -nx - 1];
  for (let ch = true; ch;) {   // Zhang-Suen thinning, only over gap pixels
    ch = false;
    for (let s = 0; s < 2; s++) {
      const del = [];
      for (const i of act) { let b = 0, a = 0; const v = N.map(d => m[i + d]); for (let k = 0; k < 8; k++) { b += v[k]; if (!v[k] && v[(k + 1) % 8]) a++; } if (b < 2 || b > 6 || a !== 1) continue; if (s ? v[0] * v[2] * v[6] || v[0] * v[4] * v[6] : v[0] * v[2] * v[4] || v[2] * v[4] * v[6]) continue; del.push(i); }
      if (del.length) { ch = true; for (const i of del) m[i] = 0; act = act.filter(i => m[i]); }
    }
  }
  const nb = i => N.filter(d => m[i + d]).map(d => i + d), used = new Set(), out = [];
  const halfW = i => { let best = 99; for (let r = 1; r < best && r < 40; r++) for (let d = -r; d <= r; d++) for (const [a, b] of [[d, r], [d, -r], [r, d], [-r, d]]) { const k = i + a * nx + b; if (!(gap[k] || 0)) { const e = Math.hypot(a, b); if (e < best) best = e; } } return best - .5; };
  // branches of the skeleton at a pixel: 1 = end, 2 = middle of a line, more = junction
  const deg = i => { let a = 0; for (let k = 0; k < 8; k++) if (!m[i + N[k]] && m[i + N[(k + 1) % 8]]) a++; return a; };
  const trace = (s, n) => { const L = [s]; let p = s, c = n; for (;;) { L.push(c); used.add(c); if (deg(c) > 2) break; const q = nb(c).filter(k => k !== p && !used.has(k)), near = nb(p), f = q.find(k => !near.includes(k)) ?? q[0]; if (f == null) break; p = c; c = f; } return L; };
  const starts = [...act.filter(i => deg(i) === 1), ...act.filter(i => deg(i) > 2), ...act];
  for (const s of starts) { for (const n of nb(s)) { if (used.has(n)) continue; used.add(s); emit(trace(s, n)); } }
  function emit(L) {
    const P = []; let W = 0; const st = Math.max(1, Math.round(w * .6 / px));
    for (let k = 0; k < L.length; k += st) P.push(L[Math.min(k, L.length - 1)]); if (P[P.length - 1] !== L[L.length - 1]) P.push(L[L.length - 1]);
    let pts = P.map(i => { const hw = 2 * halfW(i) * px + 2 * grow; W += hw; return [x0 + (i % nx + .5) * px, y0 + (Math.floor(i / nx) + .5) * px, Math.min(1.4 * w, hw)]; });
    for (let it = 0; it < 2; it++) pts = pts.map((p, i) => i && i < pts.length - 1 ? p.map((v, k) => (pts[i - 1][k] + 2 * v + pts[i + 1][k]) / 4) : p);
    let run = []; const flush = () => { if (run.length > 1) { const l = len(run); if (l > 1.4 * w || (l > .7 * w && W / P.length > .6 * w)) out.push(run); } run = []; };
    for (const p of pts) if (p[2] >= .1) run.push([p[0], p[1], Math.max(MINW, p[2])]); else flush(); flush();
  }
  return out;
}

// ---------- order: from the middle outwards, each line next to a finished one ----------
function order(L, W, start) {
  const g = 1.3 * W, grid = new Map(), adj = L.map(() => new Set()), key = (x, y) => (x + 9000) * 20000 + y + 9000;
  L.forEach((l, i) => {
    let acc = 0; const put = q => { const X = Math.floor(q[0] / g), Y = Math.floor(q[1] / g); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const c = grid.get(key(X + a, Y + b)); if (c) for (const e of c) if (e[2] !== i && !adj[i].has(e[2]) && Math.hypot(e[0] - q[0], e[1] - q[1]) < 1.3 * W) { adj[i].add(e[2]); adj[e[2]].add(i); } } const k = key(X, Y), c = grid.get(k); if (c) c.push([q[0], q[1], i]); else grid.set(k, [[q[0], q[1], i]]); };
    put(l.p[0]); for (let k = 1; k < l.p.length; k++) { const a = l.p[k - 1], b = l.p[k], d = hyp(a, b); let t = .5 * W - acc; while (t < d) { put(mix(a, b, t / d)); t += .5 * W; } acc = d - (t - .5 * W); } put(l.p[l.p.length - 1]);
  });
  const wait = L.map((l, i) => { let n = 0; if (l.lv != null) for (const j of adj[i]) if (L[j].lv != null && L[j].lv > l.lv + 1e-9) n++; return n; });
  const done = new Uint8Array(L.length), touch = new Uint8Array(L.length), ready = new Set(L.map((_, i) => i).filter(i => !wait[i])), seq = []; let cur = start;
  while (ready.size) {
    let best = null;
    for (const i of ready) {
      const l = L[i]; let d, at;
      if (l.cl) { d = Infinity; for (let k = 1; k < l.p.length; k++) { const a = l.p[k - 1], b = l.p[k], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, t = q && cur ? Math.max(0, Math.min(1, ((cur[0] - a[0]) * dx + (cur[1] - a[1]) * dy) / q)) : 0, e = cur ? Math.hypot(cur[0] - a[0] - dx * t, cur[1] - a[1] - dy * t) : 0; if (e < d) { d = e; at = [k, t]; } } }
      else { const a = cur ? hyp(cur, l.p[0]) : 0, b = cur ? hyp(cur, l.p[l.p.length - 1]) : 1; d = Math.min(a, b); at = b < a; }
      const cost = (touch[i] ? 0 : 1e6) + (seq.length ? d : -(l.lv ?? -1e9));
      if (!best || cost < best.cost) best = { cost, i, at };
    }
    const { i, at } = best, l = L[i]; let p;
    if (l.cl) { const r = l.p.slice(0, -1), s = mix(l.p[at[0] - 1], l.p[at[0]], at[1]); p = [s, ...r.slice(at[0]), ...r.slice(0, at[0]), s.slice()]; p = trimEnd(p.filter((q, k) => !k || hyp(q, p[k - 1]) > 1e-4), .4 * W); }
    else p = (at ? l.p.slice().reverse() : l.p);
    p = p.map(q => [q[0], q[1], q[2]]); seq.push({ p, touch: !!touch[i] }); done[i] = 1; ready.delete(i); cur = p[p.length - 1];
    for (const j of adj[i]) { touch[j] = 1; if (!done[j] && l.lv != null && L[j].lv != null && l.lv > L[j].lv + 1e-9 && --wait[j] === 0) ready.add(j); }
  }
  return seq;
}
function trimEnd(p, d) { p = p.slice(); while (p.length > 2) { const a = p[p.length - 2], b = p[p.length - 1], l = hyp(a, b); if (l > d) { p[p.length - 1] = mix(b, a, d / l); break; } d -= l; p.pop(); } return p; }

// One layer: runs of [x, y, w, touch] printed without a break; islands one after another
export function planLayer(isls, infos, o, variant, first) {
  const runs = []; let cur = null;
  if (first && o.brim > 0) { const n = Math.round(o.brim / o.width); for (let i = n - 1; i >= 0; i--) for (const r of offset(isls.map(e => e.o), (i + .5) * o.width)) if (CL.Clipper.Orientation(r)) runs.push({ p: withW(shut(toF(r)), o.width).map(q => [...q, 1]), brim: true }); }
  if (o.line) return [...runs, ...planLine(isls, infos, o, variant, variant % 2)];
  const reg = new Region(flat(isls).map(toF)), plans = isls.map((e, i) => ({ L: planIsland(e, infos[i], o, variant), c: infos[i].c })).filter(x => x.L.length);
  while (plans.length) {
    let k = 0; if (cur) plans.forEach((p, i) => { if (hyp(p.c, cur) < hyp(plans[k].c, cur)) k = i; });
    const { L } = plans.splice(k, 1)[0];
    let run = null;
    for (const s of order(L, o.width, null)) {
      const q = s.p.map(v => [v[0], v[1], v[2], s.touch ? 1 : 0]); cur = q[q.length - 1];
      if (run) { const e = run.p[run.p.length - 1], d = hyp(e, q[0]); if (d < 2.2 * o.width && [.25, .5, .75].every(t => reg.has(mix(e, q[0], t)))) { if (d > 1e-3) run.p.push([q[0][0], q[0][1], Math.min(.6 * o.width, q[0][2]), 1]); run.p.push(...q.slice(1)); continue; } }
      runs.push(run = { p: q });
    }
  }
  return runs;
}
// Marks parts hanging over nothing: every point gets [x, y, w, touch, air] (values describe the segment ending there)
export function markAir(runs, isls, prev) {
  const all = e => e.flatMap(x => [x.o, ...x.h]); let over = [];
  if (prev) { over = bool(CL.ClipType.ctDifference, all(isls), offset(all(prev), .12)); if (over.length) over = offset(offset(over, -.05), .05); }
  const reg = over.length ? new Region(over.map(toF)) : null;
  return runs.map(r => {
    const b = []; if (!reg) r.p.forEach(q => b.push(...q, 0));
    else { b.push(...r.p[0], 0); for (const s of reg.split(r.p)) for (const q of s.pts.slice(1)) b.push(q[0], q[1], q[2], q[3] > 0 ? 1 : 0, s.in ? 1 : 0); }
    return Float32Array.from(b);
  });
}

// ---------- layer overview: spiral centres and pattern, steady from layer to layer ----------
export function analyse(layers, o) {
  if (o.line) return lineInfo(layers, o);
  const memo = new Map(), info = layers.map(isls => isls.map(e => {
    const k = hash([e.o, ...e.h]); if (memo.has(k)) return { ...memo.get(k) };
    const r = toF(e.o), oc = circle(r), p = oc ? { c: oc.c, d: oc.r } : pole(r), R = Math.max(...r.map(q => hyp(q, p.c))), hole = e.h.map(toF).find(h => inRing(p.c, h)), v = { c: p.c, d: p.d, f: p.d < 1.6 * o.width || (hole && !circle(hole)) ? 0 : p.d / R }; memo.set(k, v); return { ...v };
  }));
  const med = a => { a = a.slice().sort((x, y) => x - y); return a[a.length >> 1]; }, WIN = 20;
  const chain = (li, i, dir) => { const out = []; let c = info[li][i]; for (let k = li + dir; k >= 0 && k < info.length && Math.abs(k - li) <= WIN; k += dir) { const n = info[k].find(x => hyp(x.c, c.c) < .35 * Math.min(x.d, c.d) && x.f >= .5 * c.f && x.f <= 2 * c.f); if (!n) break; out.push(n); c = n; } return out; };
  return info.map((L, li) => L.map((v, i) => {
    const G = [v, ...chain(li, i, -1), ...chain(li, i, 1)]; let mode = o.pattern; if (mode === 'auto') mode = med(G.map(x => x.f)) >= .42 ? 'arch' : 'contour';
    const c = o.center ? o.center.slice() : [med(G.map(x => x.c[0])), med(G.map(x => x.c[1]))].map(x => Math.round(x * 100) / 100);
    return { mode, c: mode === 'arch' ? c : v.c, d: v.d };
  }));
}
export function hash(paths) { let a = 7, b = 99991, n = 0; for (const p of paths) for (const q of p) { a = Math.imul(a ^ q.X, 16777619); b = Math.imul(b ^ q.Y, 2246822519) + a | 0; n++; } return a + '_' + b + '_' + n; }
const flat = isls => isls.flatMap(e => [e.o, ...e.h]);
// Layers with the same outline share one plan
export function makeJobs(layers, info, o) {
  if (o.vase) layers = layers.slice(0, o.bottom);
  const H = layers.map(l => hash(flat(l))), jobs = new Map();
  layers.forEach((isls, li) => {
    if (!isls.length) return; const v = li % 4, first = li === 0, k = [H[li], v, first && o.brim > 0, JSON.stringify(info[li])].join('|');
    if (!jobs.has(k)) jobs.set(k, { isls, info: info[li], v, first, use: [] });
    jobs.get(k).use.push({ li, prev: li && H[li] !== H[li - 1] ? layers[li - 1] : null });
  });
  return [...jobs.values()];
}
export function runJob(j, o) { const runs = planLayer(j.isls, j.info, o, j.v, j.first), brim = runs.filter(r => r.brim).length; let same = null; return j.use.map(u => ({ li: u.li, brim, runs: u.prev ? markAir(runs, j.isls, u.prev) : (same ||= markAir(runs, j.isls, null)) })); }

// ---------- one line: the whole solid layer as a single path ----------
// Every layer is filled with closed loops (offsets of outline and holes). Neighbouring loops are joined by opening both
// next to each other and linking the ends, which turns the loops of any connected section into one closed line. It starts
// and ends at the same spot, inside the part, so the next layer goes on right above it without a travel move.
export function smooth(layers, d) { if (!(d > .02)) return layers; return layers.map(isls => islands(offset(offset(offset(isls.flatMap(e => [ccw(e.o), ...e.h.map(cw)]), d / 2), -d), d / 2))); }
const cw = p => CL.Clipper.Orientation(p) ? p.slice().reverse() : p;
class Loop {
  constructor(p, lv) { this.p = shut(p); this.lv = lv; this.c = [0]; for (let i = 1; i < this.p.length; i++) this.c.push(this.c[i - 1] + hyp(this.p[i - 1], this.p[i])); this.L = this.c[this.c.length - 1]; this.cuts = []; }
  seg(s) { let a = 0, b = this.c.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (this.c[m] <= s) a = m; else b = m; } return a; }
  at(s) { s = ((s % this.L) + this.L) % this.L; const i = this.seg(s), l = this.c[i + 1] - this.c[i]; return mix(this.p[i], this.p[i + 1], l ? (s - this.c[i]) / l : 0); }
  find(q) { let bd = Infinity, s = 0; for (let i = 1; i < this.p.length; i++) { const a = this.p[i - 1], b = this.p[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0, d = Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dy * t); if (d < bd) { bd = d; s = this.c[i - 1] + t * Math.sqrt(l); } } return { d: bd, s }; }
  // travel along the loop from its entry: t0..t1
  part(t0, t1) { const out = [this.at(this.e + this.dir * t0)], a = this.e + this.dir * t0, n = t1 - t0; if (n <= 0) return out; const L = this.L, S0 = ((a % L) + L) % L, k = this.p.length - 1; let i = this.seg(S0); const v = [];
    if (this.dir > 0) for (let j = 1; j <= k + 1; j++) { const q = i + j, d = this.c[q % k] + Math.floor(q / k) * L - S0; if (d >= n) break; if (d > 1e-6) v.push(this.p[q % k]); }
    else for (let j = 0; j <= k + 1; j++) { const q = i - j, d = S0 - (this.c[((q % k) + k) % k] + Math.floor(q / k) * L); if (d >= n) break; if (d > 1e-6) v.push(this.p[((q % k) + k) % k]); }
    return out.concat(v, [this.at(this.e + this.dir * t1)]); }
}
function lineIsland(isl, info, o, variant) {
  const outer = toF(isl.o), holes = isl.h.map(toF), src = [ccw(isl.o), ...isl.h.map(cw)], W = o.width, deep = info.d; let w = W;
  if (deep > W * .5) w = Math.max(.85 * W, Math.min(1.2 * W, deep / Math.max(1, Math.round(deep / W))));
  else w = Math.max(.2, deep);   // wall about one line thick: two thin lines, there and back
  const loops = [], reg = new Region([outer, ...holes]);
  for (let k = 0; ; k++) { const rs = offset(src, -(k + .5) * w); if (!rs.length) break; for (const r of rs) { const q = simplify(toF(r), .008), l = new Loop(q, k); if (l.L > 1.2 * w) loops.push(l); } }
  for (let i = loops.length; i--;) if (loops[i].lv && loops[i].L < 2.8 * w && loops.length > 1) loops.splice(i, 1);   // too small to open; the lines around take over its plastic
  if (!loops.length) { // thinner than a line: single strokes along the middle
    return fillers(outer, holes, [], W * 2).map(p => p.map(q => [q[0], q[1], Math.min(q[2], 2 * W)]));
  }
  // which loops lie next to each other
  const lim = 2.2 * w, grid = new Map(), key = (x, y) => (x + 9000) * 20000 + y + 9000; loops.forEach(l => l.adj = new Map());
  loops.forEach((l, i) => { const n = Math.max(3, Math.ceil(l.L / (.6 * w))); for (let j = 0; j < n; j++) { const q = l.at(l.L * j / n), X = Math.floor(q[0] / lim), Y = Math.floor(q[1] / lim); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const e of grid.get(key(X + a, Y + b)) || []) if (e[2] !== i) { const d = Math.hypot(e[0] - q[0], e[1] - q[1]); if (d < lim && d < (l.adj.get(e[2]) ?? 99)) { l.adj.set(e[2], d); loops[e[2]].adj.set(i, d); } } const k = key(X, Y), c = grid.get(k); if (c) c.push([q[0], q[1], i]); else grid.set(k, [[q[0], q[1], i]]); } });
  const left = new Set(loops.keys()), g = w, plan = (l, e, dir, T) => { l.e = e; l.dir = dir; l.T = T; };
  // open parent A and child B next to each other; the child runs the long way round, so the two links never cross
  const tryCut = (A, B, thr, bridge) => {
    const inner = B.lv > A.lv, step = .4 * w, lo = .55 * g + .2 * w, hi = A.T - lo, n = Math.floor((hi - lo) / step); if (n < 0 || B.L < 2.2 * w) return false; const skip = Math.min(n, Math.round(variant * 2.2 * w / step));
    let best = null;
    for (let j = 0; j <= n; j++) {
      const m = j + skip <= n ? j + skip : n - j, t = inner ? lo + m * step : hi - m * step; if (A.cuts.some(c => Math.abs(c.t - t) < g + .75 * w)) continue;
      const pa = A.at(A.e + A.dir * (t - g / 2)), pb = A.at(A.e + A.dir * (t + g / 2)), a = B.find(pa); if (a.d > thr) continue; const b = B.find(pb); if (b.d > thr) continue;
      const f = ((b.s - a.s) % B.L + B.L) % B.L, sh = Math.min(f, B.L - f); if (sh < .35 * w || sh > 2.2 * w || sh > .45 * B.L) continue;
      const c = { t, B, a: a.s, dir: f < B.L - f ? -1 : 1, T: B.L - sh, d: a.d + b.d };
      if (bridge) { if (best && best.d <= c.d) continue; const qa = B.at(a.s), qb = B.at(b.s); if (![.2, .4, .6, .8].every(k => reg.has(mix(pa, qa, k)) && reg.has(mix(pb, qb, k)))) continue; best = c; continue; }
      best = c; break;
    }
    if (!best) return false; A.cuts.push(best); plan(B, best.a, best.dir, best.T); return true;
  };
  const roots = []; let s = info.s;
  while (left.size) {
    let k = -1, bd = Infinity, at = 0; for (const i of left) { const l = loops[i], f = l.find(s), d = f.d + (l.L < 4 * w ? 3 * w : 0); if (d < bd) { bd = d; k = i; at = f.s; } }
    const root = loops[k]; left.delete(k); plan(root, at, 1, Math.max(.5 * root.L, root.L - .8 * w)); roots.push(root);
    const done = [k]; let q = [k];
    const grow = thr => { while (q.length) { const i = q.shift(), A = loops[i]; for (const [j] of [...A.adj].sort((x, y) => x[1] - y[1])) if (left.has(j) && tryCut(A, loops[j], thr)) { left.delete(j); done.push(j); q.push(j); } } };
    grow(1.25 * w);
    for (let go = true; go && left.size;) { // looser: wide gaps, then narrow necks
      go = false;
      for (const thr of [1.6 * w, 2.2 * w]) { for (const i of done.slice()) { const A = loops[i]; for (const [j] of A.adj) if (left.has(j) && tryCut(A, loops[j], thr)) { left.delete(j); done.push(j); q.push(j); go = true; } } if (go) break; }
      if (go) { grow(1.25 * w); continue; }
      let near = null; for (const j of left) for (const i of done) { let d = Infinity; const B = loops[j], n = Math.min(60, Math.ceil(B.L / w)); if (B.lv || loops[i].lv) continue; for (let m = 0; m < n; m++) d = Math.min(d, loops[i].find(B.at(B.L * m / n)).d); if (!near || d < near.d) near = { d, i, j }; }
      if (near && near.d < 25 * w && tryCut(loops[near.i], loops[near.j], near.d + 1.5 * w, true)) { left.delete(near.j); done.push(near.j); q.push(near.j); go = true; grow(1.25 * w); }
    }
  }
  const walk = (A, out) => { let t = 0; for (const c of A.cuts.sort((x, y) => x.t - y.t)) { out.push(...A.part(t, c.t - g / 2)); walk(c.B, out); t = c.t + g / 2; } out.push(...A.part(t, A.T)); return out; };
  const paths = roots.map(R => { const p = walk(R, []), o = [p[0]]; for (const q of p) if (hyp(q, o[o.length - 1]) > .004) o.push(q); return o; });
  return balance(outer, holes, paths, w);
}
// Exact amount of plastic: gaps between lines go to the nearest stretch of line as extra width, overlaps are taken off
function balance(outer, holes, paths, w) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of outer) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const px = Math.max(w / 8, Math.sqrt((x1 - x0) * (y1 - y0) / 6e6)); x0 -= 3 * px; y0 -= 3 * px; const nx = Math.ceil((x1 - x0) / px) + 4, ny = Math.ceil((y1 - y0) / px) + 4, lab = new Int32Array(nx * ny).fill(-2);
  for (let y = 0; y < ny; y++) { const Y = y0 + (y + .5) * px, c = []; for (const r of [outer, ...holes]) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i]; if ((a[1] > Y) !== (b[1] > Y)) c.push(a[0] + (b[0] - a[0]) * (Y - a[1]) / (b[1] - a[1])); } c.sort((a, b) => a - b); for (let i = 0; i + 1 < c.length; i += 2) lab.fill(-1, y * nx + Math.ceil((c[i] - x0) / px - .5), y * nx + Math.ceil((c[i + 1] - x0) / px - .5)); }
  // bins of about w along all paths
  const bins = [], P = paths.map(p => { const q = [p[0]]; for (let i = 1; i < p.length; i++) { const n = Math.max(1, Math.ceil(hyp(p[i - 1], p[i]) / (2 * w))); for (let k = 1; k <= n; k++) q.push(mix(p[i - 1], p[i], k / n)); } return q; }), segs = [];
  P.forEach((p, pi) => { let b = -1, acc = Infinity; for (let i = 1; i < p.length; i++) { if (acc >= w) { bins.push({ l: 0, a: 0, pi }); b = bins.length - 1; acc = 0; } const l = hyp(p[i - 1], p[i]); acc += l; bins[b].l += l; segs.push([p[i - 1], p[i], b]); } });
  const R = w / 2, A = px * px;
  for (const [a, b, id] of segs) { const L = hyp(a, b) || 1e-9, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    for (let y = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - R - y0) / px - .5)); y < ny; y++) { const Y = y0 + (y + .5) * px; if (Y > Math.max(a[1], b[1]) + R) break;
      for (let x = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - R - x0) / px - .5)); x < nx; x++) { const X = x0 + (x + .5) * px; if (X > Math.max(a[0], b[0]) + R) break; const i = y * nx + x, v = lab[i]; if (v === -2) continue; const s = (X - a[0]) * ux + (Y - a[1]) * uy, t = Math.max(0, Math.min(L, s)), dx = X - a[0] - ux * t, dy = Y - a[1] - uy * t; if (dx * dx + dy * dy > R * R) continue; if (v < 0) lab[i] = id; else if (Math.abs(v - id) > 1 && s >= 0 && s <= L) bins[id].a -= A; } } }
  let q = []; for (let i = 0; i < lab.length; i++) if (lab[i] === -1) q.push(i);   // open spots, filled from their edges
  while (q.length) { const set = [], rest = []; for (const i of q) { const v = Math.max(lab[i - 1], lab[i + 1], lab[i - nx], lab[i + nx]); if (v >= 0) set.push(i, v); else rest.push(i); } if (!set.length) break; for (let k = 0; k < set.length; k += 2) { lab[set[k]] = set[k + 1]; bins[set[k + 1]].a += A; } q = rest; }
  const ex = bins.map((b, i) => { let a = 0, l = 0; for (const [d, f] of [[-1, .5], [0, 1], [1, .5]]) { const c = bins[i + d]; if (c && c.pi === b.pi) { a += c.a * f; l += c.l * f; } } return Math.max(-.55 * w, Math.min(.8 * w, a / Math.max(l, .3 * w))); });
  let si = 0; return P.map(p => { const o = [[p[0][0], p[0][1], w]]; for (let i = 1; i < p.length; i++) o.push([p[i][0], p[i][1], w + ex[segs[si++][2]]]); o[0][2] = o[1] ? o[1][2] : w; return o; });
}
// Start spots from the top down: the same place as long as it stays inside the part, so that layers join without travel
function lineInfo(layers, o) {
  const w = o.width, info = Array(layers.length); let up = [];
  for (let li = layers.length - 1; li >= 0; li--) {
    const here = info[li] = layers[li].map(e => { const rings = [toF(e.o), ...e.h.map(toF)], P = pole(rings[0], rings.slice(1)); let d = P.d; if (rings.length > 1) { const m = pole(rings[0]).c, k = rings.findIndex((r, i) => i && inRing(m, r)); if (k > 0) d = Math.min(d, Math.min(...rings[k].map(p => ringDist(p, rings[0]))) / 2); } return { d, c: P.c, s: P.c, n: 1, rings }; });
    for (const h of here) {
      const reg = new Region(h.rings); let b = null;
      for (const u of up) { const ins = reg.has(u.s), d = Math.min(...h.rings.map(r => ringDist(u.s, r))), off = ins ? 0 : d; if (off < 3 * w && (!b || u.n > b.u.n)) b = { u, ins, d }; }
      if (b) { h.n = b.u.n + 1; h.s = b.u.s; if (!b.ins || b.d < .5 * w) { let q = null; for (const r of h.rings) { const l = new Loop(r, 0), f = l.find(b.u.s); if (!q || f.d < q.d) q = { d: f.d, p: l.at(f.s) }; } const v = [h.c[0] - q.p[0], h.c[1] - q.p[1]], n = Math.hypot(...v) || 1, k = Math.min(1, w / n), t = [q.p[0] + v[0] * k, q.p[1] + v[1] * k]; h.s = reg.has(t) ? t : q.p; } }
    }
    up = here;
  }
  return info.map((L, li) => L.map((h, i) => ({ d: Math.round(h.d * 100) / 100, s: h.s.map(v => Math.round(v * 100) / 100) })));
}
function planLine(isls, infos, o, variant, odd) {
  const idx = isls.map((_, i) => i).sort((a, b) => infos[a].s[0] - infos[b].s[0] || infos[a].s[1] - infos[b].s[1]); if (odd) idx.reverse();
  return idx.flatMap(i => lineIsland(isls[i], infos[i], o, variant)).filter(p => p.length > 1).map(p => ({ p: p.map(q => [...q, 1]) }));
}

// ---------- vase mode ----------
// Above the solid bottom the wall is one line that climbs without a break. Over each turn the path moves from the
// outline below to the outline of its own layer, z rises by one layer. The first turn starts with no flow (wedge on the
// flat bottom), the last one is level and runs out to nothing. Where a layer has several separate outlines the line has
// to break: these layers get plain closed rings.
export function vase(layers, o, from) {
  const w = o.width, LH = o.layer, d = Math.max(0, o.detail), out = [], info = { spirals: 0, split: [], jump: [], thin: [] };
  const rings = layers.map((isls, li) => {
    if (li < from - 1 || !isls.length) return [];
    let P = bool(CL.ClipType.ctUnion, isls.map(e => e.o), []).filter(p => CL.Clipper.Orientation(p));   // outer outlines only, holes are ignored
    if (d > .02) { P = offset(offset(offset(P, d / 2), -d), d / 2); }                                    // drop bumps and slots smaller than the detail
    return offset(P, -w / 2).filter(p => CL.Clipper.Orientation(p)).map(p => simplify(toF(p), Math.min(.04, Math.max(.008, d * .1)))).filter(p => p.length > 2 && len(shut(p)) > 4 * w);
  });
  const linked = (a, b) => a && b && a.length === 1 && b.length === 1 && bool(CL.ClipType.ctIntersection, [toI(a[0])], [toI(b[0])]).length > 0;
  let cur = null, open = false;
  for (let li = from; li < layers.length; li++) {
    const R = rings[li], below = li ? rings[li - 1] : null, z0 = li * LH, z1 = z0 + LH, L = { li, runs: [], brim: 0, cont: [], z: [], f: [] };
    const floor = li === from && li ? new Region(layers[li - 1].flatMap(e => [toF(e.o), ...e.h.map(toF)])) : null, near = below && below.length ? nearest(below, 2 * w) : null;
    let far = 0;
    const turn = (ring, z, f, morph) => {   // one closed turn as arrays; z(s) and flow(s) over the share s of the turn
      const p = from0(ring, cur), T = len(p), pts = [], zz = [], ff = []; let l = 0;
      for (let i = 0; i < p.length; i++) {
        const dd = i ? hyp(p[i - 1], p[i]) : 0; l += dd; const t = T ? l / T : 1, q = near ? near(p[i]) : null, b = morph && q ? mix(q.p, p[i], t) : p[i];
        const air = li === 0 || (floor && floor.has(p[i])) || (q && q.d < .9 * w) ? 0 : 1; if (air) far += dd; pts.push(b[0], b[1], w, 1, air); zz.push(z(t)); ff.push(f(t));
      }
      cur = [pts[pts.length - 5], pts[pts.length - 4]]; return { pts, zz, ff };
    };
    const put = (t, cont) => { L.runs.push(Float32Array.from(t.pts)); L.z.push(t.zz); L.f.push(t.ff); L.cont.push(cont); };
    if (!R.length) { if (layers[li].length) info.thin.push(li); open = false; out[li] = null; continue; }
    if (R.length > 1 || li === 0) { // flat closed rings
      if (R.length > 1) info.split.push(li); const rest = R.slice();
      while (rest.length) { let k = 0; if (cur) rest.forEach((x, i) => { if (ringDist(cur, x) < ringDist(cur, rest[k])) k = i; }); put(turn(rest.splice(k, 1)[0], () => z1, () => 1, false), false); }
      open = false;
    } else {
      const start = !open, end = !linked(R, rings[li + 1]); if (start) info.spirals++;
      put(turn(R[0], t => z0 + LH * t, start ? t => t : () => 1, !start), !start);
      if (end) put(turn(R[0], () => z1, t => 1 - t, false), true);
      open = !end;
    }
    if (far > 2 * w) info.jump.push(li); out[li] = L;
  }
  return { layers: out, info };
}
// Ring as a closed polyline that starts next to a point, long edges divided so that z and shape change evenly
function from0(r, at) {
  let k = 0, t = 0; if (at) { let bd = Infinity; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, u = q ? Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / q)) : 0, e = Math.hypot(at[0] - a[0] - dx * u, at[1] - a[1] - dy * u); if (e < bd) { bd = e; k = i; t = u; } } }
  const s = mix(r[k], r[(k + 1) % r.length], t), p = [s, ...r.slice(k + 1), ...r.slice(0, k + 1), s], o = [s];
  for (let i = 1; i < p.length; i++) { const a = o[o.length - 1], l = hyp(a, p[i]); if (l < 1e-3) continue; const n = Math.ceil(l / 2); for (let j = 1; j <= n; j++) o.push(j === n ? p[i] : mix(a, p[i], j / n)); }
  if (hyp(o[o.length - 1], s) > 1e-9) o.push(s); return o;
}
// Nearest point on a set of rings within a limit, looked up in a grid
function nearest(rs, lim) {
  const m = new Map(), key = (x, y) => (x + 9000) * 20000 + y + 9000;
  for (const r of rs) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], n = Math.max(1, Math.ceil(hyp(a, b) / lim)); for (let j = 0; j < n; j++) { const p = mix(a, b, j / n), q = mix(a, b, (j + 1) / n), ks = new Set([key(Math.floor(p[0] / lim), Math.floor(p[1] / lim)), key(Math.floor(q[0] / lim), Math.floor(q[1] / lim))]); for (const k of ks) { const c = m.get(k); if (c) c.push([p, q]); else m.set(k, [[p, q]]); } } }
  return p => { const X = Math.floor(p[0] / lim), Y = Math.floor(p[1] / lim); let bd = lim, best = null; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const [u, v] of m.get(key(X + a, Y + b)) || []) { const dx = v[0] - u[0], dy = v[1] - u[1], q = dx * dx + dy * dy, t = q ? Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / q)) : 0, c = [u[0] + dx * t, u[1] + dy * t], d = hyp(p, c); if (d < bd) { bd = d; best = c; } } return best && { p: best, d: bd }; };
}
// Douglas-Peucker on a closed ring
function simplify(r, tol) {
  if (r.length < 5) return r; let k = 0; r.forEach((p, i) => { if (hyp(p, r[0]) > hyp(r[k], r[0])) k = i; });
  const dp = p => { const keep = new Uint8Array(p.length), st = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1; while (st.length) { const [a, b] = st.pop(); let m = 0, i = -1; for (let j = a + 1; j < b; j++) { const e = segDist(p[j], p[a], p[b]); if (e > m) { m = e; i = j; } } if (m > tol) { keep[i] = 1; st.push([a, i], [i, b]); } } return p.filter((_, j) => keep[j]); };
  return [...dp(r.slice(0, k + 1)).slice(0, -1), ...dp([...r.slice(k), r[0]]).slice(0, -1)];
}

// ---------- G-code ----------
const FA = Math.PI * .875 ** 2;
export function gcode(layers, o, name) {
  const P = o.printer, out = [], LH = o.layer, RET = o.retract.toFixed(2), RF = Math.round(o.retractSpeed * 60), TF = o.travel * 60, st = { t: 0, e: 0, starts: 0, air: 0, airLayers: [] };
  const xy = (x, y) => `X${(x + o.dx).toFixed(3)} Y${(y + o.dy).toFixed(3)}`; let pos = null, ret = true, fan = -1;
  const setFan = f => { if (f !== fan) { out.push(f ? `M106 S${Math.round(f * 2.55)}` : 'M107'); fan = f; } };
  const n = layers.length;
  layers.forEach((L, li) => {
    if (!L) return; const z = (li + 1) * LH; let tt = 0, airLen = 0, total = 0, lonely = 0;
    const base = li ? o.speed : Math.min(o.speed, o.firstSpeed);
    const speeds = L.runs.map((r, ri) => { const v = []; for (let i = 5; i < r.length; i += 5) { const l = Math.hypot(r[i] - r[i - 5], r[i + 1] - r[i - 4]); let s = r[i + 4] ? Math.min(o.airSpeed, base) : base; if (li && s === base && L.edge && L.edge[ri][i / 5]) s = Math.min(s, o.outerSpeed); v.push(l, s); tt += l / s; total += l; if (r[i + 4]) { airLen += l; if (!r[i + 3]) lonely += l; } } return v; });
    if (lonely > .5 && !L.z) { st.airLayers.push(li); st.air += lonely; }
    if (o.line && airLen > .2 * total) (st.over ||= []).push(li);
    out.push(`;LAYER:${li}`, `;Z:${z.toFixed(2)}`, `;HEIGHT:${LH}`); if (li === 1 && o.temp !== o.firstTemp) out.push(`M104 S${o.temp}`);
    setFan(li === 0 ? 0 : L.z ? (airLen > .05 * total || tt < o.minLayer ? o.fanMax : o.fan) : airLen > .05 * total || tt < o.minLayer ? o.fanMax : o.fan);
    const f = tt < o.minLayer ? Math.max(tt / o.minLayer, Math.min(1, 6 / base)) : 1;
    if (L.z) { // vase wall: z climbs with the line, no waiting; the bead has round sides, so the wall comes out as wide as set
      const area = o.width > LH ? LH * (o.width - LH) + Math.PI * LH * LH / 4 : o.width * LH;
      L.runs.forEach((r, ri) => {
        const Z = L.z[ri], Q = L.f[ri];
        if (!L.cont[ri]) { const p = [r[0], r[1]]; if (!ret) out.push(`G1 E-${RET} F${RF}`); out.push(`G1 Z${(Math.max(Z[0], z) + .3).toFixed(2)} F600`, `G0 ${xy(...p)} F${TF}`, `G1 Z${Math.max(Z[0], .1).toFixed(3)} F600`, `G1 E${RET} F${RF}`); ret = false; st.starts++; st.wallStarts = (st.wallStarts || 0) + 1; st.t += (pos ? hyp(p, pos) : 99) / (o.travel * .7) + .4; }
        if (!ri) out.push(';TYPE:External perimeter', `;WIDTH:${o.width}`);
        for (let i = 5, k = 1; i < r.length; i += 5, k++) {
          const l = speeds[ri][2 * k - 2]; if (l < 1e-4) continue; const s = Math.max(Math.min(6, speeds[ri][2 * k - 1]), speeds[ri][2 * k - 1] * f), e = l * area * (Q[k] + Q[k - 1]) / 2 * o.flow / FA; st.t += l / s; st.e += e;
          out.push(`G1 ${xy(r[i], r[i + 1])} Z${Z[k].toFixed(3)} E${e.toFixed(5)} F${Math.round(s * 60)}`);
        }
        pos = [r[r.length - 5], r[r.length - 4]];
      });
      return;
    }
    L.runs.forEach((r, ri) => {
      const p = [r[0], r[1]], d = pos ? hyp(p, pos) : 99, far = d > 3;
      if (o.line && !ret && d < 3.2 * o.width) { // straight on into the next layer
        const e = d * o.width * LH * o.flow / FA; out.push(d > .02 ? `G1 ${xy(...p)} Z${z.toFixed(2)} E${e.toFixed(5)} F${Math.round(Math.max(5, base * f) * 60)}` : `G1 Z${z.toFixed(2)} F600`, ';TYPE:Perimeter'); st.e += e;
      } else {
      if (st.starts && ri >= L.brim && (st.breaks ||= []).at(-1) !== li) st.breaks.push(li);
      if (!ret) out.push(`G1 E-${RET} F${RF}`); if (far) out.push(`G1 Z${(z + .3).toFixed(2)} F600`);
      out.push(`G0 ${xy(...p)} F${TF}`, `G1 Z${z.toFixed(2)} F600`, `G1 E${RET} F${RF}`, `;TYPE:${ri < L.brim ? 'Skirt/Brim' : 'Perimeter'}`); ret = false; st.starts++; st.t += d / (o.travel * .7) + .25; }
      const v = speeds[ri]; let lw = 0;
      for (let i = 5, k = 0; i < r.length; i += 5, k += 2) {
        const l = v[k]; if (l < 1e-4) continue; const s = Math.max(Math.min(6, v[k + 1]), v[k + 1] * f), e = l * r[i + 2] * LH * o.flow / FA; st.t += l / s; st.e += e;
        if (Math.abs(r[i + 2] - lw) > .02) { lw = r[i + 2]; out.push(`;WIDTH:${lw.toFixed(3)}`); }
        out.push(`G1 ${xy(r[i], r[i + 1])} E${e.toFixed(5)} F${Math.round(s * 60)}`);
      }
      pos = [r[r.length - 5], r[r.length - 4]];
    });
    const wait = o.minLayer - tt / f;
    if (wait > .5 && li < n - 1 && !o.line) { out.push(`G1 E-${RET} F${RF}`, `G1 Z${(z + .6).toFixed(2)} F600`); ret = true; const px = Math.min(o.bed[0] - 5, Math.max(...L.runs.map(r => Math.max(r[0], r[r.length >> 1]))) + o.dx + 25) - o.dx; pos = [px, pos[1]]; out.push(`G0 ${xy(...pos)} F${TF}`, `G4 P${Math.round(wait * 1000)}`); st.t += wait; }
  });
  const pu = P.purge, pl = Math.hypot(pu[2] - pu[0], pu[3] - pu[1]), pe = pl * .5 * .28 / FA, top = n * LH; st.t = st.t * 1.08 + 15; st.e += pe;
  const head = [';FLAVOR:Marlin', `;TIME:${Math.round(st.t)}`, `;Filament used: ${(st.e / 1000).toFixed(3)}m`, `;Layer height: ${LH}`, `;MESH:${name}`, `; SpiralSlicer, ${P.name}, line width ${o.width}, ${o.vase ? `vase mode, detail ${o.detail} mm, ${o.bottom} solid bottom layers` : `${o.line ? `one line, detail ${o.detail} mm` : `pattern ${o.pattern}`}, solid, printed from the middle outwards`}`,
    `M140 S${o.bedTemp}`, 'M104 S150', 'G90', 'M83', 'M220 S100', 'M221 S100', ...(P.la ? [`M900 K${P.la.toFixed(2)}`] : []), 'G28', `M190 S${o.bedTemp}`, `M109 S${o.firstTemp}`, 'M107', 'G1 Z2 F600', `G0 X${pu[0]} Y${pu[1]} F6000`, 'G1 Z0.28 F600', ';WIDTH:0.5', `G1 X${pu[2]} Y${pu[3]} E${pe.toFixed(4)} F1200`, `G1 E-${RET} F${RF}`, 'G1 Z1.2 F600', `;LAYER_COUNT:${n}`];
  const tail = [`G1 E-${RET} F${RF}`, `G1 Z${Math.min(o.bed[2], top + 20).toFixed(1)} F600`, `G0 X${P.park[0]} Y${P.park[1]} F3000`, 'M107', 'M104 S0', 'M140 S0', 'M84 X Y E'];
  return { text: head.concat(out, tail).join('\n') + '\n', stats: st };
}
// Segments that lie on the model outline (printed slower)
export function edges(runs, isls, w) {
  const reg = new Region(offset(flat(isls), -.62 * w).map(toF));
  return runs.map(r => { const n = r.length / 5, e = new Uint8Array(n); for (let i = 1; i < n; i++) e[i] = reg.has([(r[i * 5] + r[i * 5 - 5]) / 2, (r[i * 5 + 1] + r[i * 5 - 4]) / 2]) ? 0 : 1; return e; });
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = e => {
  const d = e.data;
  try {
    if (d.cmd === 'prep') { const r = sections(d.soup, d.zs, p => self.postMessage({ id: d.id, progress: p * .7 })); if (d.o.line) r.layers = smooth(r.layers, d.o.detail); const info = analyse(r.layers, d.o); self.postMessage({ id: d.id, layers: r.layers, open: r.open, info, vase: d.o.vase ? vase(r.layers, d.o, Math.min(d.o.bottom, r.layers.length)) : null }); }
    else if (d.cmd === 'job') { const r = runJob(d.job, d.o); let ed = null, er = null; for (const x of r) { if (er !== x.runs) { ed = edges(x.runs, d.job.isls, d.o.width); er = x.runs; } x.edge = ed; } self.postMessage({ id: d.id, res: r }); }
  } catch (x) { self.postMessage({ id: d.id, error: x.message + '\n' + x.stack }); }
};
