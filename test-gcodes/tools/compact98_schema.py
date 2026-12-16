#!/usr/bin/env python3
"""Schematic of the 98 compact test (50x50 mm): which element is which test and value.
Writes ../98_compact_test_schema.png (Czech) and ../98_compact_test_schema_en.png (English,
used by the Inspector test guide). Needs matplotlib.  Usage: compact98_schema.py [cs|en|all]"""
import os
import subprocess
import sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.text

LANG = sys.argv[1] if len(sys.argv) > 1 else 'all'
if LANG == 'all':
    for lg in ('cs', 'en'):
        subprocess.run([sys.executable, os.path.abspath(__file__), lg], check=True)
    sys.exit(0)
EN = {
    '98 compact test – co je který prvek': '98 compact test – which element is which',
    'Půdorys (pohled shora) – deska přesně 50×50 mm': 'Top view – plate exactly 50 × 50 mm',
    'Pohled zepředu – teplotní věž\n(segmenty po 3 mm, číslo zespodu)': 'Front view – temperature tower\n(3 mm segments, numbered from the bottom)',
    '2 špičky – heat load\n(ref. teplota: PLA 205, PETG 195 °C)': '2 spikes – heat load\n(reference temp: PLA 205, PETG 195 °C)',
    'FLOW (M221) – čísla 1–6 na proužku vpředu': 'FLOW (M221) – numbers 1–6 on the front strip',
    'MOSTY\n(přemostění)': 'BRIDGES',
    'RETRAKCE [mm] – přejezd A↔B': 'RETRACTION [mm] – travel A↔B',
    'RYCHLOST TISKU': 'PRINT SPEED',
    'TEPLOTNÍ\nVĚŽ 10×10': 'TEMPERATURE\nTOWER 10×10',
    'deska 1 mm': 'plate 1 mm',
    'kotouč\nØ6,0': 'disc\nØ6.0',
    'koule Ø10\n1 perimetr\nvrstva 0,1': 'sphere Ø10\n1 perimeter\nlayer 0.1',
    'koule': 'sphere',
    'mikro kostička\n0,5×0,5×0,5 mm\n1 perimetr': 'micro cube\n0.5×0.5×0.5 mm\n1 perimeter',
    'nízké testy\nZ 1–9 mm': 'low tests\nZ 1–9 mm',
    'podstavec\n(ref. teplota)': 'pedestal\n(ref. temp)',
    'vpředu\n(−Y)': 'front\n(−Y)',
    'vypadávací test\nmezera 0,2 mm': 'fall-out test\ngap 0.2 mm',
    'čisticí věž 5×5\n(retrakce při\nkaždém přejezdu)': 'wipe tower 5×5\n(retraction on\nevery visit)',
    'čisticí\nvěž': 'wipe\ntower',
    'čísla na přední stěně': 'numbers on the front face',
    '← 50,0 mm (změřte posuvkou X i Y) →': '← 50.0 mm (measure X and Y with a caliper) →',
    'Číslo vítězného prvku najděte v tabulce v test-gcodes/README.md. Retrakce: Bowden i Direct mají stejné hodnoty, ostatní přejezdy mají výchozí retrakci.':
        'Look up the number of the best element in the test guide table. Retraction: same values for Bowden and Direct; other travel uses the default retraction.',
}
if LANG == 'en':
    _set = matplotlib.text.Text.set_text
    matplotlib.text.Text.set_text = lambda self, t: _set(self, EN.get(t, t) if isinstance(t, str) else t)
from matplotlib.patches import Rectangle, Circle, Polygon

plt.rcParams['font.family'] = 'DejaVu Sans'
FLOWS = [80, 90, 100, 110, 120, 130]
SPEEDS = [30, 50, 70, 100, 150]
BRIDGES = [4, 8, 12]
RET = [0.1, 0.5, 1, 2, 4, 6]
TEMPS = [230, 220, 210, 200, 190, 180]
C = dict(flow='#2b8cbe', speed='#e6550d', det='#31a354', ret='#756bb1', tow='#de2d26', wipe='#8c6d31')

fig = plt.figure(figsize=(17, 10.5))
ax = fig.add_axes([0.01, 0.06, 0.64, 0.86])
af = fig.add_axes([0.67, 0.06, 0.32, 0.86])
ax.add_patch(Rectangle((0, 0), 50, 50, fc='#eeeeee', ec='#777', lw=1.5))
ax.add_patch(Rectangle((0, 0), 50, 3.5, fc='#dddddd', ec='none'))


