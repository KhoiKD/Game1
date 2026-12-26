"""Acornet and its elder Quercor: an acorn that grew legs of root and fists of burl. Something green burns inside the shell."""
from sculpt import *
import random, sys
def make(elder=False):
    m = Model(); rng = random.Random(21 + elder); B = m.bone
    m.mat('nut', 0x8f5a28 if not elder else 0x6e4a2a, 0x3c210e, rough=.4, detail=3, amp=.0035, freq=52, mottle=3, edge=.7)
    m.mat('bark', 0x66503a, 0x241910, rough=.88, detail=3, amp=.013, freq=21, mottle=5, edge=.8)
    m.mat('root', 0x5c4632, 0x20160d, rough=.82, detail=3, amp=.007, freq=36, mottle=7, edge=.8)
    m.mat('cap', 0x866c44, 0x35281a, rough=.86, detail=3, amp=.004, freq=60, mottle=8, edge=.9)
    m.mat('moss', 0x5f7a24, 0x26350f, rough=.95, detail=1, amp=.011, freq=62, mottle=14, edge=.3)
    m.mat('leaf', 0x6d8a2c, 0x33480f, rough=.5, detail=4, amp=.002, freq=60, mottle=9, edge=.4)
    m.mat('spark', 0x4df08e, 0x0f9a4e, rough=.5, glow=1, edge=0, mottle=11); m.mat('maw', 0x36c873, 0x083a1d, rough=.6, glow=.55, detail=1, amp=.01, freq=30, edge=0, mottle=9); m.mat('eye', 0x57f59a, 0x18b562, rough=.2, glow=.62, edge=0, mottle=14)
    m.mat('dark', 0x1a120c, 0x0c0805, rough=.9, detail=1, amp=.004, freq=60)
    B('root', (0, 0, 0)); B('torso', (0, .95, 0), 'root'); B('crown', (0, 1.55, .05), 'torso'); B('leaf', (.16, 2.32, .03), 'crown')
    up = rot(-math.pi / 2)  # Lays the grain of the shell upright.
    # The shell, with a face broken into it.
    m.group(.012); m.ell((0, 1.1, 0), (.64, .62, .8), 'nut', 'torso', R=up); m.cone((0, .5, 0), (0, .3, 0), .3, .05, 'nut', 'torso', k=.12)
    for s in (1, -1):
        m.ell((s * .215, 1.33, -.6), (.15, .1, .17), 'dark', 'torso', op=1, k=.03, R=rot(0, 0, s * .32))
        m.chain([((s * .3, 1.18, -.6), .016), ((s * .4, .98, -.56), .013), ((s * .37, .78, -.52), .01), ((s * .46, .6, -.4), .005)], 'spark', 'torso', op=1, k=.012, detail=0)
        m.chain([((s * .4, .98, -.56), .011), ((s * .52, .9, -.42), .004)], 'spark', 'torso', op=1, k=.01, detail=0)
    zig = [(-.33, 1.09), (-.24, 1.0), (-.15, 1.05), (-.07, .96), (.02, 1.03), (.1, .95), (.19, 1.04), (.26, .99), (.34, 1.1)]
    for (x0, y0), (x1, y1) in zip(zig, zig[1:]): z = lambda x, y: -.64 * math.sqrt(max(.05, 1 - (x / .64) ** 2 - ((y - 1.1) / .8) ** 2)) + .005; m.cone((x0, y0, z(x0, y0)), (x1, y1, z(x1, y1)), .036, .036, 'maw', 'torso', op=1, k=.012, detail=0)
    for x, y, l in ((-.2, 1.085, .1), (-.02, 1.08, .12), (.14, 1.08, .1), (-.11, .92, -.09), (.06, .91, -.1), (.24, .945, -.08)): m.group(.004); m.cone((x, y, -.665), (x + .01, y - l, -.655), .026, .006, 'root', 'torso', k=.01)
    for s in (1, -1):
        m.group(.001); m.ell((s * .212, 1.325, -.515), (.082, .05, .05), 'eye', 'torso', R=rot(0, 0, s * .32), detail=0); m.group(.0005); m.ell((s * .205, 1.328, -.552), (.02, .03, .016), 'dark', 'torso', detail=0)
        m.group(.02); m.chain([((s * .06, 1.4, -.67), .05), ((s * .22, 1.455, -.66), .058), ((s * .4, 1.53, -.52), .04)], 'bark', 'torso', k=.02, flat=(1, 1.15))
    m.group(.02); m.chain([((0, 1.4, -.64), .04), ((0, 1.27, -.69), .046), ((0, 1.215, -.68), .02)], 'bark', 'torso', k=.03)
    # Bark grown over the back and sides like shingles.
    for row, (y, n, h) in enumerate(((.72, 7, .3), (1.05, 8, .33), (1.36, 7, .28))):
        for i in range(n):
            a = .92 + (i + .5 * (row % 2)) / n * 4.45; c, sn = math.sin(a), -math.cos(a); r = .64 * math.sqrt(max(.1, 1 - ((y - 1.1) / .84) ** 2)); j = rng.uniform(-.03, .03)
            m.group(.006); m.ell((c * (r + .02), y + j, sn * (r + .02)), (.17 + rng.uniform(0, .04), h + j, .055), 'bark', 'torso', R=rot(0, math.atan2(c, sn), 0) @ rot(-.12 + (y - 1.1) * .9, 0, rng.uniform(-.15, .15)))
            if rng.random() < .3: [m.ell((c * (r + .052) + rng.uniform(-.07, .07), y + .1 + rng.uniform(-.12, .12), sn * (r + .052) + rng.uniform(-.07, .07)), (rng.uniform(.04, .08), rng.uniform(.05, .1), .03), 'moss', 'torso', R=rot(0, math.atan2(c, sn), 0), k=.05) for _ in range(4)]
    # The cup: a thick rim and rows of scales.
    m.group(.01); m.torus((0, 1.56, 0), .635, .085, 'cap', 'crown', k=.05, axis=(0, 1, 0)); m.ell((0, 1.6, 0), (.67, .36, .65), 'cap', 'crown', k=.06); m.ell((0, 1.3, 0), (.62, .26, .6), 'cap', 'crown', op=1, k=.02)
    for row in range(8):
        t = row / 8; el = t * 1.32; y, r, n = 1.575 + .345 * math.sin(el), .69 * math.cos(el * .97) + .02, 25 - row * 2; lean = el * .8 - .3
        for i in range(n):
            a = (i + .5 * (row % 2)) / n * 6.283; c, sn = math.cos(a), math.sin(a); w = 6.283 * r / n; m.group(.004)
            m.ell((c * r, y + rng.uniform(-.006, .006), sn * r), (w * .56, .078, .026), 'cap', 'crown', R=rot(0, math.atan2(c, sn), 0) @ rot(-lean + rng.uniform(-.08, .08), 0, rng.uniform(-.12, .12))); m.ell((c * (r + .012), y - .012, sn * (r + .012)), (w * .2, .06, .022), 'cap', 'crown', k=.02, R=rot(0, math.atan2(c, sn), 0) @ rot(-lean))
    m.group(.03); m.chain([((0, 1.93, 0), .085), ((.05, 2.14, .02), .055), ((.16, 2.32, .03), .062)], 'root', 'crown', k=.03)
    for n in range(34):  # Moss creeping out from the stalk in tongues.
        a = rng.choice((2.5, 2.9, .5, .9, 4.6, 5.6)) + rng.uniform(-.28, .28); d = rng.uniform(.06, .52); el = math.acos(min(1, d / .69)); m.ell((math.cos(a) * d, 1.575 + .352 * math.sin(el), math.sin(a) * d), (rng.uniform(.04, .1), .03, rng.uniform(.04, .1)), 'moss', 'crown', R=rot(0, math.atan2(math.cos(a), math.sin(a)), 0) @ rot(d * 1.2, 0, 0), k=.05)
    def oakleaf(at, d, size, bone, tilt=0):
        """A lobed leaf from `at` along `d`."""
        d = V(*d); d /= np.linalg.norm(d); at = V(*at); R, _ = frame(V(0, 0, 0), d); R = R @ rot(0, 0, tilt); p = lambda x, y, z: at + R @ V(x, y, z) * size; m.group(.003)
        m.cone(at, p(0, .03, .3), .014 * size + .004, .01 * size + .003, 'leaf', bone, k=.01); m.ell(p(0, .06, .62), (.1 * size, .014, .42 * size), 'leaf', bone, R=R, k=.03)
        for i, (z, w) in enumerate(((.36, .15), (.58, .21), (.8, .17))):
            for s in (1, -1): m.ell(p(s * w * .62, .075, z + .03), (w * .62 * size, .011, .085 * size), 'leaf', bone, R=R @ rot(0, s * -.5, s * .15), k=.03)
    oakleaf((.17, 2.31, .03), (1, .12, -.12), .62, 'leaf', .3); oakleaf((.15, 2.33, .04), (-.5, .5, .7), .42, 'leaf', -.4)
    # Bracket fungus on the back.
    for x, y, z, r in ((-.3, 1.12, .66, .13), (-.18, .97, .7, .1), (-.42, .95, .58, .09)): m.group(.006); m.ell((x, y, z), (r, .028, r * .8), 'cap', 'torso', R=rot(.25)); m.ell((x, y - .025, z), (r * .85, .02, r * .7), 'nut', 'torso', R=rot(.25), k=.01)
    if elder:  # Quercor carries a young crown of branches.
        for i in range(7):
            a = i / 7 * 6.283 + .3; c, sn = math.cos(a), math.sin(a); p = [V(c * .32, 1.82, sn * .32), V(c * .6, 2.16, sn * .6), V(c * .68, 2.52, sn * .64), V(c * .8, 2.8, sn * .78)]
            m.group(.02); m.chain([(q, r) for q, r in zip(p, (.075, .055, .036, .016))], 'root', 'crown', k=.03); tips = [p[2], p[3]]
            for t, b in ((1, .9), (2, -.8), (2, .5)): e = p[t] + V(math.cos(a + b), .55, math.sin(a + b)) * .3; m.chain([(p[t], .032), (e, .012)], 'root', 'crown', k=.02); tips.append(e)
            for q in tips:
                for _ in range(3): oakleaf(q, (rng.uniform(-1, 1) + c * .5, rng.uniform(-.3, .8), rng.uniform(-1, 1) + sn * .5), rng.uniform(.24, .36), 'crown', rng.uniform(-1, 1))
        for s in (1, -1): m.group(.02); m.chain([((s * .68, 1.34, 0), .11), ((s * .86, 1.6, .06), .06), ((s * .84, 1.86, .12), .012)], 'root', 'torso', k=.03)
    # Arms of twisted root, fists of burl.
    for side, s in (('L', 1), ('R', -1)):
        S, E, W, F = V(s * .66, 1.27, -.02), V(s * 1.05, 1.12, .05), V(s * 1.16, .79, -.14), V(s * 1.17, .57, -.22)
        a = B(f'arm{side}a', S, 'torso'); b = B(f'arm{side}b', E, a); c = B(f'arm{side}c', W, b)
        m.group(.02); m.ell(S + V(s * .02, .02, 0), (.19, .18, .19), 'bark', a, k=.05); m.chain([(S, .13), (E, .105)], 'root', a, k=.03); m.ell(E, (.12, .12, .12), 'bark', b, k=.03); m.chain([(E, .1), ((E + W) / 2 + V(s * .02, 0, 0), .135), (W, .12)], 'root', b, k=.03)
        for j in range(4):  # Cords winding down the forearm.
            pts = []
            for i in range(9): t = i / 8; q = E + (W - E) * t; an = j * 1.571 + t * 3.4; ax = (W - E) / np.linalg.norm(W - E); u = np.cross(ax, V(0, 0, 1)); u /= np.linalg.norm(u); v = np.cross(ax, u); pts.append((q + (u * math.cos(an) + v * math.sin(an)) * (.1 + .045 * math.sin(t * 3.14)), .036 - .006 * t))
            m.chain(pts, 'root', b, k=.014)
        m.chain([(E + V(0, .02, -.13), .012), ((E + W) / 2 + V(s * .05, 0, -.135), .014), (W + V(0, .04, -.125), .01)], 'spark', b, op=1, k=.01, detail=0)
        m.group(.02); m.ell(F, (.235, .21, .24), 'bark', c, k=.05); m.ell(F + V(s * .06, -.05, .03), (.2, .17, .2), 'root', c, k=.05)
        for i in range(4):  # Fingers folded into the fist.
            x = s * (1.17 + (i - 1.5) * .115); m.group(.012); m.chain([((x, .67, -.37), .058), ((x, .57, -.48), .066), ((x, .43, -.45), .058), ((x, .38, -.33), .045)], 'root', c, k=.02); m.ell((x, .61, -.46), (.055, .05, .05), 'bark', c, k=.02)
        m.group(.012); m.chain([((s * .96, .65, -.26), .058), ((s * .95, .54, -.4), .052), ((s * 1.03, .47, -.51), .04)], 'root', c, k=.02)
        for q, d, l in ((S + V(s * .06, .15, .02), (s * .3, 1, .25), .2), (S + V(s * .16, .08, .06), (s * 1, .7, .3), .17), (F + V(s * .2, .06, .05), (s * 1, .4, .4), .13)): d = V(*d) / np.linalg.norm(d); m.group(.02); m.cone(q, q + d * l, .05, .006, 'root', a if q[1] > 1 else c, k=.03)
        m.group(.02); m.ell(S + V(s * .05, .17, .05), (.14, .045, .13), 'moss', a, k=.05)
    # Four legs, each ending in a spread of roots.
    for side, s in (('L', 1), ('R', -1)):
        for i, dz in ((0, -1), (1, 1)):
            H, K, A = V(s * .33, .62, dz * .22), V(s * .57, .6, dz * .37), V(s * .63, .19, dz * .44); a = B(f'leg{side}{i}a', H, 'torso'); b = B(f'leg{side}{i}b', K, a); c = B(f'leg{side}{i}c', A, b)
            m.group(.02); m.chain([(H, .17), (K, .135)], 'bark', a, k=.04); m.ell(K, (.14, .13, .14), 'bark', b, k=.04); m.chain([(K, .125), ((K + A) / 2, .12), (A, .13)], 'root', b, k=.03); m.group(.02); m.ell(A + V(0, -.05, 0), (.14, .11, .14), 'bark', c, k=.03)
            for j in range(5): an = math.atan2(A[0], -A[2]) + (j - 2) * .62; d = V(math.sin(an), 0, -math.cos(an)); m.chain([(A + V(0, -.05, 0), .075), (A + d * .16 + V(0, -.13, 0), .058), (A + d * .3 + V(0, -.165, 0), .036), (A + d * .4 + V(0, -.18, 0), .012)], 'root', c, k=.02)
    m.build('quercor' if elder else 'acornet', (-1.62, -.06, -1.05), (1.62, 3.25 if elder else 2.62, 1.05), .0088, 52000 if elder else 40000, 2048, sigma=.03, eps=.001, quality=(82, 80, 80))
if __name__ == '__main__':
    make()
    if 'all' in sys.argv: make(True)
