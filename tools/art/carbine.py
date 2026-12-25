"""The Field Carbine and the hands that hold it. The grip is at the origin; the weapon points along -z.
Profiles are written as (forward, up)."""
from sculpt import *
import sys
def materials(m):
    m.mat('steel', 0x4b5058, 0x23262b, rough=.36, metal=1, detail=6, amp=.0005, freq=60, mottle=26, edge=1.0)
    m.mat('black', 0x202327, 0x111316, rough=.52, metal=.85, detail=6, amp=.0004, freq=90, mottle=30, edge=1.1)
    m.mat('shell', 0xb3ab94, 0x7f745c, rough=.46, metal=0, detail=6, amp=.0006, freq=46, mottle=14, edge=1.7)
    m.mat('rubber', 0x1d1c1b, 0x121110, rough=.86, detail=7, amp=.0011, freq=160, mottle=20, edge=.25)
    m.mat('wood', 0x6b4022, 0x2f1a0e, rough=.5, detail=3, amp=.0007, freq=150, mottle=22, edge=.6)
    m.mat('bronze', 0xa9773c, 0x5b3a18, rough=.34, metal=1, detail=6, amp=.0005, freq=80, mottle=30, edge=1.0)
    m.mat('strap', 0x5b3c22, 0x2c1b0e, rough=.78, detail=5, amp=.0007, freq=420, mottle=30, edge=.5)
    m.mat('amber', 0xffb43c, 0xff7a10, rough=.12, glow=1, edge=0)
