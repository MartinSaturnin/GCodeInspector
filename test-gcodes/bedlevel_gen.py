#!/usr/bin/env python3
"""00a Build plate leveling - live-adjust first-layer pattern, sized for the printer bed.

One 0.2 mm layer over almost the whole bed. Elements are printed in this order, so the
bed screws can be tuned while the print runs (each corner is finished before the next starts):

  4 L ------------------------------- L 3        1-4  L corner marks (CCW from front left), one serpentine line each
     \\\\         13 = = = =          ////          5-8  4 parallel single lines on each diagonal,
      7 \\\\                       //// 6                 from the corner toward the centre
   11 ||       \\\\     ////       || 12          9    solid X in the centre
      ||           \\ X //           ||          10-13 4 staggered single lines along each edge
      ||           // X \\           ||                (front, left, right, back)
      5 ////                       \\\\ 8
     ////         10 = = = =          \\\\
  1 L ------------------------------- L 2

Two sizes: Ender-3 Pro (220 x 220 bed) and Anycubic Chiron (400 x 400 bed), for every
material / extruder folder.

Usage: python3 bedlevel_gen.py [--out DIR]
"""
import argparse
import math
import os

FIL_AREA = math.pi * (1.75 / 2) ** 2
LH = 0.20            # first layer height
W = 0.50             # line width (first layer)
PRINT_F = 20         # mm/s, slow first layer so the screws can be turned while it prints
LINE_F = 25          # mm/s for the single test lines
TRAVEL_F = 150

PRINTERS = {
    # name: (bed X, bed Y, margin from bed edge to the pattern)
    'Ender3Pro_220x220': (220.0, 220.0, 15.0),
    'Chiron_400x400': (400.0, 400.0, 25.0),
}
MATERIALS = {
    'PLA': dict(temp=210, bed=60),
    'PETG': dict(temp=240, bed=75),
}
EXTRUDERS = {
    'Bowden': dict(retract=5.0, rspeed=40),
    'Direct': dict(retract=0.8, rspeed=35),
}


# ---------------------------------------------------------------- geometry
class Poly:
    """Convex polygon (CCW)."""

    def __init__(self, pts):
        area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                   for i in range(len(pts)))
        self.pts = pts if area > 0 else pts[::-1]

    def inset(self, d):
        n = len(self.pts)
        lines = []
        for i in range(n):
            (ax, ay), (bx, by) = self.pts[i], self.pts[(i + 1) % n]
            ex, ey = bx - ax, by - ay
            ln = math.hypot(ex, ey)
            nx, ny = -ey / ln, ex / ln            # inward normal for CCW
            lines.append(((ax + nx * d, ay + ny * d), (ex, ey)))
        out = []
        for i in range(n):
            (p1, d1), (p2, d2) = lines[i - 1], lines[i]
            den = d1[0] * d2[1] - d1[1] * d2[0]
            t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den
            out.append((p1[0] + d1[0] * t, p1[1] + d1[1] * t))
        p = Poly(out)
        # collapsed if orientation flipped or too small
        a2 = sum(out[i][0] * out[(i + 1) % n][1] - out[(i + 1) % n][0] * out[i][1] for i in range(n))
        return p if a2 > 0.02 and all(math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]) > 0.05
                                      for i in range(n)) else None

    def loop(self):
        return self.pts + [self.pts[0]]


def rect(x0, y0, x1, y1):
    return Poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def bar(cx, cy, ang, a, b, w):
    """Rectangle along direction ang from distance a to b from (cx, cy), width w."""
    dx, dy = math.cos(ang), math.sin(ang)
    nx, ny = -dy * w / 2, dx * w / 2
    p0 = (cx + dx * a, cy + dy * a)
    p1 = (cx + dx * b, cy + dy * b)
    return Poly([(p0[0] - nx, p0[1] - ny), (p1[0] - nx, p1[1] - ny), (p1[0] + nx, p1[1] + ny), (p0[0] + nx, p0[1] + ny)])


def clip(poly, px, py, dx, dy):
    t0, t1 = -1e9, 1e9
    pts = poly.pts
    n = len(pts)
    for i in range(n):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
        nx, ny = -(by - ay), bx - ax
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
    return (t0, t1) if t1 - t0 > 0.2 else None


def solid(poly, angle):
    """Outer loop + zig-zag fill (one line width spacing)."""
    paths = []
    outer = poly.inset(W / 2)
    if not outer:
        return paths
    paths.append(('WALL-OUTER', outer.loop()))
    fill = poly.inset(W * 1.5 - 0.05)
    if not fill:
        return paths
    dx, dy = math.cos(angle), math.sin(angle)
    nx, ny = -dy, dx
    proj = [p[0] * nx + p[1] * ny for p in fill.pts]
    c, hi, flip = min(proj) + W / 2, max(proj), False
    while c < hi:
        r = clip(fill, nx * c, ny * c, dx, dy)
        if r:
            a = (nx * c + dx * r[0], ny * c + dy * r[0])
            b = (nx * c + dx * r[1], ny * c + dy * r[1])
            paths.append(('SKIN', [b, a] if flip else [a, b]))
            flip = not flip
        c += W
    return paths


