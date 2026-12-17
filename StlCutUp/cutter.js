// StlCutUp cutter: splits a triangle soup (Float32Array, 9 floats per triangle) by axis-aligned
// planes and closes every cut with a flat cap, so each block is again a closed solid.
// Used both as an ES module (import { cutGrid }) and as a module Web Worker.
import { ShapeUtils, Vector2 } from './three-bundle.min.js';

class Buf {
  constructor(n = 9 * 1024) { this.a = new Float32Array(n); this.n = 0; }
  need(k) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  tri(p, q, r) { this.need(9); const a = this.a; let n = this.n; a[n++] = p[0]; a[n++] = p[1]; a[n++] = p[2]; a[n++] = q[0]; a[n++] = q[1]; a[n++] = q[2]; a[n++] = r[0]; a[n++] = r[1]; a[n++] = r[2]; this.n = n; }
  done() { return this.a.slice(0, this.n); }
}

// Signed area of a 2D loop of [u,v]
function area2(pts) { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]); return s / 2; }
function inside(pt, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }

/**
 * Split soup by plane coord[axis] = c.
 * Returns { neg, pos, open } where open = number of cut outlines that did not close (non-watertight input).
 */
export function splitByPlane(soup, axis, c) {
  const nTri = soup.length / 9;
  // Nudge the plane off any vertex lying exactly on it, so every vertex is strictly on one side.
  let span = 0;
  for (let i = axis; i < soup.length; i += 3) { const d = Math.abs(soup[i] - c); if (d > span) span = d; }
  const eps = Math.max(1e-6, span * 1e-7);
  for (let guard = 0; guard < 20; guard++) {
    let hit = false;
    for (let i = axis; i < soup.length; i += 3) if (Math.abs(soup[i] - c) < eps) { hit = true; break; }
    if (!hit) break;
    c += eps * 3.7;
  }
  const neg = new Buf(Math.max(9, soup.length >> 1)), pos = new Buf(Math.max(9, soup.length >> 1));
  const segs = []; // directed segments [p, q] of the cap of the negative piece (cap normal +axis)
  const P = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], d = [0, 0, 0];
  const cut = (a, da, b, db) => { // deterministic: always interpolate from the negative end
    if (da > 0) { const t = a; a = b; b = t; const td = da; da = db; db = td; }
    const t = da / (da - db), r = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    r[axis] = c; return r;
  };
  for (let t = 0; t < nTri; t++) {
    const o = t * 9;
    for (let k = 0; k < 3; k++) { const p = P[k]; p[0] = soup[o + k * 3]; p[1] = soup[o + k * 3 + 1]; p[2] = soup[o + k * 3 + 2]; d[k] = p[axis] - c; }
    const s0 = d[0] < 0, s1 = d[1] < 0, s2 = d[2] < 0;
    if (s0 === s1 && s1 === s2) { (s0 ? neg : pos).tri(P[0], P[1], P[2]); continue; }
    // lone vertex index L: the one whose side differs from the other two
    const L = s0 === s1 ? 2 : s0 === s2 ? 1 : 0, B = (L + 1) % 3, C = (L + 2) % 3;
    const a = P[L], b = P[B], cc = P[C];
    const pab = cut(a, d[L], b, d[B]), pac = cut(a, d[L], cc, d[C]);
    const loneNeg = d[L] < 0, lone = loneNeg ? neg : pos, other = loneNeg ? pos : neg;
    lone.tri(a, pab, pac);
    other.tri(pab, b, cc); other.tri(pab, cc, pac);
    segs.push(loneNeg ? [pac, pab] : [pab, pac]);
  }
  const open = capCut(segs, axis, c, neg, pos);
  return { neg: neg.done(), pos: pos.done(), open };
}

