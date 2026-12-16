#!/usr/bin/env python3
"""Compact 30x30 mm calibration plate - G-code generator (no slicer, no dependencies).

One shared base plate 30 x 33 x 1 mm (30x30 test area + 3 mm front label strip)
carries every test. Raised numbers 1..n (0.4 mm) mark each element ("98 compact test"):
flow 1-6 on the front strip, speed 1-5 right of each wall, details 1-3 between
spheres and cubes, retraction 1-6 between the pillar rows, tower segments 1-6
(from the bottom) raised on the tower front face.

  pohled shora (vpredu = dole, -Y)
  y=30 +-----------------------------------------------+
       | R-B  o  o  o  o  o  o        | TEPLOTNI VEZ   |
       |      (zadni sloupky)         | 230..180 C     |
       | R-A  o  o  o  o  o  o        | + 2 spicky     |
       |     0.1 .5  1  2  4  6 mm    |   (heat load)  |
       |  ===== S 150 mm/s =====      |----------------|
       |  ===== S 100 ========        |  kostky        |
       |  ===== S 70 =========        |  .8 1.2 1.5    |
       |  ===== S 50 =========        |  koule         |
       |  ===== S 30 =========        |  .8 1.2 1.5    |
       | [80][90][100][110][120][130]  flow %          |
  y=0  +-----------------------------------------------+
      x=0                                            x=30

Temperature is global (one nozzle), so the plate is split by height:
  * Z 0-1     base plate, reference temperature
  * Z 1-6     all small tests side by side + tower pedestal, reference temperature
  * Z 6-24    only the tower: 6 segments x 3 mm, 230 -> 180 C (M104 at each step)
  * Z 24-32   two heat-load spikes on top of the tower (alone = short layers), reference temperature
Flow is set per object with M221, speed via F, retraction length per travel move,
so GCodeInspector heatmaps (Flow Override / Print Speed / Retraction Length /
Nozzle Temperature / Heat Load) show each test directly.

Usage:  python3 compact30_gen.py [--out DIR] [--bed-center X Y]
"""
import argparse
import math
import os

FIL_AREA = math.pi * (1.75 / 2) ** 2
LH = 0.20            # layer height
W = 0.45             # line width
W0 = 0.50            # first layer line width
BASE_LAYERS = 5      # 1.0 mm base plate
PLATE = 30.0
PLATE_Y0 = -3.0      # front label strip (flow numbers) in front of the 30x30 test area
GW, GH = 1.4, 2.4    # digit size (7-segment strokes), mm
LABEL_LAYERS = 2     # raised digits 0.4 mm above the plate

MATERIALS = {
    # ref = temperature for base, small tests and spikes (Marty's Chiron PETG tower: 190-195 C)
    'PLA':  dict(ref=205, bed=60, fan=100, outer=30, inner=40, solid=45, first=20),
    'PETG': dict(ref=195, bed=70, fan=40,  outer=25, inner=35, solid=40, first=20),
}
EXTRUDERS = {
    # default retraction for every travel between objects
    'Bowden': dict(retract=3.0, rspeed=35),
    'Direct': dict(retract=0.8, rspeed=30),
}
TEMPS = [230, 220, 210, 200, 190, 180]          # tower, bottom -> top
RETRACTS = [0.1, 0.5, 1.0, 2.0, 4.0, 6.0]       # left -> right
FLOWS = [80, 90, 100, 110, 120, 130]            # left -> right
SPEEDS = [30, 50, 70, 100, 150]                 # front -> back
DETAILS = [0.8, 1.2, 1.5]                       # cube edge / sphere diameter, left -> right
TRAVEL_F = 150
MIN_LAYER_TIME = 10.0
MIN_SPEED = 10.0

TEST_H = 5.0                      # height of the low test band above the plate
SEG_LAYERS = 15                   # 3 mm per temperature segment
SPIKE_H = 8.0


# ---------------------------------------------------------------- geometry
class Rect:
    def __init__(self, x0, y0, x1, y1):
        self.x0, self.y0, self.x1, self.y1 = x0, y0, x1, y1

    def inset(self, d):
        r = Rect(self.x0 + d, self.y0 + d, self.x1 - d, self.y1 - d)
        return r if r.x1 - r.x0 > 0.05 and r.y1 - r.y0 > 0.05 else None

    def loop(self):
        # seam at the rear right corner, CCW
        return [(self.x1, self.y1), (self.x0, self.y1), (self.x0, self.y0), (self.x1, self.y0), (self.x1, self.y1)]

    def poly(self):
        return self.loop()[:-1]


