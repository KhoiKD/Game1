"""Sparkant: a fire ant the size of a wolf, embers banked between its plates."""
from sculpt import *
import random
def make(preview=False):
    m = Model(); rng = random.Random(5)
    m.mat('shell', 0x64190d, 0x1c0705, rough=.36, detail=2, amp=.0022, freq=78, mottle=5, edge=1.1)
    m.mat('dark', 0x2c1210, 0x0e0606, rough=.3, detail=2, amp=.0012, freq=95, mottle=8, edge=1)
    m.mat('joint', 0x8a4526, 0x3a160c, rough=.55, detail=5, amp=.0016, freq=190, mottle=9)
    m.mat('hot', 0xff7a1e, 0xe03206, rough=.6, glow=1, detail=4, amp=.002, freq=26, mottle=16, edge=0)
    m.mat('eye', 0xe8861a, 0x3a0f04, rough=.08, glow=.1, detail=2, amp=.0032, freq=105, mottle=9, edge=.2)
    B = m.bone
    B('root', (0, 0, 0)); B('thorax', (0, .72, -.05), 'root'); B('waist', (0, .65, .17), 'thorax'); B('gaster', (0, .7, .33), 'waist'); B('gaster2', (0, .76, .68), 'gaster')
    B('neck', (0, .75, -.33), 'thorax'); B('head', (0, .77, -.42), 'neck')
    # Thorax: three plates with embers in the creases.
    m.group(.004); m.ell((0, .72, -.08), (.13, .135, .27), 'hot', 'thorax', k=.02)
    m.group(.006); m.ell((0, .775, -.24), (.185, .165, .16), 'shell', 'thorax', R=rot(-.12)); m.ell((0, .64, -.2), (.12, .1, .13), 'shell', 'thorax', k=.03); m.cone((0, .93, -.34), (0, .95, -.18), .022, .034, 'shell', 'thorax', k=.03)
    m.group(.006); m.ell((0, .765, -.02), (.155, .15, .135), 'shell', 'thorax'); m.ell((0, .64, 0), (.1, .09, .14), 'shell', 'thorax', k=.03)
    m.group(.006); m.ell((0, .7, .125), (.125, .125, .105), 'shell', 'thorax')
    for s in (1, -1): m.chain([((s * .07, .78, .15), .03), ((s * .1, .88, .22), .018), ((s * .115, .97, .33), .004)], 'dark', 'thorax', k=.02)
    # Waist: two upright scales.
    m.group(.008); m.cone((0, .65, .14), (0, .67, .4), .034, .04, 'joint', 'waist', k=.01, ring=(5, .006)); m.ell((0, .69, .225), (.062, .1, .032), 'shell', 'waist', k=.02, R=rot(.2)); m.ell((0, .7, .315), (.075, .095, .036), 'shell', 'waist', k=.02, R=rot(.15))
    # Gaster: overlapping plates over a furnace.
    m.group(.003); m.ell((0, .775, .7), (.272, .25, .39), 'hot', 'gaster', k=.02)
    for i, (z, rx, ry, rz) in enumerate([(.47, .262, .24, .15), (.63, .322, .3, .165), (.81, .314, .29, .16), (.97, .235, .215, .145)]):
        m.group(.002); m.ell((0, .775 + (.012 if i in (1, 2) else 0), z), (rx, ry, rz), 'shell', 'gaster' if i < 2 else 'gaster2', R=rot(-.1)); m.box((0, .775, z + rz * .92), (.5, .5, rz * .34), 'hot', 'gaster', k=.03, op=1, R=rot(-.1), detail=0)
        for a in range(-2, 3):
            an = a * .52; x, y = math.sin(an) * rx * .97, math.cos(an) * ry * .97; m.cone((x * .93, .78 + y * .93, z + rz * .2), (x * 1.13, .785 + y * 1.13, z + rz * .72), .02, .004, 'dark', 'gaster' if i < 2 else 'gaster2', k=.022)
    m.group(.01); m.chain([((0, .76, 1.05), .07), ((0, .73, 1.16), .036), ((0, .7, 1.29), .005)], 'dark', 'gaster2', k=.02)
    # Head.
    m.group(.004); m.ell((0, .79, -.52), (.225, .185, .175), 'shell', 'head'); m.ell((0, .73, -.63), (.165, .115, .13), 'shell', 'head', k=.05); m.ell((0, .72, -.71), (.105, .055, .07), 'dark', 'head', k=.025)
    m.cone((0, .965, -.46), (0, .85, -.71), .016, .026, 'shell', 'head', k=.03)
    for s in (1, -1):
        m.ell((s * .15, .84, -.45), (.09, .085, .12), 'shell', 'head', k=.04); m.cone((s * .215, .9, -.5), (s * .13, .87, -.68), .02, .014, 'shell', 'head', k=.025)
        m.ell((s * .205, .835, -.575), (.05, .058, .075), 'dark', 'head', k=.012, op=1)
        m.cone((s * .05, .82, -.66), (s * .028, .93, -.47), .006, .004, 'hot', 'head', k=.006, op=1, detail=0)
    for s in (1, -1): m.group(.001); m.ell((s * .196, .835, -.572), (.045, .052, .068), 'eye', 'head')
    for side, s in (('L', 1), ('R', -1)):
        j = B('jaw' + side, (s * .11, .71, -.68), 'head'); m.group(.004); m.chain([((s * .11, .71, -.67), .046), ((s * .215, .705, -.8), .05), ((s * .205, .7, -.95), .034), ((s * .06, .695, -1.07), .006)], 'dark', j, k=.02, flat=(1, .72))
        for t, l in ((.25, .045), (.5, .05), (.75, .04)): x = .215 - t * .02; m.cone((s * (x - .02), .702, -.8 - t * .2), (s * (x - .02 - l * 1.4), .7, -.82 - t * .21), .018, .004, 'dark', j, k=.012)
        m.chain([((s * .235, .73, -.76), .005), ((s * .235, .728, -.93), .004)], 'hot', j, k=.004, op=1, detail=0)
        a1 = B('feeler' + side, (s * .075, .9, -.62), 'head'); a2 = B('feelerTip' + side, (s * .23, 1.09, -.74), a1)
        m.group(.01); m.cone((s * .075, .88, -.61), (s * .23, 1.09, -.74), .024, .015, 'dark', a1, k=.01); m.cone((s * .23, 1.09, -.74), (s * .34, 1.02, -1.08), .018, .011, 'joint', a2, k=.008, ring=(9, .007)); m.ell((s * .34, 1.02, -1.09), (.014, .014, .03), 'joint', a2, k=.01)
    # Legs.
    for side, s in (('L', 1), ('R', -1)):
        for i, (z, ahead) in enumerate(((-.21, -.44), (-.04, .03), (.1, .52))):
            hip, knee, ank, foot = V(s * .11, .655, z), V(s * .43, .93, z + ahead * .42), V(s * .69, .21, z + ahead * .86), V(s * .8, .02, z + ahead)
            a = B(f'leg{side}{i}a', hip, 'thorax'); b = B(f'leg{side}{i}b', knee, a); c = B(f'leg{side}{i}c', ank, b); mid = (hip + knee) / 2 + V(0, .015, 0)
            m.group(.012); m.ell(hip + V(s * .02, 0, 0), (.055, .06, .055), 'joint', a); 
            m.group(.004); m.chain([(hip + (knee - hip) * .12, .03), (mid, .056), (knee - (knee - hip) * .06, .032)], 'shell', a, k=.02); 
            m.group(.003); m.ell(knee, (.038, .038, .038), 'joint', b)
            m.group(.003); m.chain([(knee + (ank - knee) * .05, .036), (knee + (ank - knee) * .35, .038), (ank, .02)], 'shell', b, k=.015)
            for n in range(5): p = knee + (ank - knee) * (.22 + n * .16); m.cone(p, p + V(s * .02, -.035, -.055 if n % 2 else .055), .013, .003, 'dark', b, k=.01)
            m.group(.004); m.cone(ank, foot, .021, .013, 'joint', c, k=.01, ring=(5, .006))
            for d in (1, -1): m.chain([(foot, .013), (foot + V(s * .045, .012, d * .03), .009), (foot + V(s * .085, -.012, d * .035), .003)], 'dark', c, k=.008)
    m.build('ant', (-1.0, -.06, -1.2), (1.0, 1.2, 1.4), .0062, 34000, 2048, sigma=.022, eps=.0008)
if __name__ == '__main__': make()
