"""Packs scanned textures for the browser and makes the two insect and plant skins no scan covers."""
import numpy as np
import os
OUT = os.environ.get('ART_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../fps/public/art/'))
from PIL import Image, ImageFilter
def load(p,s,mode='RGB'): return Image.open(p).convert(mode).resize((s,s),Image.LANCZOS)
def save(im,n,q): im.save(OUT+n+'.webp',quality=q,method=6)
S=1024
LAYERS={'moss':'forrest_ground_01','mud':'brown_mud_leaves_01','trail':'rocky_trail','cliff':'rock_face_03','bark':'bark_brown_02','lichen':'mossy_rock'}
def layer(i,color,height,normal,rough,ao):
    c=color.convert('RGBA'); c.putalpha(height); save(c,f'surface_{i}_color',80); save(normal,f'surface_{i}_normal',88)
    save(Image.merge('RGB',(rough,ao,Image.new('L',rough.size,0))),f'surface_{i}_ra',78)
def norm8(h):
    h=np.asarray(h,float); lo,hi=np.percentile(h,[1,99]); return Image.fromarray((np.clip((h-lo)/(hi-lo),0,1)*255).astype('uint8'))
for i,n in LAYERS.items():
    p=f'raw/tex/{n}_'; ao=load(p+'ao.jpg',S,'L') if os.path.exists(p+'ao.jpg') else Image.new('L',(S,S),255)
    layer(i,load(p+'color.jpg',S),norm8(load(p+'height.jpg',S,'L')),load(p+'normal.jpg',S),load(p+'rough.jpg',S,'L'),ao)
# ---- made here: insect shell and plant flesh
rng=np.random.default_rng(3)
def worley(cells,k=2):
    pts=rng.random((cells,cells,2)); y,x=np.mgrid[0:S,0:S]/S*cells; d=np.full((k+1,S,S),9.0); ix,iy=x.astype(int),y.astype(int)
    for oy in (-1,0,1):
        for ox in (-1,0,1):
            cx,cy=(ix+ox),(iy+oy); p=pts[cy%cells,cx%cells]; dd=np.hypot(cx+p[...,0]-x,cy+p[...,1]-y); d=np.sort(np.concatenate([d,dd[None]]),0)[:k+1]
    return d
def fbm(oct0,octs):
    f=np.zeros((S,S)); fr=np.fft.fftfreq(S)*S; r=np.hypot(*np.meshgrid(fr,fr)); r[0,0]=1
    spec=np.fft.fft2(rng.standard_normal((S,S)))*np.where((r>=oct0)&(r<oct0*2**octs),r**-1.5,0); f=np.real(np.fft.ifft2(spec)); return (f-f.min())/(f.max()-f.min())
def to_normal(h,strength):
    dx=(np.roll(h,-1,1)-np.roll(h,1,1))*S*strength; dy=(np.roll(h,-1,0)-np.roll(h,1,0))*S*strength
    n=np.dstack([-dx,dy,np.ones_like(h)]); n/=np.linalg.norm(n,axis=2,keepdims=True); return Image.fromarray(((n*.5+.5)*255).astype('uint8'))
im=lambda a: Image.fromarray((np.clip(a,0,1)*255).astype('uint8'))
a=worley(26); b=worley(90,1); plates=np.clip((a[1]-a[0])*3.2,0,1); pores=np.clip(b[0]*2.6,0,1); f=fbm(4,6); scr=fbm(60,3)
shell=0.55*plates**.5+0.25*pores+0.2*f
v=.62+.25*plates+.2*(f-.5)
layer('shell',im(np.dstack([v,v*.97,v*.93])),im(shell),to_normal(shell,.0045),im(.34+.3*(1-plates)+.25*(scr-.5)+.15*(1-pores)),im(.55+.45*plates**.5))
c=worley(14); d=worley(120,1); veins=np.exp(-((c[1]-c[0])*16)**2); f=fbm(3,6)
flesh=.35*f+.3*np.clip(d[0]*2,0,1)+.5*veins
v=.7+.2*(f-.5)-.22*veins
layer('flesh',im(np.dstack([v,v,v*.95])),im(flesh),to_normal(flesh,.003),im(.42+.2*f+.12*veins),im(1-.3*veins))
# ---- textures that belong to one scan
def arm(p,s): return load(p,s)
for m,s,q in (('namaqualand_cliff_02',2048,76),('coastal_cliff_02',2048,76),('root_cluster_01',1024,78),('dead_tree_trunk_02',1024,78),('tree_stump_01',1024,78),('dry_branches_medium_01',512,78),('namaqualand_stones_01',512,78)):
    r='2k' if os.path.exists(f'raw/{m}/textures/{m}_diff_2k.jpg') else '1k'; t=f'raw/{m}/textures/{m}_'
    save(load(t+f'diff_{r}.jpg',s),m+'_color',q); save(load(t+f'nor_gl_{r}.jpg',s),m+'_normal',86); save(arm(t+f'arm_{r}.jpg',s//2),m+'_arm',76)
m='rock_moss_set_01'; t=f'raw/{m}/textures/{m}_'; save(load(t+'diff_2k.jpg',2048),m+'_color',76); save(load(t+'nor_gl_2k.jpg',2048),m+'_normal',84); g=load(t+'rough_2k.jpg',1024,'L'); save(Image.merge('RGB',(Image.new('L',g.size,255),g,Image.new('L',g.size,0))),m+'_arm',76)
for m in ('fern_02','nettle_plant','weed_plant_02'):
    t=f'raw/{m}/textures/{m}_'; save(load(t+'diff_1k.jpg',1024),m+'_color',80); save(load(t+'nor_gl_1k.jpg',512),m+'_normal',84)
for part in ('leaves',): t=f'raw/jacaranda_tree/textures/jacaranda_tree_{part}_'; save(load(t+'diff_1k.jpg',1024),'tree_'+part+'_color',80); save(load(t+'nor_gl_1k.jpg',512),'tree_'+part+'_normal',84)