# ---------------------------------------------------------------- pattern
def pattern(S):
    """Elements 1..13 in print order on an S x S square (origin front left). Returns [(name, paths)]."""
    c = S / 2
    arm, lw = 0.16 * S, 0.025 * S                 # L corner arm length / arm width
    gap = max(2.0, 0.013 * S)                     # spacing of the parallel test lines
    els = []

    def corner(x, y, sx, sy):
        # L with its corner at (x, y), arms pointing +sx (along X) and +sy (along Y), printed as one
        # continuous serpentine of L-shaped lines parallel to the outer edges (outermost first,
        # U-turns at the arm tips), so each corner is a single uninterrupted extrusion
        n = max(3, round(lw / W))
        pts = []
        for i in range(n):
            o = W / 2 + i * W
            a = (x + sx * arm, y + sy * o)
            cc = (x + sx * o, y + sy * o)
            b = (x + sx * o, y + sy * arm)
            pts += [a, cc, b] if i % 2 == 0 else [b, cc, a]
        return [('WALL-OUTER', pts)]

    els.append(('1 corner front left', corner(0, 0, 1, 1)))
    els.append(('2 corner front right', corner(S, 0, -1, 1)))
    els.append(('3 corner back right', corner(S, S, -1, -1)))
    els.append(('4 corner back left', corner(0, S, 1, -1)))

    def diagonal(sx, sy):
        # 4 parallel lines from the corner toward the centre, snake order
        d0, d1 = 0.10 * S * math.sqrt(2), 0.37 * S * math.sqrt(2)   # distance from the corner along the diagonal
        ux, uy = sx / math.sqrt(2), sy / math.sqrt(2)
        nx, ny = -uy, ux
        x0, y0 = (0 if sx > 0 else S), (0 if sy > 0 else S)
        paths = []
        for k in range(4):
            off = (k - 1.5) * gap
            a = (x0 + ux * d0 + nx * off, y0 + uy * d0 + ny * off)
            b = (x0 + ux * d1 + nx * off, y0 + uy * d1 + ny * off)
            paths.append(('WALL-OUTER', [a, b] if k % 2 == 0 else [b, a]))
        return paths

    els.append(('5 diagonal front left', diagonal(1, 1)))
    els.append(('6 diagonal back right', diagonal(-1, -1)))
    els.append(('7 diagonal back left', diagonal(1, -1)))
    els.append(('8 diagonal front right', diagonal(-1, 1)))

    # 9 centre X: bar A full, bar B in two halves outside A
    L, bw = 0.10 * S * math.sqrt(2), 0.05 * S       # X tips 0.10 S from the centre per axis
    x9 = solid(bar(c, c, math.pi / 4, -L, L, bw), -math.pi / 4)
    x9 += solid(bar(c, c, 3 * math.pi / 4, bw / 2, L, bw), math.pi / 4)
    x9 += solid(bar(c, c, -math.pi / 4, bw / 2, L, bw), math.pi / 4)
    els.append(('9 centre X', x9))

    def edge(side):
        # 4 staggered lines parallel to an edge, outermost first; lengths 0.39 S, staggered by `gap`
        paths = []
        for k in range(4):
            a, b = 0.28 * S + k * gap, 0.67 * S + k * gap
            off = 0.15 * S - k * gap                      # distance from the edge
            if side == 'front':
                p, q = (a, off), (b, off)
            elif side == 'back':
                p, q = (0.28 * S + (3 - k) * gap, S - off), (0.67 * S + (3 - k) * gap, S - off)
            elif side == 'left':
                p, q = (off, S - b), (off, S - a)
            else:
                p, q = (S - off, a), (S - off, b)
            paths.append(('WALL-OUTER', [p, q] if k % 2 == 0 else [q, p]))
        return paths

    els.append(('10 edge lines front', edge('front')))
    els.append(('11 edge lines left', edge('left')))
    els.append(('12 edge lines right', edge('right')))
    els.append(('13 edge lines back', edge('back')))
    return els