def num(x, y, n, c, fs=12):
    ax.text(x, y, str(n), ha='center', va='center', fontsize=fs, fontweight='bold', color='white',
            bbox=dict(boxstyle='circle,pad=0.2', fc=c, ec='none'))


for i, v in enumerate(FLOWS):
    x0 = 1 + i * 6
    ax.add_patch(Rectangle((x0, 4), 5, 5, fc=C['flow'], alpha=.35, ec=C['flow']))
    ax.text(x0 + 2.5, 6.5, f'{v} %', ha='center', va='center', fontsize=9, color='#0b4f75')
    num(x0 + 2.5, 1.8, i + 1, C['flow'])
for i, v in enumerate(SPEEDS):
    y0 = 10 + 3.2 * i
    ax.add_patch(Rectangle((1, y0), 22, 2.2, fc='none', ec=C['speed'], lw=2.5))
    ax.text(12, y0 + 1.1, f'{v} mm/s', ha='center', va='center', fontsize=9, color='#8c2d04')
    num(24.6, y0 + 1.1, i + 1, C['speed'])
for i, sp in enumerate(BRIDGES):
    y0 = 10.5 + 4 * i
    x0, x1 = 32.5, 32.5 + sp + 4
    ax.add_patch(Rectangle((x0, y0), 2, 3, fc=C['det'], alpha=.7))
    ax.add_patch(Rectangle((x1 - 2, y0), 2, 3, fc=C['det'], alpha=.7))
    ax.add_patch(Rectangle((x0 + 2, y0 + .3), sp, 2.4, fc='none', ec=C['det'], lw=1.5, ls='--'))
    ax.text(x0 + 2 + sp / 2, y0 + 1.5, f'{sp} mm', ha='center', va='center', fontsize=8.5, color='#006d2c')
    num(31.1, y0 + 1.5, i + 1, C['det'])
ax.text(38.3, 7.6, 'MOSTY\n(přemostění)', ha='center', fontsize=10, fontweight='bold', color=C['det'])
ax.add_patch(Rectangle((44.75, 11.75), .5, .5, fc='#000'))
ax.annotate('mikro kostička\n0,5×0,5×0,5 mm\n1 perimetr', xy=(45, 12.3), xytext=(46.3, 6.6), fontsize=7.5,
            ha='center', color='#006d2c', arrowprops=dict(arrowstyle='-', color='#006d2c'))
ax.add_patch(Circle((33, 30), 5, fc=C['det'], alpha=.35, ec=C['det']))
ax.add_patch(Circle((33, 30), 3.2, fc='#eeeeee', ec=C['det']))
ax.add_patch(Circle((33, 30), 3.0, fc=C['det'], alpha=.6))
ax.text(33, 30, 'kotouč\nØ6,0', ha='center', va='center', fontsize=7.5, color='white', fontweight='bold')
ax.text(33, 24.0, 'vypadávací test\nmezera 0,2 mm', ha='center', va='center', fontsize=8, color='#006d2c')
ax.add_patch(Circle((44, 30), 5, fc='none', ec=C['det'], lw=2))
ax.add_patch(Circle((44, 30), 4, fc='none', ec=C['det'], lw=1, ls=':'))
ax.text(44, 30, 'koule Ø10\n1 perimetr\nvrstva 0,1', ha='center', va='center', fontsize=7.5, color='#006d2c')
for k, v in enumerate(RET):
    cx = 2.5 + 4 * k
    for y in (29, 36):
        ax.add_patch(Circle((cx, y), 1, fc=C['ret'], alpha=.6))
    ax.plot([cx, cx], [30, 35], ls=':', color=C['ret'])
    num(cx, 32.5, k + 1, C['ret'])
    ax.text(cx, 37.6, f'{v}', ha='center', va='bottom', fontsize=9, color='#3f007d')