def carbine():
    m = Model(); materials(m); B = m.bone; B('body', (0, 0, 0)); B('cell', (0, -.02, -.09), 'body'); B('bolt', (.03, .068, -.05), 'body'); B('trigger', (0, -.004, -.045), 'body')
    # Receiver.
    m.group(.0005); m.prof([(-.26, .002), (-.27, .066), (.1, .076), (.27, .066), (.285, .03), (.24, .0), (.14, -.012), (.05, -.016), (-.02, -.014), (-.12, -.004)], .021, 'steel', 'body', r=.004)
    m.box((.022, .05, -.03), (.004, .011, .052), 'black', 'body', op=1, k=.001, r=.002); m.box((-.021, .03, .06), (.0015, .018, .05), 'black', 'body', op=1, r=.001)
    for z in (.2, .13, -.14, -.21): 
        for s in (1, -1): m.cyl((s * .0205, .012 if z > 0 else .02, z), .0052, .0022, 'black', 'body', axis=(1, 0, 0), op=1); m.cyl((s * .0196, .012 if z > 0 else .02, z), .0043, .002, 'bronze', 'body', axis=(1, 0, 0), round=.0008); m.box((s * .0218, .012 if z > 0 else .02, z), (.0009, .0032, .0006), 'black', 'body', op=1, r=.0002)
    # Ceramic shroud: two plates split by a seam, with vents that show the works.
    top = [(-.245, .046), (-.215, .094), (-.02, .1), (.13, .1), (.33, .074), (.405, .05), (.35, .036), (.2, .044), (.02, .05)]
    m.group(.0004); m.prof(top, .0265, 'shell', 'body', r=.006); m.box((0, .07, .012), (.06, .05, .0011), 'black', 'body', op=1, r=.0003); m.box((0, .07, -.215), (.06, .05, .0011), 'black', 'body', op=1, r=.0003)
    for i in range(6): m.box((0, .076 - i * .003, -.075 - i * .021), (.06, .0125 - i * .0006, .0046), 'black', 'body', op=1, R=rot(-.42), r=.003, k=.001)
    for s in (1, -1): m.box((s * .0275, .064, .115), (.0022, .013, .062), 'black', 'body', op=1, r=.0015); m.box((s * .0278, .086, -.29), (.003, .0022, .04), 'amber', 'body', op=1, R=rot(.13), r=.001, detail=0)
    for s in (1, -1): m.group(.0003); m.prof([(-.17, .0545), (-.06, .0545), (-.052, .062), (-.058, .0735), (-.168, .0735), (-.175, .066)], .0012, 'bronze', 'body', x=s * .0252, r=.0006); m.box((s * .0268, .064, .115), (.001, .0025, .04), 'amber', 'body', op=1, r=.0005, detail=0)
    for s in (1, -1):
        for f, u in ((-.2, .076), (.05, .084), (.19, .078)): m.group(.0003); m.cyl((s * .0262, u, -f), .0045, .0012, 'black', 'body', axis=(1, 0, 0), round=.0006); m.box((s * .0275, u, -f), (.0007, .003, .0006), 'black', 'body', op=1, r=.0002)
    # Fore-end: turned wood under a steel heat guard, wrapped in cord.
    m.group(.0006); m.prof([(.1, .012), (.375, .026), (.385, .006), (.33, -.022), (.16, -.034), (.12, -.022)], .0225, 'wood', 'body', r=.009)
    for i in range(5): m.box((0, -.03, -.17 - i * .024), (.05, .006, .0035), 'wood', 'body', op=1, R=rot(.06), r=.003, k=.002)
    m.group(.0006); 
    for i in range(9): z = -.292 - i * .0062; m.box((0, .003, z), (.0243, .0225, .0027), 'strap', 'body', R=rot(.03 * (i % 2) + .08), r=.0026, k=.0012)
    m.chain([((-.0245, -.012, -.33), .0026), ((-.031, -.04, -.327), .0024), ((-.027, -.068, -.322), .003)], 'strap', 'body', k=.001)
    # Barrel, shroud, and brake.
    m.group(.0004); m.cyl((0, .047, -.45), .0098, .13, 'steel', 'body', round=.001); m.cyl((0, .047, -.425), .0165, .045, 'black', 'body', round=.002)
    for i in range(4):
        for j in range(6): a = j * math.pi / 3 + (i % 2) * .52; m.cyl((math.cos(a) * .0165, .047 + math.sin(a) * .0165, -.394 - i * .02), .0044, .008, 'steel', 'body', axis=(math.cos(a), math.sin(a), 0), op=1, round=.001)
    m.group(.0004); m.cyl((0, .047, -.585), .0178, .036, 'black', 'body', round=.0025); m.cyl((0, .047, -.622), .0095, .02, 'steel', 'body', op=1); m.cyl((0, .047, -.553), .0195, .0045, 'bronze', 'body', round=.0012)
    for i in range(3): m.box((0, .047, -.572 - i * .0135), (.05, .0068, .0036), 'black', 'body', op=1, r=.002); m.box((0, .069, -.572 - i * .0135), (.0055, .02, .0036), 'black', 'body', op=1, r=.002)
    m.group(.0004); m.prof([(.525, .06), (.54, .06), (.546, .088), (.538, .09)], .0024, 'black', 'body', r=.0012)
    # Rail and ring sight.
    m.group(.0004); m.box((0, .1055, -.02), (.0105, .0052, .125), 'black', 'body', r=.0015)
    for i in range(12): m.box((0, .1125, -.135 + i * .0205), (.02, .0042, .0042), 'black', 'body', op=1, r=.0006)
    m.group(.0005); m.box((0, .116, -.05), (.0095, .0065, .017), 'steel', 'body', r=.002); m.box((0, .124, -.05), (.0032, .008, .0062), 'steel', 'body', r=.001, k=.002); m.torus((0, .149, -.05), .0205, .0025, 'black', 'body', k=.003); 
    for a in (0, 2.094, 4.189): m.cone((math.sin(a) * .024, .149 - math.cos(a) * .024, -.05), (math.sin(a) * .032, .149 - math.cos(a) * .032, -.05), .003, .0012, 'bronze', 'body', k=.002)
    m.group(.0002); m.cone((0, .1335, -.05), (0, .1472, -.05), .0013, .0005, 'amber', 'body', detail=0)
    # Stock: an open frame with a rubber heel.
    m.group(.0006); m.prof([(-.25, .064), (-.41, .06), (-.432, .045), (-.446, -.075), (-.43, -.09), (-.398, -.084), (-.35, -.026), (-.25, .004)], .0165, 'shell', 'body', r=.006); m.prof([(-.3, .032), (-.395, .034), (-.408, -.045), (-.372, -.02), (-.31, .016)], .03, 'black', 'body', op=1, r=.004)
    m.group(.0004); m.box((0, -.012, .449), (.0175, .062, .009), 'rubber', 'body', R=rot(.115), r=.005)
    for i in range(7): m.box((0, .036 - i * .0165, .4605), (.03, .0022, .004), 'rubber', 'body', op=1, R=rot(.115), r=.001)
    m.group(.0004); m.box((0, .066, .335), (.0135, .0055, .055), 'strap', 'body', R=rot(-.02), r=.004)
    # Grip, guard, trigger.
    m.group(.0006); m.prof([(-.052, .002), (.012, .002), (.002, -.04), (-.014, -.09), (-.026, -.128), (-.078, -.122), (-.07, -.07), (-.06, -.03)], .0165, 'rubber', 'body', r=.009); m.box((0, -.132, .05), (.0175, .005, .029), 'bronze', 'body', R=rot(-.12), r=.002)
    m.group(.0004); m.chain([((0, -.012, -.012), .0032), ((0, -.044, -.018), .003), ((0, -.052, -.036), .003), ((0, -.048, -.066), .003), ((0, -.014, -.084), .0035)], 'steel', 'body', k=.003, flat=(2.1, 1), up=(1, 0, 0))
    m.group(.0003); m.chain([((0, -.008, -.043), .0036), ((0, -.024, -.04), .003), ((0, -.036, -.047), .0022)], 'bronze', 'trigger', k=.002, flat=(1.5, 1), up=(1, 0, 0))
    # Charging handle.
    m.group(.0003); m.box((.0225, .05, -.045), (.0035, .0085, .026), 'steel', 'bolt', r=.0015); m.cyl((.034, .05, -.052), .0048, .011, 'black', 'bolt', axis=(1, 0, 0), round=.0015); m.ell((.046, .05, -.052), (.0055, .0078, .0078), 'bronze', 'bolt')
    # The sap cell: amber glass in a ceramic cage.
    c = [(.062, -.004), (.122, -.008), (.142, -.128), (.082, -.138)]
    m.group(.0002); m.prof(c, .0095, 'amber', 'cell', r=.004, detail=0)
    m.group(.0004); m.prof([(.054, .0), (.13, -.004), (.133, -.03), (.06, -.027)], .0148, 'steel', 'cell', r=.003); m.prof([(.075, -.106), (.143, -.096), (.151, -.135), (.082, -.15), (.074, -.14)], .0152, 'shell', 'cell', r=.004)
    for f0, f1 in ((.06, .079), (.124, .1455)): m.chain([((0, -.015, -f0), .0052), ((0, -.125, -f1), .0052)], 'steel', 'cell', k=.001, flat=(2.3, 1), up=(0, 0, 1))
    for i in range(3): u = -.05 - i * .023; m.box((0, u, -.1 - i * .004), (.0125, .0022, .029), 'bronze', 'cell', r=.001, R=rot(.06))
    m.build('carbine', (-.055, -.165, -.65), (.062, .19, .475), .00125, 60000, 2048, sigma=.001, eps=.00028, quality=(88, 92, 86))