function capCut(segs, axis, c, neg, pos) {
  if (!segs.length) return 0;
  const U = (axis + 1) % 3, V = (axis + 2) % 3, Q = 1e4; // 0.1 µm key grid
  const key = p => Math.round(p[U] * Q) + ',' + Math.round(p[V] * Q);
  const byStart = new Map();
  segs.forEach((s, i) => { const k = key(s[0]); if (k === key(s[1])) { s.dead = true; return; } let l = byStart.get(k); if (!l) byStart.set(k, l = []); l.push(i); });
  const used = new Uint8Array(segs.length); let open = 0; const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i] || segs[i].dead) continue;
    used[i] = 1; const start = key(segs[i][0]); const pts = [segs[i][0]]; let cur = segs[i][1], guard = 0;
    while (guard++ < segs.length + 2) {
      const k = key(cur); if (k === start) break;
      pts.push(cur);
      const l = byStart.get(k); let nx = -1;
      if (l) for (const j of l) if (!used[j]) { nx = j; break; }
      if (nx < 0) { open++; break; } // open outline: close it straight
      used[nx] = 1; cur = segs[nx][1];
    }
    if (pts.length >= 3) loops.push(pts);
  }
  // classify: CCW (positive area) = outline, CW = hole; holes go to the smallest outline containing them
  const L = loops.map(pts => { const uv = pts.map(p => [p[U], p[V]]); return { pts, uv, a: area2(uv) }; }).filter(l => Math.abs(l.a) > 1e-10);
  const outers = L.filter(l => l.a > 0).sort((x, y) => x.a - y.a), holes = L.filter(l => l.a < 0);
  outers.forEach(o => o.holes = []);
  for (const h of holes) { const o = outers.find(o => inside(h.uv[0], o.uv)); if (o) o.holes.push(h); }
  for (const o of outers) {
    const all = [o, ...o.holes];
    const contour = o.uv.map(p => new Vector2(p[0], p[1])), hs = o.holes.map(h => h.uv.map(p => new Vector2(p[0], p[1])));
    const flat = []; for (const l of all) for (const p of l.pts) flat.push(p);
    let faces; try { faces = ShapeUtils.triangulateShape(contour, hs); } catch (e) { continue; }
    for (const f of faces) {
      const A = flat[f[0]], B = flat[f[1]], C = flat[f[2]];
      const s = (B[U] - A[U]) * (C[V] - A[V]) - (C[U] - A[U]) * (B[V] - A[V]);
      const [p, q, r] = s >= 0 ? [A, B, C] : [A, C, B]; // CCW in (U,V) = normal +axis
      neg.tri(p, q, r); pos.tri(p, r, q);
    }
  }
  return open;
}

/**
 * Cut soup into a grid. planes = [xs[], ys[], zs[]] (interior plane coordinates, ascending).
 * Returns pieces [{ idx:[i,j,k], soup }] (empty cells dropped) and total open outlines.
 */
export function cutGrid(soup, planes, progress) {
  let cells = [{ idx: [0, 0, 0], soup }], open = 0, done = 0;
  const total = planes[0].length + planes[1].length + planes[2].length || 1;
  for (let axis = 0; axis < 3; axis++) {
    const next = [];
    for (const cell of cells) {
      let rest = cell.soup;
      planes[axis].forEach((c, i) => {
        if (!rest.length) return;
        const r = splitByPlane(rest, axis, c); open += r.open;
        if (r.neg.length) { const idx = cell.idx.slice(); idx[axis] = i; next.push({ idx, soup: r.neg }); }
        rest = r.pos;
      });
      if (rest.length) { const idx = cell.idx.slice(); idx[axis] = planes[axis].length; next.push({ idx, soup: rest }); }
    }
    done += planes[axis].length; if (progress) progress(done / total);
    cells = next;
  }
  return { pieces: cells, open };
}

if (typeof window === 'undefined' && typeof self !== 'undefined') {
  self.onmessage = e => {
    const { id, soup, planes } = e.data;
    try {
      const r = cutGrid(soup, planes, p => self.postMessage({ id, progress: p }));
      self.postMessage({ id, pieces: r.pieces, open: r.open }, r.pieces.map(p => p.soup.buffer));
    } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
  };
}
