"""Twiglet: a walking thicket. Built from the giant prickly stick insect: curled tail, leaf-edged legs, and a mantis's reach."""
from sculpt import *
import random
def make():
    m = Model(); rng = random.Random(11); B = m.bone
    m.mat('bark', 0x6f6a3c, 0x2f2a18, rough=.82, detail=3, amp=.0075, freq=30, mottle=5, edge=.7)
    m.mat('pale', 0xa79a5e, 0x57502c, rough=.72, detail=3, amp=.005, freq=36, mottle=7, edge=.6)
    m.mat('leaf', 0x7f9440, 0x7a4a22, rough=.62, detail=4, amp=.0022, freq=42, mottle=5, edge=.5)
    m.mat('thorn', 0x5a4326, 0x231a10, rough=.42, detail=3, amp=.0012, freq=70, mottle=9, edge=1)
    m.mat('sap', 0x4dffa0, 0x18c878, rough=.4, glow=1, edge=0)
    m.mat('eye', 0x2fae78, 0x04180f, rough=.06, glow=.12, detail=2, amp=.0024, freq=120, mottle=9, edge=.2)
    B('root', (0, 0, 0)); B('body', (0, .8, .02), 'root'); B('tail1', (0, .76, .3), 'body'); B('tail2', (0, .82, .68), 'tail1'); B('tail3', (0, 1.06, .92), 'tail2')
    B('chest', (0, .88, -.14), 'body'); B('neck', (0, 1.22, -.45), 'chest'); B('head', (0, 1.36, -.55), 'neck')
    # Tail: broad, plated, and curled over the back.
    spine = [((0, .8, .0), .085), ((0, .755, .22), .115), ((0, .75, .48), .15), ((0, .84, .74), .145), ((0, 1.04, .92), .105), ((0, 1.27, .95), .06), ((0, 1.42, .84), .014)]
    who = ['body', 'tail1', 'tail1', 'tail2', 'tail3', 'tail3']
    m.group(.004)
    for i, ((a, ra), (b, rb)) in enumerate(zip(spine, spine[1:])): m.cone(a, b, ra, rb, 'bark', who[i], k=.03, flat=(1.2, .92), ring=(3 if 0 < i < 5 else 2, .024))
    for i in range(11):  # A row of thorns along the back.
        t = .4 + i * .5; j = min(5, int(t)); f = t - j; a, b = V(*spine[j][0]), V(*spine[j + 1][0]); p = a + (b - a) * f; r = spine[j][1] * (1 - f) + spine[j + 1][1] * f; d = (b - a) / np.linalg.norm(b - a); n = np.cross(V(1, 0, 0), d) * -1; n = n if n[1] > 0 or n[2] > .5 else -n
        m.cone(p + n * r * .7, p + n * (r + .1 - abs(i - 5) * .008) + d * .05, .024, .003, 'thorn', who[j], k=.02)
    for s in (1, -1):  # Leaf-like lobes along the sides.
        for i in range(7):
            t = .75 + i * .62; j = min(5, int(t)); f = t - j; a, b = V(*spine[j][0]), V(*spine[j + 1][0]); p = a + (b - a) * f; r = spine[j][1] * (1 - f) + spine[j + 1][1] * f; d = (b - a) / np.linalg.norm(b - a); up = np.cross(d, V(1, 0, 0)); L = .2 - abs(i - 2.5) * .02
            q = p + V(s * r * .8, 0, 0); e = q + V(s * L, .02, 0) + d * L * .55; mid = (q + e) / 2 - d * .02
            m.group(.012); m.cone(q, mid, .045, .062, 'leaf', who[j], k=.02, flat=(1, .15), up=up); m.cone(mid, e, .062, .012, 'leaf', who[j], k=.03, flat=(1, .15), up=up); m.cone(q, e, .012, .004, 'pale', who[j], k=.006)
            for h in (.35, .65, .9): w = q + (e - q) * h; m.cone(w, w + d * .075 * (1.2 - h) + V(s * .03, 0, 0), .013, .003, 'leaf', who[j], k=.012)
    # Chest rises like a mantis's.
    m.group(.02); neck = [((0, .8, .04), .085), ((0, .9, -.16), .105), ((0, 1.08, -.36), .1), ((0, 1.24, -.47), .062), ((0, 1.35, -.53), .045)]
    for i, ((a, ra), (b, rb)) in enumerate(zip(neck, neck[1:])): m.cone(a, b, ra, rb, 'bark', ['body', 'chest', 'chest', 'neck'][i], k=.03, ring=(2, .014))
    for s in (1, -1):
        for y, z, l in ((.93, -.1, .1), (1.03, -.22, .13), (1.14, -.33, .12), (1.24, -.42, .08)): m.cone((s * .06, y, z), (s * (.08 + l * .75), y + l * .7, z + l * .25), .023, .003, 'thorn', 'chest', k=.02)
        m.chain([((s * .074, .78, .4), .007), ((s * .1, .8, .18), .009), ((s * .082, .88, -.05), .01), ((s * .09, 1.0, -.22), .009), ((s * .078, 1.12, -.35), .006)], 'sap', 'chest', k=.006, op=2, detail=0)
        m.chain([((s * .13, .76, .4), .006), ((s * .16, .81, .62), .008), ((s * .13, .93, .8), .006)], 'sap', 'tail2', k=.006, op=2, detail=0)
    # Head: a narrow wedge with a ragged crown.
    m.group(.01); m.ell((0, 1.42, -.6), (.085, .075, .11), 'pale', 'head', k=.03, R=rot(.35)); m.cone((0, 1.41, -.64), (0, 1.3, -.8), .07, .026, 'pale', 'head', k=.03, flat=(1.1, .8)); m.ell((0, 1.47, -.55), (.075, .05, .09), 'bark', 'head', k=.04, R=rot(.5))
    for s in (1, -1):
        m.cone((s * .05, 1.48, -.62), (s * .115, 1.47, -.6), .032, .04, 'pale', 'head', k=.03)
        for x, l in ((.03, .16), (.065, .12), (.09, .075)): m.cone((s * x, 1.5, -.54), (s * (x * 1.6 + .01), 1.5 + l, -.44 + x * .3), .019, .003, 'thorn', 'head', k=.018)
        m.chain([((s * .035, 1.31, -.76), .015), ((s * .05, 1.25, -.82), .011), ((s * .02, 1.21, -.85), .004)], 'thorn', 'head', k=.012)
    for s in (1, -1): m.group(.002); m.ell((s * .112, 1.462, -.615), (.036, .05, .06), 'eye', 'head', R=rot(.4, 0, s * .2))
    for side, s in (('L', 1), ('R', -1)):
        a = B('feeler' + side, (s * .04, 1.49, -.66), 'head'); b = B('feelerTip' + side, (s * .16, 1.74, -.84), a)
        m.group(.006); m.cone((s * .035, 1.46, -.65), (s * .16, 1.74, -.84), .0125, .0095, 'thorn', a, k=.01, ring=(6, .003)); m.cone((s * .16, 1.74, -.84), (s * .28, 1.83, -1.14), .0105, .006, 'pale', b, k=.006, ring=(9, .003))
        for h in (.4, .75): p = V(s * .16, 1.74, -.84) * (1 - h) + V(s * .28, 1.83, -1.14) * h; m.cone(p, p + V(s * .05, .035, -.02), .007, .003, 'leaf', b, k=.008)
        # Scythe arms.
        sh, el, wr, tip = V(s * .1, 1.06, -.32), V(s * .29, 1.2, -.5), V(s * .3, 1.1, -.83), V(s * .1, .74, -.98)
        a = B('arm' + side + 'a', sh, 'chest'); b = B('arm' + side + 'b', el, a); c = B('arm' + side + 'c', wr, b)
        m.group(.02); m.cone(sh, el, .045, .038, 'bark', a, k=.02); m.group(.006); m.chain([(el, .04), ((el + wr) / 2 + V(0, .012, 0), .055), (wr, .032)], 'bark', b, k=.02, flat=(.72, 1.15))
        for i in range(6): p = el + (wr - el) * (.12 + i * .16) - V(0, .035, 0); m.cone(p, p + V(-s * .012, -.07 + abs(i - 2) * .008, -.018), .014, .003, 'thorn', b, k=.012)
        m.group(.005); mid = (wr + tip) / 2 + V(s * .045, .0, -.075); m.chain([(wr, .034), (mid, .046), (tip, .005)], 'pale', c, k=.02, flat=(.3, 1.25), up=(0, .3, -1)); m.chain([(wr + V(0, -.02, -.02), .006), (mid + V(-s * .008, -.004, .02), .007), (tip + V(0, .06, .01), .003)], 'sap', c, k=.004, op=1, detail=0)
        for i in range(5): f = .15 + i * .17; p = wr * (1 - f) ** 2 + mid * 2 * f * (1 - f) + tip * f * f; m.cone(p + V(0, 0, .022), p + V(-s * .006, -.022, .075 - i * .008), .013, .003, 'thorn', c, k=.01)
        # Walking legs, edged with leaf flares.
        for i, (z, ahead, wide) in enumerate(((-.02, -.3, .78), (.14, .52, .8))):
            hip, knee, ank, foot = V(s * .08, .8, z), V(s * .42, 1.16, z + ahead * .42), V(s * .68, .2, z + ahead * .86), V(s * wide, .02, z + ahead)
            a = B(f'leg{side}{i}a', hip, 'body'); b = B(f'leg{side}{i}b', knee, a); c = B(f'leg{side}{i}c', ank, b); mid = (hip + knee) / 2; d = (knee - hip) / np.linalg.norm(knee - hip); out = np.cross(d, V(0, 0, 1)); out = out if out[1] > 0 else -out
            m.group(.016); m.ell(hip, (.055, .055, .055), 'bark', a); m.group(.006); m.chain([(hip, .038), (mid, .042), (knee, .028)], 'bark', a, k=.02)
            for sg, L in ((1, .1), (-1, .075)):
                q = hip + (knee - hip) * .35; e = hip + (knee - hip) * .82 + out * sg * L; m.cone(q, e, .034, .009, 'leaf', a, k=.03, flat=(1, .2), up=np.cross(d, out)); q2 = hip + (knee - hip) * .6; m.cone(q2, q2 + out * sg * L * 1.15 + d * .05, .016, .003, 'leaf', a, k=.02)
            m.group(.004); m.ell(knee, (.036, .036, .036), 'bark', b); dn = (ank - knee) / np.linalg.norm(ank - knee)
            m.group(.004); m.chain([(knee, .031), (knee + (ank - knee) * .4, .03), (ank, .017)], 'bark', b, k=.015, ring=(2, .006))
            o2 = np.cross(dn, V(0, 0, 1)); o2 = o2 * (s if o2[0] * s > 0 else -s) * s
            q = knee + (ank - knee) * .12; m.cone(q, q + o2 * .085 + dn * .17, .026, .005, 'leaf', b, k=.025, flat=(1, .2), up=np.cross(dn, o2))
            for n in range(6): p = knee + (ank - knee) * (.2 + n * .14); m.cone(p, p + V(s * .014, -.026, .055 if n % 2 else -.055), .012, .003, 'thorn', b, k=.01)
            m.group(.004); m.cone(ank, foot, .018, .012, 'pale', c, k=.01, ring=(4, .005))
            for q in (1, -1): m.chain([(foot, .012), (foot + V(s * .045, .012, q * .03), .008), (foot + V(s * .085, -.014, q * .036), .003)], 'thorn', c, k=.008)
    m.build('twiglet', (-1.0, -.06, -1.25), (1.0, 1.95, 1.25), .0066, 38000, 2048, sigma=.022, eps=.0009)
if __name__ == '__main__': make()