def hand_materials(m):
    m.mat('glove', 0x3a342e, 0x1d1916, rough=.74, detail=5, amp=.0009, freq=330, mottle=26, edge=.55)
    m.mat('cloth', 0x3c4147, 0x22262b, rough=.94, detail=7, amp=.0006, freq=330, mottle=16, edge=.2)
    m.mat('plate', 0xd8d8d8, 0x9a9a9a, rough=.42, metal=.35, glow=1, detail=6, amp=.0007, freq=48, mottle=18, edge=1.6)  # glow marks where the class colour goes
    m.mat('trim', 0xb08848, 0x5f4420, rough=.32, metal=1, detail=6, amp=.0004, freq=90, mottle=30, edge=1)
    m.mat('strap', 0x4a3220, 0x24170d, rough=.8, detail=5, amp=.0007, freq=420, mottle=30, edge=.5)
def finger(m, pts, r, plate=True, side=V(1, 0, 0)):
    m.group(.0025); m.chain([(p, q) for p, q in zip(pts, r)], 'glove', k=.006)
    for p, q in zip(pts[1:-1], r[1:-1]): m.ell(p, (q * 1.1, q * 1.08, q * 1.1), 'glove', k=.006)
    if plate:
        for i in (0, 1):
            a, b = V(*pts[i]), V(*pts[i + 1]); c = (a + b) / 2; d = (b - a) / np.linalg.norm(b - a); n = side - d * np.dot(side, d); n /= np.linalg.norm(n); R = np.stack([np.cross(n, d), n, d], 1); L = np.linalg.norm(b - a)
            m.group(.0004); m.box(tuple(c + n * r[i] * .9), (r[i] * .82, .0032, L * .4), 'plate', R=R, r=.0024); m.box(tuple(c + n * (r[i] * .9 + .0038)), (r[i] * .3, .001, L * .22), 'plate', R=R, r=.0004, op=1)
def forearm(m, w, e, d):
    """Sleeve, bracer, and straps from wrist w to elbow e. d points to the back of the arm."""
    w, e = V(*w), V(*e); ax = (e - w) / np.linalg.norm(e - w); d = V(*d); d = d - ax * np.dot(d, ax); d /= np.linalg.norm(d); x = np.cross(d, ax); at = lambda t, u=0, v=0: w + (e - w) * t + d * u + x * v; R = np.stack([x, d, ax], 1)
    m.group(.004); m.chain([(at(-.03), .029), (at(.12), .034), (at(.45), .047), (at(1.05), .058)], 'cloth', k=.02, ring=(3, .003))
    m.group(.003); m.chain([(at(.02), .0355), (at(.12), .037)], 'strap', k=.004)
    m.group(.0008)
    m.chain([(at(.15, .004), .043), (at(.3, .006), .05), (at(.72, .007), .062), (at(.8, .004), .058)], 'plate', k=.004, flat=(1, .96)); m.box(tuple(at(.5, -.062)), (.2, .045, .3), 'plate', R=R, r=.012, op=1, k=.006)
    for v in (-.024, .024): m.box(tuple(at(.46, .058, v)), (.0016, .012, .062), 'plate', R=R, r=.0008, op=1, k=.001)
    m.box(tuple(at(.62, .066)), (.018, .006, .0016), 'plate', R=R, r=.0006, op=1); m.box(tuple(at(.3, .055)), (.026, .008, .0016), 'plate', R=R, r=.0006, op=1)
    m.group(.0006); m.box(tuple(at(.46, .0605)), (.0125, .0045, .05), 'trim', R=R, r=.003); m.cone(at(.36, .066), at(.56, .069), .003, .0045, 'trim', k=.002)
    for t in (.24, .7): 
        for v in (-.032, .032): m.group(.0004); m.ell(tuple(at(t, .046 if t < .5 else .054, v)), (.0052, .0052, .0052), 'trim')
    for t in (.4, .64): m.group(.0008); m.torus(tuple(at(t, 0)), .0505 + t * .013, .0042, 'strap', axis=ax)
