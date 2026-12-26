"""Komodrake: a monitor lizard the size of a truck. Cooling lava stands along its spine, and a furnace shows through its chest."""
from sculpt import *
import random
def make():
    m = Model(); rng = random.Random(9); B = m.bone
    m.mat('hide', 0x594a3e, 0x1c1614, rough=.6, detail=8, amp=.014, freq=14, mottle=1.5, edge=.7)
    m.mat('fine', 0x5e4d3f, 0x221a17, rough=.56, detail=8, amp=.009, freq=20, mottle=2.4, edge=.7)
    m.mat('belly', 0xa98a63, 0x5e452f, rough=.62, detail=8, amp=.01, freq=9, mottle=2, edge=.4)
    m.mat('plate', 0x352e2d, 0x100d0e, rough=.5, detail=1, amp=.024, freq=8, mottle=5, edge=1.0)
    m.mat('hot', 0xff7a20, 0xd82a04, rough=.7, glow=1, detail=4, amp=.012, freq=9, mottle=6, edge=0)
    m.mat('claw', 0x4a3f38, 0x15100e, rough=.28, detail=5, amp=.003, freq=60, mottle=8, edge=.6)
    m.mat('tooth', 0xe0cfa6, 0x8a6c40, rough=.3, detail=5, amp=.0012, freq=80, mottle=9, edge=.4)
    m.mat('gum', 0x8e3a2a, 0x3f100c, rough=.34, detail=4, amp=.006, freq=22, mottle=8, edge=.2)
    m.mat('eye', 0xffa61c, 0x5a1a02, rough=.06, glow=.35, edge=0); m.mat('slit', 0x080404, rough=.1)
    B('root', (0, 0, 0)); B('body', (0, 1.72, .55), 'root'); B('chest', (0, 1.8, -.45), 'body'); B('heart', (0, 1.36, -1.5), 'chest')
    B('neck1', (0, 2.05, -1.25), 'chest'); B('neck2', (0, 2.28, -1.95), 'neck1'); B('head', (0, 2.42, -2.5), 'neck2'); B('jaw', (0, 2.26, -2.72), 'head')
    spine = [(1.72, 1.85, .5), (1.56, 2.6, .425), (1.31, 3.4, .345), (1.04, 4.2, .262), (.8, 5.0, .18), (.63, 5.8, .11), (.56, 6.55, .03)]
    for i, (y, z, r) in enumerate(spine[:6]): B(f'tail{i}', (0, y, z), 'body' if i == 0 else f'tail{i - 1}')
    # Under the hide, fire.
    m.group(.05); m.ell((0, 1.66, .4), (.86, .74, 1.08), 'hot', 'body', k=.2); m.ell((0, 1.78, -.62), (.84, .78, .9), 'hot', 'chest', k=.2)
    # Trunk: pelvis, a heavy belly, ribs, shoulders; split along the ribs.
    m.group(.05); m.ell((0, 1.7, 1.4), (.72, .66, .8), 'hide', 'body', k=.25); m.ell((0, 1.66, .4), (.95, .83, 1.18), 'hide', 'body', k=.25); m.ell((0, 1.78, -.62), (.92, .87, .98), 'hide', 'chest', k=.25)
    for s in (1, -1): m.ell((s * .56, 1.86, -1.0), (.4, .5, .5), 'hide', 'chest', k=.2); m.ell((s * .5, 1.72, 1.35), (.36, .46, .52), 'hide', 'body', k=.2)
    m.ell((0, 1.14, .3), (.62, .38, 1.25), 'belly', 'body', k=.12); m.ell((0, 1.2, -.75), (.55, .4, .6), 'belly', 'chest', k=.12)
    for s in (1, -1):  # Cracks down the flanks, branching like cooling rock.
        for z, y0, y1 in ((-.5, 2.32, 1.5), (-.12, 2.42, 1.35), (.3, 2.4, 1.3), (.72, 2.36, 1.42), (1.08, 2.2, 1.6)):
            b = 'chest' if z < 0 else 'body'; at = lambda y, z: V(s * (.935 if z > -.3 else .92) * math.sqrt(max(.04, 1 - ((y - 1.7) / .87) ** 2)) * math.sqrt(max(.1, 1 - ((z - .1) / 1.75) ** 2)) + s * .012, y, z)
            pts = []; zz = z
            for n in range(8): t = n / 7; zz += rng.uniform(-.075, .075); pts.append((at(y0 + (y1 - y0) * t, zz), .012 + .024 * math.sin(3.0 * t + .15)))
            m.chain(pts, 'hot', b, op=1, k=.016, detail=0, flat=(1, 2.2), up=(s, 0, 0))
            for n in (2, 4, 5): p = pts[n][0]; e = at(p[1] - rng.uniform(.02, .16), p[2] + rng.choice((-1, 1)) * rng.uniform(.1, .17)); m.chain([(p, .016), (e, .005)], 'hot', b, op=1, k=.014, detail=0, flat=(1, 2.2), up=(s, 0, 0))
    # The furnace, ringed with slag.
    m.ell((0, 1.36, -1.6), (.42, .36, .34), 'plate', 'chest', op=1, k=.06)
    m.group(.004); m.ell((0, 1.36, -1.4), (.36, .31, .2), 'hot', 'heart', k=.02)
    for i in range(12):  # Crust drifting on the melt, close enough to leave only cracks between.
        a, d = i * 2.4 + .3, .31 * math.sqrt((i + .3) / 12); x, y = math.cos(a) * d, math.sin(a) * d * .86; z = -1.4 - .2 * math.sqrt(max(.05, 1 - (x / .36) ** 2 - (y / .31) ** 2)); R = rot(-y * 1.9, x * 1.9, rng.uniform(-1, 1)); m.group(.004)
        for n in range(3): o = R @ V(rng.uniform(-.03, .03), rng.uniform(-.026, .026), 0); m.ell((x + o[0], 1.36 + y + o[1], z + o[2] - .006), (rng.uniform(.05, .072), rng.uniform(.036, .052), .024), 'plate', 'heart', R=R @ rot(0, 0, rng.uniform(-1, 1)), k=.012)
    for i in range(11): a = i / 11 * 6.283 + .2; c, sn = math.cos(a), math.sin(a); l = .16 + rng.uniform(0, .12); p = V(c * .43, 1.36 + sn * .37, -1.5); m.group(.015); m.cone(p, p + V(c * l * .7, sn * l * .7, -l * .75), .085, .012, 'plate', 'chest', k=.03, flat=(1, .62), up=(c, sn, 0))
    # Neck, with folds of loose skin and a pale throat.
    m.group(.05); m.chain([((0, 1.98, -1.0), .66), ((0, 2.1, -1.4), .53), ((0, 2.28, -1.95), .43)], 'hide', 'neck1', k=.12, ring=(4, .035)); m.chain([((0, 2.28, -1.95), .43), ((0, 2.43, -2.55), .38)], 'fine', 'neck2', k=.1, ring=(4, .03))
    m.chain([((0, 1.82, -1.45), .33), ((0, 2.03, -2.0), .3), ((0, 2.2, -2.6), .26)], 'belly', 'neck2', k=.12, ring=(7, .022))
    # Tail.
    for i, ((y0, z0, r0), (y1, z1, r1)) in enumerate(zip(spine, spine[1:])): m.group(.04) if i == 0 else None; m.cone((0, y0, z0), (0, y1, z1), r0, r1, 'hide' if i < 3 else 'fine', f'tail{i}', k=.08, flat=(.86, 1.08)); m.cone((0, y0 - r0 * .55, z0), (0, y1 - r1 * .55, z1), r0 * .62, r1 * .62, 'belly', f'tail{i}', k=.06) if i < 5 else None
    # Lava along the spine: a glowing seam, and jagged slabs standing out of it.
    ridge = [(2.68, -2.35, 'neck2', .34), (2.66, -1.95, 'neck2', .5), (2.62, -1.5, 'neck1', .62), (2.62, -1.02, 'chest', .82), (2.62, -.48, 'chest', .98), (2.58, .08, 'body', 1.02), (2.5, .64, 'body', .95), (2.4, 1.16, 'body', .84), (2.28, 1.66, 'body', .72)]
    for i in range(1, 12): t = i * .5; j = min(5, int(t)); y0, z0, r0 = spine[j]; y1, z1, r1 = spine[j + 1]; f = t - j; ridge.append((y0 + (y1 - y0) * f + (r0 + (r1 - r0) * f) * 1.02, z0 + (z1 - z0) * f + .08, f'tail{j}', .64 - i * .046))
    m.group(.012)
    for (y0, z0, b0, h0), (y1, z1, b1, h1) in zip(ridge, ridge[1:]): m.cone((0, y0 - .04, z0), (0, y1 - .04, z1), .1 * h0 + .03, .1 * h1 + .03, 'hot', b0, k=.03)
    for i, (y, z, b, h) in enumerate(ridge):
        j = lambda v: v * rng.uniform(.85, 1.15); w = .3 * h
        pts = [(-z + j(w), y - .13), (-z + j(w * .62), y + j(.3) * h), (-z + j(w * .2), y + j(.24) * h), (-z - j(w * .3), y + j(.68) * h), (-z - j(w * .62), y + j(.42) * h), (-z - j(w * 1.25), y + j(.34) * h), (-z - j(w * 1.0), y - .13)]
        m.group(.01); m.prof(pts, .055 * h + .015, 'plate', b, r=.02, k=.02)
        m.prof([(p[0] * .99 - .008 * z, p[1] - .02) for p in ()] or [(-z + w * .5, y - .1), (-z - w * .1, y + .3 * h), (-z - w * .8, y - .1)], .1 * h + .02, 'plate', b, r=.03, k=.03)
        m.chain([((.0, y + .02, z - w * .45), .012), ((0, y + .26 * h, z + w * .12), .009)], 'hot', b, op=1, k=.01, detail=0, flat=(9, 1), up=(1, 0, 0))
        for s in (1, -1):  # Smaller shards either side.
            if h < .3: continue
            for row, (dx, dy, l) in enumerate(((.24, -.07, .3), (.48, -.25, .22))):
                p = V(s * dx * (.55 + h * .55), y + dy * (.6 + h * .5), z + rng.uniform(-.06, .2)); d = V(s * (.35 + row * .5), .85, .75); d /= np.linalg.norm(d); m.group(.02); m.cone(p - d * .06, p + d * l * h * rng.uniform(.8, 1.2), .1 * h, .012, 'plate', b, k=.04, flat=(1, .6))
    # Skull.
    H = 'head'; m.group(.03); m.ell((0, 2.52, -2.78), (.4, .29, .42), 'fine', H, k=.1); m.chain([((0, 2.5, -2.9), .33), ((0, 2.45, -3.4), .26), ((0, 2.4, -3.82), .205)], 'fine', H, k=.08, flat=(1.02, .74)); m.ell((0, 2.4, -3.86), (.2, .135, .16), 'fine', H, k=.06)
    for s in (1, -1):
        m.ell((s * .3, 2.4, -2.72), (.17, .2, .3), 'fine', H, k=.08)  # jaw muscle
        m.chain([((s * .2, 2.66, -2.75), .07), ((s * .21, 2.62, -3.2), .05), ((s * .12, 2.53, -3.75), .035)], 'fine', H, k=.05); m.ell((s * .325, 2.565, -3.0), (.1, .095, .14), 'plate', H, op=1, k=.03)
        m.ell((s * .1, 2.475, -3.95), (.03, .024, .045), 'gum', H, op=1, k=.02)
        m.chain([((s * .3, 2.33, -2.95), .035), ((s * .245, 2.31, -3.45), .032), ((s * .15, 2.31, -3.85), .03)], 'belly', H, k=.03)
    m.ell((0, 2.235, -3.2), (.235, .13, .72), 'gum', H, op=1, k=.03)
    for s in (1, -1):
        m.group(.001); m.ell((s * .315, 2.565, -2.99), (.07, .078, .092), 'eye', H, detail=0); m.group(.0005); m.ell((s * .315, 2.565, -2.99), (.0805, .066, .011), 'slit', H, detail=0, R=rot(0, s * .42, 0))
        m.group(.015); m.chain([((s * .2, 2.7, -3.28), .05), ((s * .345, 2.69, -3.02), .075), ((s * .4, 2.68, -2.72), .06)], 'plate', H, k=.03, flat=(1, .72)); m.group(.01); m.chain([((s * .33, 2.49, -3.12), .02), ((s * .375, 2.485, -2.98), .024), ((s * .36, 2.5, -2.86), .018)], 'fine', H, k=.02)
        m.group(.02); m.chain([((s * .28, 2.7, -2.6), .125), ((s * .43, 2.86, -2.28), .1), ((s * .56, 2.94, -1.92), .062), ((s * .6, 3.06, -1.6), .01)], 'plate', H, k=.04, ring=(5, .012))
        m.chain([((s * .3, 2.72, -2.5), .014), ((s * .47, 2.95, -2.2), .008)], 'hot', H, op=1, k=.01, detail=0)
        for (y, z, l) in ((2.5, -2.5, .34), (2.36, -2.52, .3), (2.24, -2.56, .22)): m.group(.02); m.chain([((s * .38, y, z), .065), ((s * (.38 + l * .55), y + .02, z + l * .6), .04), ((s * (.38 + l * .75), y + .06, z + l * 1.1), .006)], 'plate', H, k=.03)
        for i in range(10):
            t = i / 9; x, y, z = .285 - .145 * t ** 1.5, 2.3 + .01 * t, -2.98 - .95 * t; l = (.12 if i % 3 else .165) * (1 - .15 * t); m.group(.003); m.chain([((s * x, y + .03, z), .03), ((s * x * 1.02, y - l * .55, z - .012), .021), ((s * x * .98, y - l, z + .025), .003)], 'tooth', H, k=.008)
    for i, (y, z, w) in enumerate(((2.79, -2.78, .15), (2.73, -3.08, .125), (2.65, -3.38, .1), (2.57, -3.64, .08))): m.group(.015); m.ell((0, y, z), (w, .06, .16), 'plate', H, R=rot(-.24), k=.03); m.cone((0, y, z + .02), (0, y + .14 - i * .025, z + .16), .05, .006, 'plate', H, k=.03)
    m.group(.01); m.ell((0, 2.3, -2.66), (.2, .1, .16), 'hot', H, k=.02)
    # The lower jaw is sculpted hanging open, so its teeth never fuse with the upper ones. The game closes it.
    J = 'jaw'; m.pose = (rot(-.5), V(0, 2.26, -2.72)); m.group(.02); m.chain([((0, 2.2, -2.72), .27), ((0, 2.17, -3.3), .215), ((0, 2.19, -3.78), .155)], 'fine', J, k=.06, flat=(1.12, .5)); m.ell((0, 2.2, -3.8), (.155, .085, .13), 'fine', J, k=.05); m.chain([((0, 2.1, -2.72), .2), ((0, 2.1, -3.6), .13)], 'belly', J, k=.06, flat=(1.1, .5))
    m.ell((0, 2.3, -3.2), (.2, .1, .68), 'gum', J, op=1, k=.03); m.group(.012); m.chain([((0, 2.235, -2.8), .1), ((0, 2.24, -3.2), .085), ((0, 2.27, -3.5), .06)], 'gum', J, k=.03, flat=(1, .45))
    for s in (1, -1): m.chain([((0, 2.27, -3.5), .045), ((s * .04, 2.31, -3.72), .026), ((s * .09, 2.35, -3.95), .006)], 'gum', J, k=.02)
    for s in (1, -1):
        for i in range(9): t = i / 8; x, y, z = .255 - .125 * t ** 1.4, 2.27, -2.98 - .86 * t; l = (.1 if i % 3 != 1 else .14) * (1 - .1 * t); m.group(.003); m.chain([((s * x, y - .03, z), .026), ((s * x, y + l * .5, z - .008), .018), ((s * x * .98, y + l, z + .02), .003)], 'tooth', J, k=.008)
        for i in range(3): m.group(.015); z = -2.9 - i * .26; m.cone((s * (.25 - i * .03), 2.12, z), (s * (.33 - i * .03), 2.02, z + .14), .045, .005, 'plate', J, k=.03)
    m.pose = None
    # Limbs: sprawled and heavy, with long claws.
    for side, s in (('L', 1), ('R', -1)):
        for i, (H3, K, A) in enumerate(((V(.66, 1.62, -1.02), V(1.2, 1.42, -.8), V(1.24, .3, -1.1)), (V(.56, 1.52, 1.36), V(1.14, 1.38, 1.02), V(1.2, .3, 1.42)))):
            H3, K, A = (V(s * q[0], q[1], q[2]) for q in (H3, K, A)); a = B(f'leg{side}{i}a', H3, 'chest' if i == 0 else 'body'); b = B(f'leg{side}{i}b', K, a); c = B(f'leg{side}{i}c', A, b); mid = (K + A) / 2
            m.group(.04); m.chain([(H3, .4), ((H3 + K) / 2 + V(0, .03, 0), .36), (K, .24)], 'hide', a, k=.1); m.ell(K + V(0, .02, .03), (.23, .23, .25), 'hide', b, k=.08); m.chain([(K, .225), (mid + V(s * .04, .16, 0), .235), (mid + V(0, -.14, 0), .175), (A, .145)], 'fine', b, k=.07, ring=(2, .012))
            m.group(.02); m.ell(K + V(s * .14, .16, .02), (.15, .19, .2), 'plate', a, k=.05, R=rot(0, 0, s * -.6)); m.cone(K + V(s * .14, .2, .1), K + V(s * .24, .44, .32), .09, .01, 'plate', a, k=.04)
            m.chain([(K + V(s * .2, -.05, -.08), .013), (mid + V(s * .225, .12, -.05), .016), (mid + V(s * .17, -.12, -.06), .008)], 'hot', b, op=1, k=.012, detail=0)
            m.group(.03); m.ell(A + V(0, -.14, -.1), (.22, .13, .29), 'fine', c, k=.08); m.ell(A, (.15, .16, .16), 'fine', c, k=.08)
            for j in range(5):
                an = (j - 2) * .36 + s * .12; d = V(math.sin(an), 0, -math.cos(an)); r = .3 if j in (0, 4) else .36; p0 = A + V(0, -.17, -.12) + d * .16; p1 = p0 + d * r * .6 + V(0, .02, 0); p2 = p0 + d * r + V(0, -.045, 0)
                m.chain([(p0, .085), (p1, .072), (p2, .06)], 'fine', c, k=.03, ring=(2, .008)); m.group(.012); m.chain([(p2 - d * .02 + V(0, .015, 0), .05), (p2 + d * .12 + V(0, .035, 0), .038), (p2 + d * .25 + V(0, -.05, 0), .004)], 'claw', c, k=.02); m.group(.03) if j < 4 else None; m.ell(p0, (.08, .075, .08), 'fine', c, k=.03) if j < 4 else None
    m.build('komodrake', (-2.0, -.08, -4.35), (2.0, 3.75, 6.75), .0205, 70000, 3072, sigma=.09, eps=.0022, quality=(82, 80, 80))
if __name__ == '__main__': make()