DIGIT_PATHS = {
    1: [[(.5, 0), (.5, 1)]],
    2: [[(0, 1), (1, 1), (1, .5), (0, .5), (0, 0), (1, 0)]],
    3: [[(0, 1), (1, 1), (1, 0), (0, 0)], [(0, .5), (1, .5)]],
    4: [[(0, 1), (0, .5), (1, .5)], [(1, 1), (1, 0)]],
    5: [[(1, 1), (0, 1), (0, .5), (1, .5), (1, 0), (0, 0)]],
    6: [[(1, 1), (0, 1), (0, 0), (1, 0), (1, .5), (0, .5)]],
}
# 7-segment strokes for digits standing on the tower front face (u across X, v up Z)
SEG7 = {'a': ((0, 1), (1, 1)), 'b': ((1, 1), (1, .5)), 'c': ((1, .5), (1, 0)), 'd': ((0, 0), (1, 0)),
        'e': ((0, 0), (0, .5)), 'f': ((0, .5), (0, 1)), 'g': ((0, .5), (1, .5))}
SEG7_DIGITS = {1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc'}


class Stroke:
    """Open polylines (raised digit strokes)."""

    def __init__(self, lines):
        self.lines = lines


def digit_stroke(n, x0, y0, w=GW, h=GH):
    return Stroke([[(x0 + u * w, y0 + v * h) for u, v in pl] for pl in DIGIT_PATHS[n]])


def seg7_slice(n, v, w, h, line=0.5):
    """X intervals (in 0..w) of digit n cut at height v (0..h), strokes `line` wide."""
    iv = []
    for sname in SEG7_DIGITS[n]:
        (u1, v1), (u2, v2) = SEG7[sname]
        if v1 == v2:                               # horizontal stroke, ~2 layers thick
            if abs(v - v1 * h) <= line / 2 + 1e-6 or (v1 == 0 and v < line) or (v1 == 1 and v > h - line):
                iv.append((0, w))
        else:                                      # vertical stroke
            lo, hi = min(v1, v2) * h, max(v1, v2) * h
            if lo - 1e-6 <= v <= hi + 1e-6:
                u = u1 * w
                iv.append((max(0, u - line / 2), min(w, u + line / 2)) if 0 < u < w else ((0, line) if u <= 0 else (w - line, w)))
    iv.sort()
    out = []
    for a, b in iv:
        if out and a <= out[-1][1] + 0.05:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


class Circ:
    def __init__(self, cx, cy, r):
        self.cx, self.cy, self.r = cx, cy, r

    def inset(self, d):
        return Circ(self.cx, self.cy, self.r - d) if self.r - d > 0.06 else None

    def loop(self):
        n = max(8, min(64, int(2 * math.pi * self.r / 0.35)))
        # seam at the back (+Y)
        return [(self.cx + self.r * math.sin(2 * math.pi * i / n), self.cy + self.r * math.cos(2 * math.pi * i / n))
                for i in range(n + 1)]

    def poly(self):
        return self.loop()[:-1]


def clip_line(poly, px, py, dx, dy):
    """Clip infinite line p + t*d to a convex CCW/CW polygon; returns (t0, t1) or None."""
    t0, t1 = -1e9, 1e9
    n = len(poly)
    # orientation
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    s = 1 if area > 0 else -1
    for i in range(n):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        nx, ny = -ey * s, ex * s            # inward normal
        num = (px - ax) * nx + (py - ay) * ny
        den = dx * nx + dy * ny
        if abs(den) < 1e-12:
            if num < 0:
                return None
            continue
        t = -num / den
        if den > 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
    return (t0, t1) if t1 - t0 > 0.15 else None


def solid_fill(shape, angle, spacing):
    """Zig-zag lines at +-45 deg inside a convex shape. Returns list of segments."""
    poly = shape.poly()
    dx, dy = math.cos(angle), math.sin(angle)
    nx, ny = -dy, dx
    proj = [p[0] * nx + p[1] * ny for p in poly]
    lo, hi = min(proj), max(proj)
    segs = []
    c = lo + spacing / 2
    flip = False
    while c < hi:
        px, py = nx * c, ny * c
        r = clip_line(poly, px, py, dx, dy)
        if r:
            a = (px + dx * r[0], py + dy * r[0])
            b = (px + dx * r[1], py + dy * r[1])
            segs.append((b, a) if flip else (a, b))
            flip = not flip
        c += spacing
    return segs


# ---------------------------------------------------------------- test objects
class Obj:
    """A printable object. shapes(z_local) -> list of (shape, mode) where mode is 'solid' or 'walls:N'."""

    def __init__(self, name, z0, z1, shapes, speed=None, flow=None, retract_in=None, label=''):
        self.name, self.z0, self.z1 = name, z0, z1
        self.shapes = shapes
        self.speed, self.flow, self.retract_in, self.label = speed, flow, retract_in, label


def build_objects():
    objs = []
    zb = BASE_LAYERS * LH
    # base plate 30x30 exactly
    objs.append(Obj('base plate', 0, zb, lambda z: [(Rect(0, PLATE_Y0, PLATE, PLATE), 'solid')]))

    # flow squares, front row
    for i, f in enumerate(FLOWS):
        x0 = 0.6 + i * 4.85
        objs.append(Obj(f'flow {f}%', zb, zb + 1.2,
                        (lambda x0: lambda z: [(Rect(x0, 0.6, x0 + 4.0, 4.6), 'solid')])(x0),
                        flow=f, label=f'flow {f} %'))

    # speed walls: hollow 18 x 2.4 boxes, two walls, whole box at the test speed
    for i, s in enumerate(SPEEDS):
        y0 = 6.0 + i * 3.0
        objs.append(Obj(f'speed {s}', zb, zb + 4.0,
                        (lambda y0: lambda z: [(Rect(0.6, y0, 18.6, y0 + 2.2), 'walls:2')])(y0),
                        speed=s, label=f'speed {s} mm/s'))

    # detail cubes and half-sunk spheres (right middle)
    for i, d in enumerate(DETAILS):
        cx = 21.5 + i * 3.3
        objs.append(Obj(f'cube {d}', zb, zb + round(d / LH) * LH,
                        (lambda cx, d: lambda z: [(Rect(cx - d / 2, 18.0 - d / 2, cx + d / 2, 18.0 + d / 2), 'walls:9')])(cx, d),
                        label=f'cube {d} mm'))
    for i, d in enumerate(DETAILS):
        cx = 21.5 + i * 3.3
        r = d / 2

        def sph(z, cx=cx, r=r):
            zm = z - LH / 2
            if zm >= r:
                return []
            rr = math.sqrt(r * r - zm * zm)
            return [(Circ(cx, 12.0, rr), 'walls:9')] if rr > 0.2 else []
        objs.append(Obj(f'sphere {d}', zb, zb + r + LH / 2, sph, label=f'hemisphere d{d} mm'))

    # raised number labels 1..n, read from the front (-Y), printed on the plate top
    lab = []
    for i in range(len(FLOWS)):                       # flow 1..6 in the front strip
        lab.append(digit_stroke(i + 1, 0.6 + i * 4.85 + 2.0 - GW / 2, PLATE_Y0 + 0.3))
    for i in range(len(SPEEDS)):                      # speed 1..5 right of each wall
        lab.append(digit_stroke(i + 1, 19.1, 6.0 + i * 3.0 - 0.1, w=1.2))
    for i in range(len(DETAILS)):                     # detail 1..3 between spheres and cubes
        lab.append(digit_stroke(i + 1, 21.5 + i * 3.3 - 0.4, 13.9))
    for k in range(len(RETRACTS)):                    # retraction 1..6 between pillars A and B
        lab.append(digit_stroke(k + 1, 1.6 + k * 3.0 - GW / 2, 23.8))
    objs.append(Obj('number labels', zb, zb + LABEL_LAYERS * LH, lambda z, lab=lab: [(st, 'stroke') for st in lab],
                    label='number labels'))

    # retraction pairs: front pillar A (y 21.6) and rear pillar B (y 28.4), 5.2 mm clear travel,
    # printed in a snake so the A<->B travel of pair k is the only one that uses retraction k
    for k, r in enumerate(RETRACTS):
        cx = 1.6 + k * 3.0
        a = Obj(f'retract {r} A', zb, zb + TEST_H, (lambda cx: lambda z: [(Circ(cx, 21.6, 1.0), 'walls:2')])(cx))
        b = Obj(f'retract {r} B', zb, zb + TEST_H, (lambda cx: lambda z: [(Circ(cx, 28.4, 1.0), 'walls:2')])(cx))
        first, second = (a, b) if k % 2 == 0 else (b, a)
        second.retract_in = r
        second.label = f'retraction {r} mm'
        objs += [first, second]

    # temperature tower 10 x 7 mm, pedestal up to TEST_H, then 6 segments:
    # 2 groove layers (inset 0.8) + 13 layers with a 45 deg overhang on the left side
    tx0, ty0, tx1, ty1 = 19.5, 22.4, 29.4, 29.4
    tz0 = zb
    seg_z0 = TEST_H
    tower_h = TEST_H + len(TEMPS) * SEG_LAYERS * LH

    def tower(z):
        if z <= seg_z0 + 1e-6:
            return [(Rect(tx0, ty0, tx1, ty1), 'solid')]
        li = int(round((z - seg_z0) / LH)) - 1
        k = li % SEG_LAYERS
        if k < 2:
            return [(Rect(tx0 + 0.8, ty0 + 0.8, tx1 - 0.8, ty1 - 0.8), 'solid')]
        grow = (k - 1) * LH               # 45 deg: 0.2 mm per 0.2 mm layer
        shapes = [(Rect(max(tx0, tx0 + 2.6 - grow), ty0, tx1, ty1), 'solid')]
        # segment number 1..6 standing out 0.7 mm from the front face (layers 2..13 of the segment)
        if 2 <= k <= 13:
            v = (k - 2 + 0.5) * LH
            for a, b in seg7_slice(li // SEG_LAYERS + 1, v, 1.6, (12 - 1) * LH):
                shapes.append((Rect(26.2 + a, ty0 - 0.7, 26.2 + b, ty0 + 0.05), 'walls:1'))
        return shapes
    objs.append(Obj('temperature tower', tz0, tz0 + tower_h, tower, label='temperature tower'))

    # two heat-load spikes on top of the tower
    sz0 = tz0 + tower_h
    for i, cx in enumerate((tx0 + 2.6, tx1 - 2.6)):
        def spike(z, cx=cx):
            r = 2.2 * (1 - (z - LH / 2) / SPIKE_H)
            return [(Circ(cx, (ty0 + ty1) / 2, r), 'walls:9')] if r > 0.2 else []
        objs.append(Obj(f'spike {i + 1}', sz0, sz0 + SPIKE_H, spike, label='heat load spike'))
    return objs, sz0


# ---------------------------------------------------------------- G-code writer
class Writer:
    def __init__(self, mat, ext, ox, oy):
        self.m, self.x = mat, ext
        self.ox, self.oy = ox, oy
        self.out = []
        self.pos = (0.0, 0.0)
        self.time = 0.0
        self.fil = 0.0
        self.cur_f = None
        self.retracted = False

    def g(self, s):
        self.out.append(s)

    def move(self, x, y, f, e=None):
        X, Y = x + self.ox, y + self.oy
        d = math.hypot(x - self.pos[0], y - self.pos[1])
        self.time += d / f
        fs = '' if self.cur_f == f else f'F{f * 60:.0f} '
        self.cur_f = f
        if e is None:
            self.g(f'G0 {fs}X{X:.3f} Y{Y:.3f}')
        else:
            self.fil += e
            self.g(f'G1 {fs}X{X:.3f} Y{Y:.3f} E{e:.5f}')
        self.pos = (x, y)

    def retract(self, length):
        if length > 0 and not self.retracted:
            self.g(f'G1 F{self.x["rspeed"] * 60:.0f} E-{length:.4f}')
            self.cur_f = None
            self.time += length / self.x['rspeed']
            self.retracted = length

    def unretract(self):
        if self.retracted:
            self.g(f'G1 F{self.x["rspeed"] * 60:.0f} E{self.retracted:.4f}')
            self.cur_f = None
            self.time += self.retracted / self.x['rspeed']
            self.retracted = False


def layer_paths(obj, z_local, layer, first):
    """Return list of (type, polyline_or_segment, is_loop) for one object at one layer."""
    w = W0 if first else W
    paths = []
    for shape, mode in obj.shapes(z_local):
        if mode == 'stroke':
            for pl in shape.lines:
                paths.append(('WALL-OUTER', pl))
            continue
        if mode == 'solid':
            loop = shape.inset(w / 2)
            if not loop:
                continue
            paths.append(('WALL-OUTER', loop.loop()))
            inner = shape.inset(w * 1.5)
            if inner:
                paths.append(('WALL-INNER', inner.loop()))
                fill = shape.inset(w * 2 - 0.08)
                if fill:
                    ang = math.pi / 4 if layer % 2 == 0 else -math.pi / 4
                    for seg in solid_fill(fill, ang, w):
                        paths.append(('SKIN', list(seg)))
        else:
            n = int(mode.split(':')[1])
            loops = []
            for i in range(n):
                s = shape.inset(w / 2 + i * w)
                if not s:
                    break
                loops.append(s)
            if not loops:
                # feature thinner than one line: single short loop / dot
                s = shape.inset(0.05) or shape
                loops = [s]
            for i, s in enumerate(reversed(loops)):
                paths.append(('WALL-OUTER' if i == len(loops) - 1 else 'WALL-INNER', s.loop()))
    return paths


def generate(mat_name, ext_name, ox, oy):
    mat, ext = MATERIALS[mat_name], EXTRUDERS[ext_name]
    objs, spike_z0 = build_objects()
    top = max(o.z1 for o in objs)
    n_layers = int(round(top / LH))
    wr = Writer(mat, ext, ox, oy)
    body = wr
    tower_start = BASE_LAYERS + int(round(TEST_H / LH))
    spike_start = int(round(spike_z0 / LH))

    def park_and_wait(temp, z):
        body.retract(ext['retract'])
        body.g(f'G0 F{TRAVEL_F * 60} X{ox + PLATE + 12:.3f} Y{oy + PLATE / 2:.3f} ; park beside the plate')
        body.cur_f = None
        body.pos = (PLATE + 12, PLATE / 2)
        body.g(f'M109 S{temp} ; wait')
        body.time += 40

    cur_temp = mat['ref']
    for L in range(n_layers):
        z = (L + 1) * LH
        first = L == 0
        h = LH
        body.g(f';LAYER:{L}')
        body.g(f'G1 F600 Z{z:.3f}')
        if L == 2:
            body.g(f'M106 S{round(mat["fan"] * 2.55)}')
        # temperature plan
        if tower_start <= L < spike_start:
            seg = (L - tower_start) // SEG_LAYERS
            t = TEMPS[seg]
            if t != cur_temp:
                if L == tower_start:
                    park_and_wait(t, z)
                else:
                    body.g(f'M104 S{t} ; tower segment {seg + 1}: {t} C')
                cur_temp = t
        elif L == spike_start and cur_temp != mat['ref']:
            park_and_wait(mat['ref'], z)
            cur_temp = mat['ref']

        # collect paths for this layer
        layer = []
        for o in objs:
            if o.z0 - 1e-6 <= z - h and z <= o.z1 + 1e-6:
                p = layer_paths(o, z - o.z0, L, first)
                if p:
                    layer.append((o, p))
        if not layer:
            break
        # estimate layer time at nominal speeds for min-layer-time slowdown
        def nominal(o, typ):
            if first:
                return mat['first']
            if o.speed:
                return o.speed
            return {'WALL-OUTER': mat['outer'], 'WALL-INNER': mat['inner']}.get(typ, mat['solid'])
        ext_t = 0.0
        for o, paths in layer:
            for typ, pl in paths:
                ln = sum(math.hypot(pl[i + 1][0] - pl[i][0], pl[i + 1][1] - pl[i][1]) for i in range(len(pl) - 1))
                ext_t += ln / nominal(o, typ)
        slow = 1.0
        if ext_t < MIN_LAYER_TIME and L >= BASE_LAYERS:
            slow = max(ext_t / MIN_LAYER_TIME, 0.0)
        if slow < 1:
            body.g(f';MINLAYERTIME slowdown x{slow:.2f} (min {MIN_SPEED:.0f} mm/s)')

        prev = None
        for o, paths in layer:
            if prev is not o:
                if prev is not None:
                    rlen = o.retract_in if o.retract_in is not None else ext['retract']
                    if o.retract_in is not None:
                        body.g(f';RETRACTION TEST {o.retract_in} mm')
                    body.retract(rlen)
                if o.flow:
                    body.g(f'M221 S{o.flow} ; {o.label}')
                if o.speed:
                    body.g(f'; {o.label}')
            prev_type = None
            for typ, pl in paths:
                f = nominal(o, typ)
                if slow < 1:
                    f = max(MIN_SPEED, f * slow) if f * slow < f else f
                body.move(pl[0][0], pl[0][1], TRAVEL_F)
                body.unretract()
                if typ != prev_type:
                    body.g(f';TYPE:{typ}')
                    prev_type = typ
                w = W0 if first else W
                for i in range(1, len(pl)):
                    d = math.hypot(pl[i][0] - body.pos[0], pl[i][1] - body.pos[1])
                    body.move(pl[i][0], pl[i][1], f, d * w * h / FIL_AREA)
            if o.flow:
                body.g('M221 S100')
            prev = o
        body.retract(ext['retract'])

    header = [
        ';FLAVOR:Marlin',
        f';TIME:{int(wr.time * 1.15)}',
        f';Filament used: {wr.fil / 1000:.3f}m',
        f';Layer height: {LH:.2f}',
        f';Generated with compact30_gen.py (no slicer) - {mat_name}, {ext_name} extruder',
        f';Test: 98_COMPACT_30x30_{mat_name}_{ext_name}',
        '; One 30x33x1 mm base plate (30x30 tests + 3 mm front label strip), top view, front = -Y:',
        '; raised numbers 1..n mark each element left->right / front->back / tower bottom->top',
        f'; front row flow squares 4x4 mm, left->right {FLOWS} % (M221)',
        f'; speed walls 18 mm, front->back {SPEEDS} mm/s',
        f'; rear left: 6 pillar pairs, retraction left->right {RETRACTS} mm (travel A<->B only)',
        f'; right middle: cubes (back row) and half-sunk spheres (front row) {DETAILS} mm, left->right',
        f'; rear right: temperature tower 3 mm segments bottom->top {TEMPS} C, base and spikes at {mat["ref"]} C',
        '; tower top: two heat-load spikes printed alone (short layers)',
        f';Estimated time ~{wr.time * 1.15 / 60:.0f} min, filament ~{wr.fil / 1000:.2f} m',
        f'M140 S{mat["bed"]}',
        'M104 S150 ; preheat nozzle (no ooze)',
        'G90',
        'M83 ; relative extrusion',
        'G28',
        ';M420 S1 ; <- uncomment to enable saved bed mesh (ABL / UBL)',
        f'M190 S{mat["bed"]}',
        f'M109 S{mat["ref"]}',
        'M107',
        'M221 S100',
        ';TYPE:SKIRT',
        'G1 Z2.0 F600',
        'G0 X3.00 Y20.00 F6000',
        'G1 Z0.28 F600',
        f'G1 X3.00 Y140.00 E{120 * 0.5 * 0.28 / FIL_AREA:.4f} F1500',
        'G1 X3.50 Y140.00 F6000',
        f'G1 X3.50 Y40.00 E{100 * 0.5 * 0.28 / FIL_AREA:.4f} F1500',
        f'G1 F{ext["rspeed"] * 60} E-{ext["retract"]:.4f}',
        f';LAYER_COUNT:{sum(1 for l in wr.out if l.startswith(";LAYER:"))}',
    ]
    wr.retracted = ext['retract']   # after the purge line
    footer = [
        ';TYPE:CUSTOM',
        'M221 S100',
        'G91', 'G1 Z10 F600', 'G90',
        f'G0 X{ox + PLATE / 2:.1f} Y{min(oy + PLATE + 60, 200):.1f} F3000 ; present print',
        'M106 S0', 'M104 S0', 'M140 S0', 'M84 X Y E',
    ]
    return '\n'.join(header + wr.out + footer) + '\n', wr.time * 1.15


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.dirname(os.path.abspath(__file__)))
    ap.add_argument('--bed-center', nargs=2, type=float, default=[110, 110])
    a = ap.parse_args()
    ox, oy = a.bed_center[0] - PLATE / 2, a.bed_center[1] - (PLATE_Y0 + PLATE) / 2
    for m in MATERIALS:
        for e in EXTRUDERS:
            g, t = generate(m, e, ox, oy)
            d = os.path.join(a.out, f'{m}_{e}')
            os.makedirs(d, exist_ok=True)
            p = os.path.join(d, f'98_COMPACT_30x30_all_tests_{m}_{e}.gcode')
            with open(p, 'w') as fh:
                fh.write(g)
            print(f'{p}: ~{t / 60:.0f} min, {len(g) // 1024} kB')


if __name__ == '__main__':
    main()
