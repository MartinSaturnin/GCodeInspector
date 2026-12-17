// StlCutUp cutter: splits a triangle soup (Float32Array, 9 floats per triangle) by axis-aligned
// planes and closes every cut with a flat cap, so each block is again a closed solid.
// Optional joints: cube pin pockets. A cube standing on its corner (space diagonal across the cut) is
// recessed half into each mating face; the UI generates the matching separate cube pins.
// Used both as an ES module (import { cutGrid }) and as a module Web Worker.
import { ShapeUtils, Vector2, Vector3, Quaternion } from './three-bundle.min.js';

class Buf {
  constructor(n = 9 * 1024) { this.a = new Float32Array(n); this.n = 0; }
  need(k) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  tri(p, q, r) { this.need(9); const a = this.a; let n = this.n; a[n++] = p[0]; a[n++] = p[1]; a[n++] = p[2]; a[n++] = q[0]; a[n++] = q[1]; a[n++] = q[2]; a[n++] = r[0]; a[n++] = r[1]; a[n++] = r[2]; this.n = n; }
  done() { return this.a.slice(0, this.n); }
}

function area2(pts) { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]); return s / 2; }
function inside(pt, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function segDist2(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1]; return x * x + y * y; }
function minDist(p, poly) { let m = Infinity; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const d = segDist2(p, poly[j], poly[i]); if (d < m) m = d; } return Math.sqrt(m); }

/** Point-in-solid test by ray parity (+X ray), triangles bucketed on a (y,z) grid. */
export function makeInsideTest(soup) {
  const n = soup.length / 9; if (!n) return () => false;
  let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < soup.length; i += 3) { const y = soup[i + 1], z = soup[i + 2]; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const G = Math.max(8, Math.min(256, Math.round(Math.sqrt(n / 4)))), sy = (y1 - y0) / G || 1, sz = (z1 - z0) / G || 1;
  const cells = Array.from({ length: G * G }, () => []);
  const cy = v => Math.min(G - 1, Math.max(0, Math.floor((v - y0) / sy))), cz = v => Math.min(G - 1, Math.max(0, Math.floor((v - z0) / sz)));
  for (let t = 0; t < n; t++) {
    const o = t * 9, a = cy(Math.min(soup[o + 1], soup[o + 4], soup[o + 7])), b = cy(Math.max(soup[o + 1], soup[o + 4], soup[o + 7])), c = cz(Math.min(soup[o + 2], soup[o + 5], soup[o + 8])), d = cz(Math.max(soup[o + 2], soup[o + 5], soup[o + 8]));
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) cells[i * G + j].push(o);
  }
  return (x, y, z) => {
    y += 1.37e-5; z += 2.91e-5; // tiny skew so the ray does not run exactly through vertices/edges
    if (y < y0 || y > y1 || z < z0 || z > z1) return false;
    let hits = 0;
    for (const o of cells[cy(y) * G + cz(z)]) {
      const ay = soup[o + 1], az = soup[o + 2], by = soup[o + 4], bz = soup[o + 5], cy_ = soup[o + 7], cz_ = soup[o + 8];
      const d = (by - ay) * (cz_ - az) - (cy_ - ay) * (bz - az); if (!d) continue;
      const u = ((y - ay) * (cz_ - az) - (cy_ - ay) * (z - az)) / d, v = ((by - ay) * (z - az) - (y - ay) * (bz - az)) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const xh = soup[o] + u * (soup[o + 3] - soup[o]) + v * (soup[o + 6] - soup[o]);
      if (xh > x) hits++;
    }
    return (hits & 1) === 1;
  };
}

/**
 * Split soup by plane coord[axis] = c.
 * joint (optional): { type:'cube', a (cube edge, mm), gap, margin, planes (all grid planes), insideTest }
 * Returns { neg, pos, open, pins:[{c:[x,y,z], axis}] }.
 */