# ---------------------------------------------------------------- writer
def generate(printer, mat_name, ext_name):
    bx, by, m = PRINTERS[printer]
    mat, ext = MATERIALS[mat_name], EXTRUDERS[ext_name]
    S = min(bx, by) - 2 * m
    ox, oy = (bx - S) / 2, (by - S) / 2
    out, pos, t, fil = [], [0.0, 0.0], 0.0, 0.0
    retracted = [False]

    def move(x, y, f, e=None):
        nonlocal t, fil
        d = math.hypot(x - pos[0], y - pos[1])
        t += d / f
        if e is None:
            out.append(f'G0 F{f * 60:.0f} X{x + ox:.3f} Y{y + oy:.3f}')
        else:
            fil += e
            out.append(f'G1 F{f * 60:.0f} X{x + ox:.3f} Y{y + oy:.3f} E{e:.5f}')
        pos[0], pos[1] = x, y

    def retract():
        nonlocal t
        if not retracted[0]:
            out.append(f'G1 F{ext["rspeed"] * 60} E-{ext["retract"]:.4f}')
            t += ext['retract'] / ext['rspeed']
            retracted[0] = True

    def unretract():
        nonlocal t
        if retracted[0]:
            out.append(f'G1 F{ext["rspeed"] * 60} E{ext["retract"]:.4f}')
            t += ext['retract'] / ext['rspeed']
            retracted[0] = False

    out.append(';LAYER:0')
    out.append(f'G1 F600 Z{LH:.3f}')
    retracted[0] = True   # after the purge line
    for name, paths in pattern(S):
        out.append(f'; ---- element {name}')
        prev_type = None
        for typ, pl in paths:
            d = math.hypot(pl[0][0] - pos[0], pl[0][1] - pos[1])
            if d > 2.0:
                retract()
            move(pl[0][0], pl[0][1], TRAVEL_F)
            unretract()
            if typ != prev_type:
                out.append(f';TYPE:{typ}')
                prev_type = typ
            f = LINE_F if typ == 'WALL-OUTER' and len(pl) == 2 else PRINT_F
            for x, y in pl[1:]:
                e = math.hypot(x - pos[0], y - pos[1]) * W * LH / FIL_AREA
                move(x, y, f, e)
    retract()

    header = [
        ';FLAVOR:Marlin',
        f';TIME:{int(t * 1.15)}',
        f';Filament used: {fil / 1000:.3f}m',
        f';Layer height: {LH:.2f}',
        f';Generated with bedlevel_gen.py (no slicer) - {mat_name}, {ext_name} extruder, {printer}',
        f';Test: 00a_Build_Plate_Leveling_{printer}_{mat_name}_{ext_name}',
        f'; One 0.2 mm layer, pattern {S:.0f} x {S:.0f} mm centred on the {bx:.0f} x {by:.0f} bed.',
        '; Print order: 1-4 corner Ls (front left, front right, back right, back left), 5-8 diagonal line',
        '; groups (front left, back right, back left, front right), 9 centre X, 10-13 edge lines (front, left, right, back).',
        '; Turn the bed screw of the area being printed until the lines are flat, slightly squished and touching.',
        f';Estimated time ~{t * 1.15 / 60:.0f} min, filament ~{fil / 1000:.2f} m',
        f'M140 S{mat["bed"]}',
        'M104 S150 ; preheat nozzle (no ooze)',
        'G90',
        'M83 ; relative extrusion',
        'G28',
        ';M420 S1 ; <- uncomment to enable saved bed mesh (ABL / UBL)',
        f'M190 S{mat["bed"]}',
        f'M109 S{mat["temp"]}',
        'M107',
        ';TYPE:SKIRT',
        'G1 Z2.0 F600',
        'G0 X3.00 Y20.00 F6000',
        'G1 Z0.28 F600',
        f'G1 X3.00 Y140.00 E{120 * 0.5 * 0.28 / FIL_AREA:.4f} F1500',
        'G1 X3.50 Y140.00 F6000',
        f'G1 X3.50 Y40.00 E{100 * 0.5 * 0.28 / FIL_AREA:.4f} F1500',
        f'G1 F{ext["rspeed"] * 60} E-{ext["retract"]:.4f}',
        ';LAYER_COUNT:1',
    ]
    footer = [
        ';TYPE:CUSTOM',
        'G91', 'G1 Z10 F600', 'G90',
        f'G0 X{bx / 2:.1f} Y{min(by - 10, by * 0.9):.1f} F3000 ; present print',
        'M106 S0', 'M104 S0', 'M140 S0', 'M84 X Y E',
    ]
    return '\n'.join(header + out + footer) + '\n', t * 1.15


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.dirname(os.path.abspath(__file__)))
    a = ap.parse_args()
    for m in MATERIALS:
        for e in EXTRUDERS:
            d = os.path.join(a.out, f'{m}_{e}')
            os.makedirs(d, exist_ok=True)
            for pr in PRINTERS:
                g, t = generate(pr, m, e)
                p = os.path.join(d, f'00a_Build_Plate_Leveling_{pr}_{m}_{e}.gcode')
                with open(p, 'w') as fh:
                    fh.write(g)
                print(f'{p}: ~{t / 60:.0f} min, {len(g) // 1024} kB')


if __name__ == '__main__':
    main()
