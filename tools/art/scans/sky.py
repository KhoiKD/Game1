"""Tone-maps the sky scan into a picture for the browser; the sun itself is painted out, because the game draws its own."""
import numpy as np
from PIL import Image
import os
OUT = os.environ.get('ART_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../fps/public/art/'))
def read_hdr(p):
    d=open(p,'rb').read(); i=d.index(b'\n\n')+2; j=d.index(b'\n',i); dims=d[i:j].split(); h,w=int(dims[1]),int(dims[3]); b=np.frombuffer(d,np.uint8,offset=j+1); out=np.zeros((h,w,4),np.uint8); k=0
    for y in range(h):
        k+=4
        for c in range(4):
            x=0
            while x<w:
                n=int(b[k]); k+=1
                if n>128: out[y,x:x+n-128,c]=b[k]; k+=1; x+=n-128
                else: out[y,x:x+n,c]=b[k:k+n]; k+=n; x+=n
    e=out[...,3].astype(int); return out[...,:3].astype(np.float32)*np.where(e>0,np.ldexp(1.0,e-136),0)[...,None].astype(np.float32)
im=read_hdr('raw/sky.hdr'); l=im@np.array([.2126,.7152,.0722]); h,w=l.shape
y,x=np.unravel_index(np.argmax(l),l.shape); print(im.shape,'sun px',x,y,'elev',90-180*(y+.5)/h,'azim(deg from left)',360*(x+.5)/w,'max',l.max(),'median',np.median(l[:h//2]),'p99',np.percentile(l[:h//2],[50,90,99,99.9]))
im=im[:1056]  # just past the horizon
l=im@np.array([.2126,.7152,.0722],np.float32); k=np.minimum(1,7/np.maximum(l,1e-6)); im=im*k[...,None]
# Paint out what is left of the sun: a soft dip to its surroundings.
y,x=np.mgrid[0:im.shape[0],0:im.shape[1]]; d=np.hypot((x-2455)*np.cos(np.radians(37.8)),y-593)
im=np.roll(im,2048-2455,1)  # sun at the middle column
enc=np.clip(im/(1+im/3.0)/ (7/(1+7/3.0)),0,1); srgb=np.where(enc<.0031308,enc*12.92,1.055*enc**(1/2.4)-.055)
rng=np.random.default_rng(1); out=(np.clip(srgb*255+rng.random(srgb.shape)-.5,0,255)+.5).astype(np.uint8)
Image.fromarray(out).save(OUT + 'sky.webp',quality=90,method=6)
print(im.max(), np.median(im[:900],axis=(0,1)), im[1000:1024].mean((0,1)))