def right():
    m = Model(); hand_materials(m)
    m.group(.004); m.ell((.013, -.074, .056), (.0245, .05, .034), 'glove', k=.02, R=rot(.25)); m.ell((.027, -.052, .03), (.014, .044, .034), 'glove', k=.02, R=rot(.2)); m.ell((-.004, -.05, .064), (.02, .034, .022), 'glove', k=.02); m.cone((.012, -.085, .07), (.028, -.105, .125), .031, .031, 'glove', k=.02)
    for i in range(3): y = -.057 - i * .0238; z = .006 * i; finger(m, [(.031, y, .046 + z), (.0365, y - .002, .004 + z), (.017, y - .003, -.033 + z), (-.018, y - .004, -.03 + z), (-.0285, y - .004, -.006 + z)], [.0122 - i * .0005, .0126 - i * .0005, .0118 - i * .0005, .011 - i * .0005, .0078])
    finger(m, [(.03, -.031, .044), (.0335, -.02, .0), (.024, -.022, -.043), (.0075, -.026, -.0605), (-.004, -.028, -.058)], [.0122, .0122, .0112, .0102, .0074])
    finger(m, [(.002, -.034, .074), (-.025, -.014, .05), (-.031, -.008, .012), (-.029, -.012, -.017)], [.0155, .0145, .0125, .0082], plate=False)
    m.group(.0006); m.box((.0445, -.066, .058), (.0034, .034, .027), 'plate', R=rot(.24, 0, .1), r=.0026)
    for i in range(4): m.group(.0004); m.ell((.0425, -.034 - i * .0226, .046 + i * .006), (.0085, .0095, .0105), 'plate')
    m.box((.0482, -.066, .058), (.0014, .024, .0015), 'plate', R=rot(.24, 0, .1), r=.0005, op=1)
    forearm(m, (.018, -.09, .1), (.155, -.27, .46), (.75, .5, .1)); m.build('handR', (-.07, -.4, -.09), (.27, .04, .56), .0021, 22000, 1024, eps=.0005, quality=(86, 91, 84))
def left():
    # Holds the fore-end from below, thumb along the near side.
    m = Model(); hand_materials(m); o = V(0, 0, -.235)
    m.group(.004); m.ell(tuple(o + V(-.004, -.05, .012)), (.036, .0165, .047), 'glove', k=.02); m.ell(tuple(o + V(-.02, -.05, .03)), (.024, .019, .034), 'glove', k=.02); m.cone(o + V(-.014, -.052, .042), o + V(-.05, -.082, .1), .0285, .031, 'glove', k=.02)
    for i in range(4): z = -.03 + i * .0235; finger(m, [o + V(.012, -.053, z), o + V(.0355, -.039, z - .002), o + V(.0385, -.008, z - .003), o + V(.034, .016, z - .003)], [.0122, .0122, .0112, .0076], side=V(.7, -.7, 0))
    finger(m, [o + V(-.026, -.044, .038), o + V(-.042, -.024, .018), o + V(-.0405, .004, -.006), o + V(-.0345, .024, -.024)], [.0155, .0138, .0118, .0078], plate=False)
    m.group(.0006); m.box(tuple(o + V(-.008, -.069, .012)), (.029, .0036, .03), 'plate', R=rot(0, .1, .08), r=.0028); m.box(tuple(o + V(-.008, -.0725, .012)), (.019, .0013, .0014), 'plate', R=rot(0, .1, .08), r=.0005, op=1)
    forearm(m, o + V(-.034, -.07, .075), o + V(-.3, -.29, .42), (-.4, -.75, .1)); m.build('handL', (-.42, -.42, -.32), (.07, .05, .28), .0021, 22000, 1024, eps=.0005, quality=(86, 91, 84))
if __name__ == '__main__':
    for n in (sys.argv[1:] or ['carbine', 'right', 'left']): globals()[n]()