// Split triangles by the plane; directed segments are the outline of the negative side's cap (normal +axis).
function splitTris(soup, axis, c, neg, pos, segs) {
  const nTri = soup.length / 9;
  const P = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], d = [0, 0, 0];
  const cut = (a, da, b, db) => {
    if (da > 0) { const t = a; a = b; b = t; const td = da; da = db; db = td; }
    const t = da / (da - db), r = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    r[axis] = c; return r;
  };
  for (let t = 0; t < nTri; t++) {
    const o = t * 9;
    for (let k = 0; k < 3; k++) { const p = P[k]; p[0] = soup[o + k * 3]; p[1] = soup[o + k * 3 + 1]; p[2] = soup[o + k * 3 + 2]; d[k] = p[axis] - c; }
    const s0 = d[0] < 0, s1 = d[1] < 0, s2 = d[2] < 0;
    if (s0 === s1 && s1 === s2) { (s0 ? neg : pos).tri(P[0], P[1], P[2]); continue; }
    const L = s0 === s1 ? 2 : s0 === s2 ? 1 : 0, B = (L + 1) % 3, C = (L + 2) % 3;
    const a = P[L], b = P[B], cc = P[C];
    const pab = cut(a, d[L], b, d[B]), pac = cut(a, d[L], cc, d[C]);
    const loneNeg = d[L] < 0, lone = loneNeg ? neg : pos, other = loneNeg ? pos : neg;
    lone.tri(a, pab, pac);
    other.tri(pab, b, cc); other.tri(pab, cc, pac);
    segs.push(loneNeg ? [pac, pab] : [pab, pac]);
  }
}

// Cube with edge a standing on its corner: space diagonal along `axis`, centred at ctr. Returns soup (outward normals) and corners.
export function cubeOnCorner(a, axis, ctr) {
  const h = a / 2, dir = new Vector3(); dir.setComponent(axis, 1);
  const q = new Quaternion().setFromUnitVectors(new Vector3(1, 1, 1).normalize(), dir);
  const V = []; for (let i = 0; i < 8; i++) { const v = new Vector3(i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h).applyQuaternion(q); V.push([v.x + ctr[0], v.y + ctr[1], v.z + ctr[2]]); }
  const F = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]], out = new Float32Array(12 * 9); let n = 0;
  for (const [p, q2, r, t] of F) for (const tri of [[p, q2, r], [p, r, t]]) for (const i of tri) { out[n++] = V[i][0]; out[n++] = V[i][1]; out[n++] = V[i][2]; }
  return { soup: out, corners: V };
}

export function splitByPlane(soup, axis, c, joint) {
  let span = 0;
  for (let i = axis; i < soup.length; i += 3) { const d = Math.abs(soup[i] - c); if (d > span) span = d; }
  // Keep every vertex clearly (≥ 1 µm) off the plane; the cut moves by a few µm at most. Otherwise cut points land
  // next to existing vertices and near-duplicate points break the outline matching.
  const tol = 1e-3, c0 = c;
  for (let k = 1; k < 400; k++) {
    let hit = false;
    for (let i = axis; i < soup.length; i += 3) if (Math.abs(soup[i] - c) < tol) { hit = true; break; }
    if (!hit) break;
    c = c0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * tol * 1.37;
  }
  const neg = new Buf(Math.max(9, soup.length >> 1)), pos = new Buf(Math.max(9, soup.length >> 1)), segs = [];
  splitTris(soup, axis, c, neg, pos, segs);
  const pins = [];
  const open = capCut(segs, axis, c, neg, pos, joint, pins);
  return { neg: neg.done(), pos: pos.done(), open, pins };
}

