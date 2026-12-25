"""Weathered cut stone for the ruins: blocks, pillar drums, paving, and a standing stone with the valley's script. Each piece is its own bone, so the game can take them apart."""
from sculpt import *
import random
def make():
    m = Model(); rng = random.Random(8)
    m.mat('stone', 0xffffff, 0xb0aca4, rough=.9, detail=1, amp=.012, freq=11, mottle=3, edge=.5); m.mat('light', 0x58ffa0, 0x2be07e, rough=.4, glow=1, edge=0)
    m.bone('pieces', (0, 0, 0)); x = 0
    def chip(c, h, n, b):
        for _ in range(n):  # Knock corners and edges off.
            s = [rng.choice((-1, 1)) for _ in range(3)]; k = rng.randrange(3); s[k] = rng.uniform(-1, 1); p = V(*c) + V(*s) * h * 1.02; r = rng.uniform(.04, .15); m.ell(tuple(p), (r * rng.uniform(.6, 1.6), r * rng.uniform(.5, 1.2), r * rng.uniform(.6, 1.6)), 'stone', b, op=1, k=.03, R=rot(rng.uniform(0, 3), rng.uniform(0, 3), 0), detail=0)
    for i in range(5):  # Blocks, one metre on a side before scaling.
        c = V(x, 0, 0); b = m.bone(f'block{i}', c, 'pieces'); m.group(.001); h = V(.5, .5, .5); m.box(tuple(c), tuple(h), 'stone', b, r=.05); chip(c, h, 9, b); x += 1.7
    for i in range(2):  # Hexagonal drums.
        c = V(x, 0, 0); b = m.bone(f'drum{i}', c, 'pieces'); m.group(.001); m.cyl(tuple(c), .5, .5, 'stone', b, axis=(0, 1, 0), round=.05, sides=6)
        for _ in range(7): a = rng.uniform(0, 6.28); p = c + V(math.cos(a) * .54, rng.choice((-1, 1)) * .48, math.sin(a) * .54); r = rng.uniform(.06, .16); m.ell(tuple(p), (r, r * .8, r), 'stone', b, op=1, k=.03, detail=0)
        x += 1.7
    x += .3; c = V(x, 0, 0); b = m.bone('standing', c, 'pieces'); m.group(.02)  # A standing stone, two metres high here.
    m.cone(c + V(0, -1, 0), c + V(.03, .1, 0), .36, .33, 'stone', b, k=.08, flat=(1, .62), up=(0, 0, 1)); m.cone(c + V(.03, .1, 0), c + V(.07, .86, 0), .33, .22, 'stone', b, k=.08, flat=(1, .62), up=(0, 0, 1)); m.box(tuple(c + V(.02, -.2, 0)), (.27, .8, .17), 'stone', b, k=.12, r=.06)
    for _ in range(9): a = rng.uniform(0, 6.28); p = c + V(math.cos(a) * .36, rng.uniform(-.7, 1.0), math.sin(a) * .24); r = rng.uniform(.06, .15); m.ell(tuple(p), (r, r * 1.4, r), 'stone', b, op=1, k=.05, R=rot(rng.uniform(0, 3), 0, 0), detail=0)
    for s in (1, -1):
        zf = s * .215; m.cone(c + V(.015, -.5, zf), c + V(.045, .55, zf * .93), .017, .013, 'light', b, op=1, k=.01, detail=0)
        for k in range(5):
            y = -.36 + k * .2
            for d in (1, -1):
                if (k + d) % 5 == 2: continue
                p = c + V(.02 + k * .005, y, zf * 1.0); m.cone(p, p + V(d * .15, .095, -s * .018), .014, .009, 'light', b, op=1, k=.01, detail=0)
    m.build('stones', (-.62, -1.1, -.62), (x + .55, 1.12, .62), .0165, 15000, 2048, sigma=.001, eps=.0025, quality=(80, 90, 80))
if __name__ == '__main__': make()
