import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Circle, FancyBboxPatch
plt.rcParams['font.family']='DejaVu Sans'
FLOWS=[80,90,100,110,120,130]; SPEEDS=[30,50,70,100,150]; DET=[0.8,1.2,1.5]
RET=[0.1,0.5,1,2,4,6]; TEMPS=[230,220,210,200,190,180]
C=dict(flow='#2b8cbe',speed='#e6550d',det='#31a354',ret='#756bb1',tow='#de2d26',plate='#eeeeee')
fig=plt.figure(figsize=(16,10.5))
ax=fig.add_axes([0.02,0.06,0.62,0.86]); af=fig.add_axes([0.67,0.06,0.31,0.86])
ax.add_patch(Rectangle((0,-3),30,33,fc=C['plate'],ec='#888',lw=1.5))
ax.add_patch(Rectangle((0,-3),30,3,fc='#dddddd',ec='none'))
def num(x,y,n,c): ax.text(x,y,str(n),ha='center',va='center',fontsize=13,fontweight='bold',color='white',
    bbox=dict(boxstyle='circle,pad=0.18',fc=c,ec='none'))
for i,v in enumerate(FLOWS):
    x0=0.6+i*4.85; ax.add_patch(Rectangle((x0,.6),4,4,fc=C['flow'],alpha=.35,ec=C['flow']))
    ax.text(x0+2,2.6,f'{v} %',ha='center',va='center',fontsize=9,color='#0b4f75')
    num(x0+2,-1.5,i+1,C['flow'])
for i,v in enumerate(SPEEDS):
    y0=6+3*i; ax.add_patch(Rectangle((.6,y0),18,2.2,fc='none',ec=C['speed'],lw=2.5))
    ax.text(9.6,y0+1.1,f'{v} mm/s',ha='center',va='center',fontsize=9,color='#8c2d04')
    num(19.7,y0+1.1,i+1,C['speed'])
for i,v in enumerate(DET):
    cx=21.5+3.3*i
    ax.add_patch(Circle((cx,12),v/2+.15,fc=C['det'],alpha=.6))
    ax.add_patch(Rectangle((cx-v/2-.15,18-v/2-.15),v+.3,v+.3,fc=C['det'],alpha=.6))
    num(cx,15,i+1,C['det']); ax.text(cx,10.4,f'{v}',ha='center',fontsize=9,color='#006d2c')
ax.text(24.8,20.2,'kostičky',ha='center',fontsize=9,color='#006d2c')
ax.text(24.8,8.9,'koule',ha='center',fontsize=9,color='#006d2c')
for k,v in enumerate(RET):
    cx=1.6+3*k
    for y in (21.6,28.4): ax.add_patch(Circle((cx,y),1,fc=C['ret'],alpha=.6))
    ax.plot([cx,cx],[22.6,27.4],ls=':',color=C['ret'])
    num(cx,25,k+1,C['ret']); ax.text(cx,29.95,f'{v}',ha='center',va='bottom',fontsize=9,color='#3f007d')
ax.text(19.0,21.6,'A',fontsize=9,color=C['ret'],va='center'); ax.text(19.0,28.4,'B',fontsize=9,color=C['ret'],va='center')
ax.add_patch(Rectangle((19.5,22.4),9.9,7,fc=C['tow'],alpha=.3,ec=C['tow'],lw=2))
ax.text(24.45,26.4,'TEPLOTNÍ\nVĚŽ',ha='center',va='center',fontsize=10,fontweight='bold',color='#a50f15')
ax.text(24.45,23.4,'čísla 1–6 na přední stěně',ha='center',fontsize=7.5,color='#a50f15')
# section titles
kw=dict(fontsize=11,fontweight='bold')
ax.text(15,-4.3,'FLOW (M221)  –  čísla 1–6 na proužku vpředu',ha='center',color=C['flow'],**kw)
ax.text(-0.8,13,'RYCHLOST TISKU\nčísla vpravo od stěn',rotation=90,ha='center',va='center',color=C['speed'],**kw)
ax.text(-0.8,25,'RETRAKCE [mm]',rotation=90,ha='center',va='center',color=C['ret'],**kw)
ax.text(24.8,6.6,'DETAILY [mm]',ha='center',color=C['det'],**kw)
ax.text(9.5,31.3,'délka retrakce (přejezd A↔B)',ha='center',fontsize=9,color=C['ret'])
ax.annotate('',xy=(31.3,-3),xytext=(31.3,3),arrowprops=dict(arrowstyle='->',color='#555'))
ax.text(31.6,0,'vpředu\n(−Y)',fontsize=8,color='#555',va='center')
ax.set_xlim(-2.2,33.5); ax.set_ylim(-5.2,32.3); ax.set_aspect('equal'); ax.axis('off')
ax.set_title('Půdorys (pohled shora) – deska 30×33 mm',fontsize=14,fontweight='bold')
# front view of tower
for i,t in enumerate(TEMPS):
    z0=6+3*i
    af.add_patch(Rectangle((0,z0),9.9,3,fc=C['tow'],alpha=.12+.08*(5-i),ec='#a50f15'))
    af.text(1.7,z0+1.5,str(i+1),ha='center',va='center',fontsize=15,fontweight='bold',color='white',
        bbox=dict(boxstyle='round,pad=0.25',fc='#a50f15',ec='none'))
    af.text(6,z0+1.5,f'{t} °C',ha='center',va='center',fontsize=13,fontweight='bold',color='#67000d')
af.add_patch(Rectangle((-10,0),20.5,1,fc='#ccc',ec='#888')); af.text(-4.5,.5,'deska',ha='center',va='center',fontsize=9)
af.add_patch(Rectangle((0,1),9.9,5,fc='#f3d0d0',ec='#a50f15'))
af.text(4.95,3.5,'podstavec\n(ref. teplota)',ha='center',va='center',fontsize=9)
for x in (2.5,7.4):
    af.add_patch(plt.Polygon([(x-2.2,24),(x+2.2,24),(x,32)],fc='#fdae6b',ec='#e6550d'))
af.text(4.95,33,'2 špičky – heat load\n(ref. teplota: PLA 205, PETG 195 °C)',ha='center',fontsize=9)
for i in range(5):
    y0=1+i*1.1; af.add_patch(Rectangle((-9.4,y0),9,.6,fc='none',ec=C['speed'],lw=1))
af.text(-4.9,7.3,'nízké testy\nZ 1–6 mm',ha='center',fontsize=9,color='#555')
af.set_xlim(-10.5,12); af.set_ylim(-1,36); af.set_aspect('equal'); af.axis('off')
af.set_title('Pohled zepředu – teplotní věž\n(segmenty po 3 mm, číslo zespodu)',fontsize=14,fontweight='bold')
fig.suptitle('98 compact test – co je který prvek',fontsize=18,fontweight='bold',y=.985)
fig.text(.02,.015,'Číslo vítězného prvku najděte v tabulce v test-gcodes/README.md. Retrakce: Bowden i Direct mají stejné hodnoty, ostatní přejezdy mají výchozí retrakci.',fontsize=10,color='#444')
fig.savefig(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)),'..','98_compact_test_schema.png'),dpi=110)