function capCut(segs, axis, c, neg, pos, joint, pins) {
  if (!segs.length) return 0;
  const U = (axis + 1) % 3, V = (axis + 2) % 3, Q = 1e4;
  // exact keys (cut points on shared edges are computed identically); quantized keys only to bridge gaps in sloppy STLs
  const key = p => p[U] + ',' + p[V], qkey = p => Math.round(p[U] * Q) + ',' + Math.round(p[V] * Q);
  const byStart = new Map(), byStartQ = new Map();
  const add = (m, k, i) => { let l = m.get(k); if (!l) m.set(k, l = []); l.push(i); };
  segs.forEach((s, i) => { if (key(s[0]) === key(s[1])) { s.dead = true; return; } add(byStart, key(s[0]), i); add(byStartQ, qkey(s[0]), i); });
  const used = new Uint8Array(segs.length); let open = 0; const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i] || segs[i].dead) continue;
    used[i] = 1; const start = key(segs[i][0]); const pts = [segs[i][0]]; let cur = segs[i][1], guard = 0;
    while (guard++ < segs.length + 2) {
      const k = key(cur); if (k === start) break;
      pts.push(cur);
      let l = byStart.get(k), nx = -1;
      if (l) for (const j of l) if (!used[j]) { nx = j; break; }
      if (nx < 0 && (l = byStartQ.get(qkey(cur)))) for (const j of l) if (!used[j]) { nx = j; break; }
      if (nx < 0) { if (qkey(cur) === qkey(segs[i][0])) break; open++; break; }
      used[nx] = 1; cur = segs[nx][1];
    }
    if (pts.length >= 3) loops.push(pts);
  }
  const L = loops.map(pts => { const uv = pts.map(p => [p[U], p[V]]); return { pts, uv, a: area2(uv) }; }).filter(l => Math.abs(l.a) > 1e-10);
  const outers = L.filter(l => l.a > 0).sort((x, y) => x.a - y.a), holes = L.filter(l => l.a < 0);
  outers.forEach(o => o.holes = []);
  for (const h of holes) { const o = outers.find(o => inside(h.uv[0], o.uv)); if (o) o.holes.push(h); }
  for (const o of outers) {
    const pockets = joint && joint.type === 'cube' ? placePins(o, axis, c, U, V, joint) : [];
    const pocketLoops = pockets.map(pc => { // the cube cut by this plane: its outline is the hole, its halves the pocket walls
      const ctr = [0, 0, 0]; ctr[axis] = c; ctr[U] = pc[0]; ctr[V] = pc[1];
      const cube = cubeOnCorner(joint.a, axis, ctr), cn = new Buf(9 * 12), cp = new Buf(9 * 12), cs = [];
      splitTris(cube.soup, axis, c, cn, cp, cs);
      const next = new Map(cs.map(sg => [sg[0][U] + ',' + sg[0][V], sg])), pts = [cs[0][0]]; let cur = cs[0];
      for (let k = 0; k < cs.length; k++) { const nx = next.get(cur[1][U] + ',' + cur[1][V]); if (!nx || nx === cs[0]) break; pts.push(nx[0]); cur = nx; }
      return { pts, uv: pts.map(p => [p[U], p[V]]), center: pc, ctr, walls: [cn.done(), cp.done()] };
    });
    const allHoles = [...o.holes, ...pocketLoops];
    const contour = o.uv.map(p => new Vector2(p[0], p[1])), hs = allHoles.map(h => h.uv.map(p => new Vector2(p[0], p[1])));
    const flat = []; for (const l of [o, ...allHoles]) for (const p of l.pts) flat.push(p);
    let faces; try { faces = ShapeUtils.triangulateShape(contour, hs); } catch (e) { faces = []; }
    const cand = []; let base = 0; // pocket corners can sit exactly on long earcut edges (pockets in a row)
    const group = new Map(); let gi = 0;
    for (const l of [o, ...allHoles]) { if (l.center != null) { gi++; for (let k = 0; k < l.pts.length; k++) { cand.push(base + k); group.set(base + k, gi); } } base += l.pts.length; }
    faces = fixTJunctions(faces, flat, U, V, cand, group);
    for (const f of faces) {
      const A = flat[f[0]], B = flat[f[1]], C = flat[f[2]];
      const s = (B[U] - A[U]) * (C[V] - A[V]) - (C[U] - A[U]) * (B[V] - A[V]);
      const [p, q, r] = s >= 0 ? [A, B, C] : [A, C, B];
      neg.tri(p, q, r); pos.tri(p, r, q);
    }
    // pocket walls: each half of the cube, turned inside out, recessed into its side
    for (const pl of pocketLoops) {
      const [wn, wp] = pl.walls, tri = (buf, w) => { for (let k = 0; k < w.length; k += 9) buf.tri([w[k], w[k + 1], w[k + 2]], [w[k + 6], w[k + 7], w[k + 8]], [w[k + 3], w[k + 4], w[k + 5]]); };
      tri(neg, wn); tri(pos, wp);
      pins.push({ c: pl.ctr, axis });
    }
  }
  return open;
}

