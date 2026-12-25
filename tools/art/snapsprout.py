"""Snapsprout: a flytrap grown to the height of a person, with a storm held behind its teeth."""
from sculpt import *
import random
def make():
    m = Model(); rng = random.Random(23); B = m.bone
    m.mat('stem', 0x5c7a34, 0x2f3d1c, rough=.6, detail=4, amp=.0035, freq=24, mottle=5, edge=.4)
    m.mat('leaf', 0x5f8a34, 0x33501f, rough=.5, detail=4, amp=.0028, freq=22, mottle=4, edge=.5)
    m.mat('jaw', 0x6d8f38, 0x7a3a34, rough=.46, detail=4, amp=.0032, freq=19, mottle=3.5, edge=.5)
    m.mat('flesh', 0xb02a3c, 0x5c0d1f, rough=.24, detail=4, amp=.0045, freq=24, mottle=7, edge=.3)
    m.mat('tooth', 0xe6dcb0, 0x9a8a52, rough=.34, detail=3, amp=.0012, freq=60, mottle=8, edge=.4)
    m.mat('spark', 0xfff06a, 0xffc21e, rough=.3, glow=1, edge=0)
    m.mat('eye', 0xe8a818, 0x2a1602, rough=.06, glow=.12, detail=2, amp=.002, freq=90, mottle=9, edge=.2)
    m.mat('root', 0x5b4630, 0x2a2018, rough=.9, detail=3, amp=.007, freq=26, mottle=5)
    B('root', (0, 0, 0)); B('stem1', (0, .12, 0), 'root'); B('stem2', (0, .5, .15), 'stem1'); B('stem3', (0, .92, .13), 'stem2'); B('head', (0, 1.25, -.08), 'stem3'); B('jawU', (0, 1.31, -.1), 'head'); B('jawD', (0, 1.31, -.1), 'head')
    # Roots grip the ground.
    m.group(.03); m.ell((0, .1, 0), (.24, .17, .24), 'stem', 'root', k=.05)
    for i in range(8):
        a = i * .785 + rng.uniform(-.2, .2); c, s = math.cos(a), math.sin(a); L = rng.uniform(.42, .62); m.chain([((c * .1, .14, s * .1), .075), ((c * .27, .07, s * .27), .052), ((c * L, -.02, s * L), .03), ((c * L * 1.3, -.07, s * L * 1.3), .012)], 'root', 'root', k=.04)
    # Rosette.
    for i in range(7):
        a = i * .898 + .3; c, s = math.cos(a), math.sin(a); L = .82 + (i % 3) * .13; b = B(f'leaf{i}', (c * .12, .16, s * .12), 'root'); up = (0, 1, 0)
        p = [V(c * .1, .14, s * .1), V(c * L * .35, .36, s * L * .35), V(c * L * .7, .33, s * L * .7), V(c * L, .13, s * L)]
        m.group(.02); m.cone(p[0], p[1], .05, .125, 'leaf', b, k=.05, flat=(1, .17)); m.cone(p[1], p[2], .13, .13, 'leaf', b, k=.05, flat=(1, .15)); m.cone(p[2], p[3], .13, .02, 'leaf', b, k=.05, flat=(1, .15))
        m.chain([(p[0], .036), (p[1] - V(0, .012, 0), .024), (p[2] - V(0, .012, 0), .016), (p[3], .006)], 'stem', b, k=.02)
        m.chain([(p[1] + V(0, .024, 0), .0045), (p[2] + V(0, .024, 0), .004), (p[3] + V(0, .01, 0), .002)], 'spark', b, k=.004, op=1, detail=0)
        for h in range(6):
            t = .3 + h * .13; q = p[1] * max(0, 1 - t * 1.4) + p[2] * min(1, t * 1.4) if t < .7 else p[2] * (1 - (t - .7) / .3) + p[3] * (t - .7) / .3
            for sg in (1, -1): side = V(-s, 0, c) * sg; w = .13 * (1 if t < .7 else 1 - (t - .7) / .32); m.cone(q + side * w * .75, q + side * (w + .05) + V(c * .05, .02, s * .05), .012, .002, 'leaf', b, k=.014)
    # Stem.
    st = [((0, .12, 0), .15), ((0, .34, .12), .11), ((0, .62, .17), .095), ((0, .92, .13), .1), ((0, 1.14, .02), .125), ((0, 1.27, -.1), .16)]
    m.group(.03)
    for i, ((a, ra), (b, rb)) in enumerate(zip(st, st[1:])): m.cone(a, b, ra, rb, 'stem', ['stem1', 'stem1', 'stem2', 'stem3', 'head'][i], k=.05, ring=(2, .012))
    for i in range(16):
        t = .3 + i * .27; j = min(4, int(t)); f = t - j; a, b = V(*st[j][0]), V(*st[j + 1][0]); p = a + (b - a) * f; r = st[j][1] * (1 - f) + st[j + 1][1] * f; an = i * 2.4; n = V(math.cos(an), .25, math.sin(an)); m.cone(p + n * r * .8, p + n * (r + .1), .026, .003, 'tooth', ['stem1', 'stem1', 'stem2', 'stem3', 'head'][j], k=.02)
    for s in (1, -1): m.chain([((s * .085, .3, .02), .008), ((s * .075, .62, .1), .01), ((s * .08, .95, .06), .01), ((s * .1, 1.15, -.06), .007)], 'spark', 'stem2', k=.008, op=2, detail=0)
    # Two young traps on side shoots.
    for n, (s, y, z) in enumerate(((1, .5, .1), (-1, .7, .16))):
        b = B(f'bud{n}', (s * .08, y, z), 'stem2'); e = V(s * .36, y + .2, z - .12)
        m.group(.02); m.chain([((s * .06, y, z), .04), ((s * .24, y + .06, z - .02), .026), (tuple(e), .034)], 'stem', b, k=.02); R = rot(-.5, -s * .5, 0)
        for flip in (0, 1):
            Q = R @ rot(.3 if not flip else -.3) @ rot(0, 0, math.pi if flip else 0); c = e + R @ V(0, 0, -.12); m.group(.006); m.dome(tuple(c), (.12, .085, .15), .013, .0, 'jaw', b, R=Q, round=.012); m.group(.003); m.dome(tuple(c), (.106, .071, .136), .006, .004, 'flesh', b, R=Q, round=.006)
            for k in range(9): an = math.pi * (.06 + k * .11); q = c + Q @ V(math.cos(an) * .117, 0, -math.sin(an) * .147); m.group(.004); m.cone(q, q + Q @ V(math.cos(an) * .02, -.07, -math.sin(an) * .03), .009, .002, 'tooth', b, k=.006)
    # The jaws: two thick lobes that hinge at the back.
    for b, flip in (('jawU', False), ('jawD', True)):
        # Sculpted wide open, so the teeth never fuse with the other jaw. The game closes it.
        m.pose = (rot(-.32 if flip else .36), V(0, 1.31, -.1))
        Q = rot(0, 0, math.pi) if flip else np.eye(3); sg = -1 if flip else 1; c = V(0, 1.31, -.52); H = .33 if not flip else .27
        m.group(.012); m.dome(tuple(c), (.47, H, .55), .042, .012, 'jaw', b, R=Q, round=.05)
        for k in range(-3, 4): an = k * .36; m.chain([(c + Q @ V(math.sin(an) * .2, H * .97, .32), .02), (c + Q @ V(math.sin(an) * .34, H * 1.03 * math.cos(an * .5), 0), .027), (c + Q @ V(math.sin(an) * .4, H * .72, -.36), .014)], 'jaw', b, k=.05)
        m.torus(tuple(c + V(0, sg * .02, 0)), .001, .001, 'jaw', b)
        m.group(.004); m.dome(tuple(c), (.42, H - .055, .5), .02, .014, 'flesh', b, R=Q, round=.02); m.ell(tuple(c + V(0, sg * .1, .1)), (.2, .07, .26), 'flesh', b, k=.06)
        for k in range(26): u, w = rng.uniform(-.8, .8), rng.uniform(-.8, .7); 
        for k in range(15):
            an = math.pi * (.03 + k * .0672); x, z = math.cos(an) * .47, -math.sin(an) * .55; L = .2 + .07 * math.sin(an) + (.03 if k % 2 else 0); a0 = c + Q @ V(x * .97, .03, z * .97); m.group(.006); m.chain([(a0, .03), (a0 + Q @ V(x * .16, -.09, z * .12), .0165), (a0 + Q @ V(x * .1, -L, z * .06), .003)], 'tooth', b, k=.012)
        for k in range(7): u, w = rng.uniform(-.26, .26), rng.uniform(-.3, .2); y = .1 * sg; m.group(.004); m.chain([(c + V(u, sg * (H - .1), w), .011), (c + V(u * .9, sg * (H - .2), w), .007)], 'flesh', b, k=.006); m.ell(tuple(c + V(u * .9, sg * (H - .205), w)), (.017, .017, .017), 'spark', b, k=.002)
    m.pose = None
    m.group(.02); m.cone((-.2, 1.3, -.08), (.2, 1.3, -.08), .095, .095, 'stem', 'head', k=.05)
    m.pose = (rot(.36), V(0, 1.31, -.1))
    for s in (1, -1):
        m.group(.02); m.ell((s * .27, 1.6, -.68), (.085, .06, .1), 'jaw', 'jawU', k=.05); m.group(.002); m.ell((s * .295, 1.605, -.725), (.045, .04, .055), 'eye', 'jawU')
        m.group(.01); m.cone((s * .2, 1.66, -.72), (s * .37, 1.645, -.62), .022, .012, 'tooth', 'jawU', k=.02)
    m.pose = None
    m.group(.004); m.ell((0, 1.31, -.4), (.095, .085, .11), 'spark', 'head', k=.03)
    m.build('snapsprout', (-1.35, -.12, -1.35), (1.35, 2.2, 1.35), .0085, 40000, 2048, sigma=.03, eps=.001)
if __name__ == '__main__': make()