ax.text(12.5, 40.3, 'RETRAKCE [mm] – přejezd A↔B', ha='center', fontsize=10, fontweight='bold', color=C['ret'])
ax.text(24.6, 29, 'A', fontsize=9, color=C['ret'], va='center')
ax.text(24.6, 36, 'B', fontsize=9, color=C['ret'], va='center')
ax.add_patch(Rectangle((38, 38), 10, 10, fc=C['tow'], alpha=.3, ec=C['tow'], lw=2))
ax.text(43, 44, 'TEPLOTNÍ\nVĚŽ 10×10', ha='center', va='center', fontsize=10, fontweight='bold', color='#a50f15')
ax.text(43, 39.2, 'čísla na přední stěně', ha='center', fontsize=7, color='#a50f15')
ax.add_patch(Rectangle((31, 42), 5, 5, fc=C['wipe'], alpha=.35, ec=C['wipe'], lw=1.5))
ax.text(33.5, 44.5, 'čisticí\nvěž', ha='center', va='center', fontsize=8, color='#543005')
ax.text(25, -1.3, 'FLOW (M221) – čísla 1–6 na proužku vpředu', ha='center', color=C['flow'], fontsize=11, fontweight='bold')
ax.text(-1.3, 16.5, 'RYCHLOST TISKU', rotation=90, ha='center', va='center', color=C['speed'], fontsize=11, fontweight='bold')
ax.annotate('', xy=(51.5, 0), xytext=(51.5, 8), arrowprops=dict(arrowstyle='->', color='#555'))
ax.text(51.9, 4, 'vpředu\n(−Y)', fontsize=8, color='#555', va='center')
ax.text(25, 50.8, '← 50,0 mm (změřte posuvkou X i Y) →', ha='center', fontsize=9, color='#444')
ax.set_xlim(-2.5, 55)
ax.set_ylim(-2.6, 52.3)
ax.set_aspect('equal')
ax.axis('off')
ax.set_title('Půdorys (pohled shora) – deska přesně 50×50 mm', fontsize=14, fontweight='bold')

for i, t in enumerate(TEMPS):
    z0 = 9 + 3 * i
    af.add_patch(Rectangle((0, z0), 10, 3, fc=C['tow'], alpha=.12 + .08 * (5 - i), ec='#a50f15'))
    af.text(1.7, z0 + 1.5, str(i + 1), ha='center', va='center', fontsize=14, fontweight='bold', color='white',
            bbox=dict(boxstyle='round,pad=0.25', fc='#a50f15', ec='none'))
    af.text(6, z0 + 1.5, f'{t} °C', ha='center', va='center', fontsize=13, fontweight='bold', color='#67000d')
af.add_patch(Rectangle((-13, 0), 25, 1, fc='#ccc', ec='#888'))
af.text(-6, .5, 'deska 1 mm', ha='center', va='center', fontsize=8)
af.add_patch(Rectangle((0, 1), 10, 8, fc='#f3d0d0', ec='#a50f15'))
af.text(5, 5, 'podstavec\n(ref. teplota)', ha='center', va='center', fontsize=9)
for x in (2.6, 7.4):
    af.add_patch(Polygon([(x - 2.2, 27), (x + 2.2, 27), (x, 35)], fc='#fdae6b', ec='#e6550d'))
af.text(5, 36, '2 špičky – heat load\n(ref. teplota: PLA 205, PETG 195 °C)', ha='center', fontsize=9)
af.add_patch(Rectangle((-6, 1), 5, 26, fc=C['wipe'], alpha=.3, ec=C['wipe']))
af.text(-3.5, 14, 'čisticí věž 5×5\n(retrakce při\nkaždém přejezdu)', rotation=90, ha='center', va='center', fontsize=8, color='#543005')
af.add_patch(Polygon([(-12.5, 1), (-7.5, 1), (-6.9, 4), (-8, 7.5), (-10, 9), (-12, 7.5), (-13.1, 4)], fc='none', ec=C['det']))
af.text(-10, 5, 'koule', ha='center', fontsize=8, color='#006d2c')
af.text(-10, 10, 'nízké testy\nZ 1–9 mm', ha='center', fontsize=8.5, color='#555')
af.set_xlim(-14, 13)
af.set_ylim(-1, 39)
af.set_aspect('equal')
af.axis('off')
af.set_title('Pohled zepředu – teplotní věž\n(segmenty po 3 mm, číslo zespodu)', fontsize=14, fontweight='bold')
fig.suptitle('98 compact test – co je který prvek', fontsize=18, fontweight='bold', y=.985)
fig.text(.02, .015, 'Číslo vítězného prvku najděte v tabulce v test-gcodes/README.md. '
         'Retrakce: Bowden i Direct mají stejné hodnoty, ostatní přejezdy mají výchozí retrakci.', fontsize=10, color='#444')
fig.savefig(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '98_compact_test_schema.png' if LANG == 'cs' else '98_compact_test_schema_en.png'), dpi=110)