// Earcut drops collinear outline points and may run an edge straight through other outline points
// (e.g. pockets in a row). Such points would leave T-junctions (open edges), so the triangle is re-fanned
// from its centroid with those points inserted. Checked points: unused ones and pocket corners.
function fixTJunctions(faces, flat, U, V, cand, group) {
  // zero-area ears that earcut leaves along nearly straight pocket outlines (all three points on the pocket) are dropped
  faces = faces.filter(f => {
    const g = group.get(f[0]); if (g == null || group.get(f[1]) !== g || group.get(f[2]) !== g) return true;
    const A = flat[f[0]], B = flat[f[1]], C = flat[f[2]], ar = (B[U] - A[U]) * (C[V] - A[V]) - (C[U] - A[U]) * (B[V] - A[V]);
    const l = Math.max((B[U] - A[U]) ** 2 + (B[V] - A[V]) ** 2, (C[U] - A[U]) ** 2 + (C[V] - A[V]) ** 2, (C[U] - B[U]) ** 2 + (C[V] - B[V]) ** 2);
    return Math.abs(ar) > 1e-5 * l;
  });
  const usedIdx = new Uint8Array(flat.length); for (const f of faces) { usedIdx[f[0]] = usedIdx[f[1]] = usedIdx[f[2]] = 1; }
  const list = new Set(cand); for (let i = 0; i < flat.length; i++) if (!usedIdx[i]) list.add(i);
  if (!list.size) return faces;
  const L = [...list], out = [];
  for (const f of faces) {
    const A = flat[f[0]], B = flat[f[1]], C = flat[f[2]];
    const ar = (B[U] - A[U]) * (C[V] - A[V]) - (C[U] - A[U]) * (B[V] - A[V]);
    if (Math.abs(ar) < 1e-12) { out.push(f); continue; }
    const umin = Math.min(A[U], B[U], C[U]) - 1e-6, umax = Math.max(A[U], B[U], C[U]) + 1e-6, vmin = Math.min(A[V], B[V], C[V]) - 1e-6, vmax = Math.max(A[V], B[V], C[V]) + 1e-6;
    const ring = []; let extra = 0;
    for (let e = 0; e < 3; e++) {
      const ia = f[e], ib = f[(e + 1) % 3], P0 = flat[ia], P1 = flat[ib], du = P1[U] - P0[U], dv = P1[V] - P0[V], l2 = du * du + dv * dv;
      ring.push(ia); if (!l2) continue;
      const on = [];
      for (const i of L) {
        if (i === f[0] || i === f[1] || i === f[2]) continue;
        const P = flat[i], pu = P[U], pv = P[V]; if (pu < umin || pu > umax || pv < vmin || pv > vmax) continue;
        const t = ((pu - P0[U]) * du + (pv - P0[V]) * dv) / l2; if (t <= 1e-9 || t >= 1 - 1e-9) continue;
        const cr = (pu - P0[U]) * dv - (pv - P0[V]) * du; if (cr * cr / l2 > 1e-10) continue;
        on.push([t, i]);
      }
      on.sort((x, y) => x[0] - y[0]); let lastKey = '';
      for (const [, i] of on) { const k = flat[i][U] + ',' + flat[i][V]; if (k === lastKey) continue; lastKey = k; ring.push(i); extra++; }
    }
    if (!extra) { out.push(f); continue; }
    const cpt = [0, 0, 0]; for (let k = 0; k < 3; k++) cpt[k] = (A[k] + B[k] + C[k]) / 3; // Steiner point in the triangle
    const ci = flat.length; flat.push(cpt);
    for (let k = 0; k < ring.length; k++) out.push([ring[k], ring[(k + 1) % ring.length], ci]);
  }
  return out;
}

// Candidate pin centres on one cut region; keeps those where the whole pocket (+ margin) sits in material on both sides.
function placePins(o, axis, c, U, V, J) {
  const a = J.a, depth = a * Math.sqrt(3) / 2, m = J.margin, r = a * Math.sqrt(2 / 3) + m; // r: widest reach of the cube corner around the axis
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of o.uv) { if (p[0] < u0) u0 = p[0]; if (p[0] > u1) u1 = p[0]; if (p[1] < v0) v0 = p[1]; if (p[1] > v1) v1 = p[1]; }
  const pa = J.planes[axis];
  const prev = Math.max(-Infinity, ...pa.filter(p => p < c - 0.05)), next = Math.min(Infinity, ...pa.filter(p => p > c + 0.05));
  if (c - prev < depth + m || next - c < depth + m) return [];
  const ok = (pt) => {
    if (!inside(pt, o.uv) || minDist(pt, o.uv) < r) return false;
    for (const h of o.holes) if (inside(pt, h.uv) || minDist(pt, h.uv) < r) return false;
    for (const p of J.planes[U]) if (Math.abs(pt[0] - p) < r) return false;
    for (const p of J.planes[V]) if (Math.abs(pt[1] - p) < r) return false;
    // enlarged cube (edge a + 2·margin) must be inside the solid on both sides: corners, face centres, centre line
    const ctr = [0, 0, 0]; ctr[axis] = c; ctr[U] = pt[0]; ctr[V] = pt[1];
    const big = cubeOnCorner(a + 2 * m, axis, ctr).soup, tests = [];
    for (let k = 0; k < big.length; k += 3) tests.push([big[k], big[k + 1], big[k + 2]]);
    for (let k = 0; k < big.length; k += 18) tests.push([(big[k] + big[k + 6]) / 2, (big[k + 1] + big[k + 7]) / 2, (big[k + 2] + big[k + 8]) / 2]);
    for (const s of [-1, 1]) { const p = ctr.slice(); p[axis] += s * depth / 2; tests.push(p); }
    for (const p of tests) { if (Math.abs(p[axis] - c) < 1e-6) continue; if (!J.insideTest(p[0], p[1], p[2])) return false; }
    return true;
  };
  // Exactly one pin per mating face: the cut region is split by the other grid planes into the faces between
  // two blocks; each face gets one pin, as close to its centre as possible where the whole pocket stays inside.
  const ivals = (pl, lo, hi) => { const cuts = pl.filter(p => p > lo && p < hi), e = [lo, ...cuts, hi], out = []; for (let i = 0; i < e.length - 1; i++) out.push([e[i], e[i + 1]]); return out; };
  const inRegion = pt => { if (!inside(pt, o.uv)) return false; for (const h of o.holes) if (inside(pt, h.uv)) return false; return true; };
  const res = [];
  for (const [ua, ub] of ivals(J.planes[U], u0, u1)) for (const [va, vb] of ivals(J.planes[V], v0, v1)) {
    const st = Math.max(0.25, Math.min(ub - ua, vb - va) / 40), pts = [];
    for (let u = ua + st / 2; u < ub; u += st) for (let v = va + st / 2; v < vb; v += st) if (inRegion([u, v])) pts.push([u, v]);
    if (!pts.length) continue;
    let cu = 0, cv = 0; for (const q of pts) { cu += q[0]; cv += q[1]; } cu /= pts.length; cv /= pts.length; // centre of this face
    pts.push([cu, cv]); pts.sort((p, q) => Math.hypot(p[0] - cu, p[1] - cv) - Math.hypot(q[0] - cu, q[1] - cv));
    let found = false; if (ub - ua >= 2 * r && vb - va >= 2 * r) for (const pt of pts) if (ok(pt)) { res.push(pt); found = true; break; }
    if (!found && pts.length * st * st > 4 * r * r) J.missed.n++; // a face big enough to want a pin, but none fits safely
  }
  return res;
}

/** Merge vertices closer than tol (sub-micron cut noise) and drop triangles that collapse. */
export function weld(soup, tol = 1e-3) {
  const inv = 1 / tol, cells = new Map(), reps = [], out = new Float32Array(soup.length); let n = 0;
  const rep = (x, y, z) => {
    const cx = Math.floor(x * inv), cy = Math.floor(y * inv), cz = Math.floor(z * inv);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const l = cells.get((cx + i) + ',' + (cy + j) + ',' + (cz + k)); if (!l) continue;
      for (const r of l) { const p = reps[r]; if (Math.abs(p[0] - x) <= tol && Math.abs(p[1] - y) <= tol && Math.abs(p[2] - z) <= tol) return r; }
    }
    const id = reps.length; reps.push([x, y, z]); const key = cx + ',' + cy + ',' + cz; const l = cells.get(key); if (l) l.push(id); else cells.set(key, [id]); return id;
  };
  for (let t = 0; t < soup.length; t += 9) {
    const a = rep(soup[t], soup[t + 1], soup[t + 2]), b = rep(soup[t + 3], soup[t + 4], soup[t + 5]), c = rep(soup[t + 6], soup[t + 7], soup[t + 8]);
    if (a === b || b === c || a === c) continue;
    for (const r of [a, b, c]) { const p = reps[r]; out[n++] = p[0]; out[n++] = p[1]; out[n++] = p[2]; }
  }
  return out.slice(0, n);
}

/**
 * Cut soup into a grid. planes = [xs[], ys[], zs[]] (interior plane coordinates, ascending).
 * joint: null | { type:'cube', a, gap, margin }
 * Returns pieces [{ idx:[i,j,k], soup }] (empty cells dropped), pins [{c, axis}] and total open outlines.
 */
export function cutGrid(soup, planes, progress, joint) {
  const J = joint && joint.type === 'cube' ? { ...joint, planes, insideTest: makeInsideTest(soup), missed: { n: 0 } } : null;
  let cells = [{ idx: [0, 0, 0], soup }], open = 0, done = 0; const pins = [];
  const total = planes[0].length + planes[1].length + planes[2].length || 1;
  for (let axis = 0; axis < 3; axis++) {
    const next = [];
    for (const cell of cells) {
      let rest = cell.soup;
      planes[axis].forEach((c, i) => {
        if (!rest.length) return;
        const r = splitByPlane(rest, axis, c, J); open += r.open; pins.push(...r.pins);
        if (r.neg.length) { const idx = cell.idx.slice(); idx[axis] = i; next.push({ idx, soup: r.neg }); }
        rest = r.pos;
      });
      if (rest.length) { const idx = cell.idx.slice(); idx[axis] = planes[axis].length; next.push({ idx, soup: rest }); }
    }
    done += planes[axis].length; if (progress) progress(done / total);
    cells = next;
  }
  return { pieces: cells.filter(c => c.soup.length), open, pins };
}

if (typeof window === 'undefined' && typeof self !== 'undefined') {
  self.onmessage = e => {
    const { id, soup, planes, joint } = e.data;
    try {
      const r = cutGrid(soup, planes, p => self.postMessage({ id, progress: p }), joint);
      self.postMessage({ id, pieces: r.pieces, open: r.open, pins: r.pins, missed: r.missed }, r.pieces.map(p => p.soup.buffer));
    } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
  };
}
