"""The other six weapon types, in the carbine's materials: fired clay, turned wood, bronze, and one lit sap cell each.
Every grip is the carbine's, so one pair of hands fits them all. Profiles are (forward, up); the grip is at the origin."""
from sculpt import *
from carbine import materials
import sys
X = (1, 0, 0); Y = (0, 1, 0)
def base(cell, bolt=(.03, .068, -.05)):
    m = Model(); materials(m); m.mat('lens', 0x1d3a44, 0x0c1a20, rough=.03, glow=.12, edge=0); m.mat('bore', 0x08080a, rough=.9, edge=0); m.mat('blade', 0x8a9298, 0x4b5257, rough=.24, metal=1, detail=6, amp=.0005, freq=70, mottle=18, edge=.9)
    m.bone('body', (0, 0, 0)); m.bone('cell', cell, 'body'); m.bone('bolt', bolt, 'body'); m.bone('trigger', (0, -.004, -.045), 'body'); return m
def grip(m, top=.002):
    m.group(.0006); m.prof([(-.052, top), (.012, top), (.002, -.04), (-.014, -.09), (-.026, -.128), (-.078, -.122), (-.07, -.07), (-.06, -.03)], .0165, 'rubber', 'body', r=.009); m.box((0, -.132, .05), (.0175, .005, .029), 'bronze', 'body', R=rot(-.12), r=.002)
    m.group(.0004); m.chain([((0, -.012, -.012), .0032), ((0, -.044, -.018), .003), ((0, -.052, -.036), .003), ((0, -.048, -.066), .003), ((0, -.014, -.084), .0035)], 'steel', 'body', k=.003, flat=(2.1, 1), up=X)
    m.group(.0003); m.chain([((0, -.008, -.043), .0036), ((0, -.024, -.04), .003), ((0, -.036, -.047), .0022)], 'bronze', 'trigger', k=.002, flat=(1.5, 1), up=X)
def handle(m, x=.0225, z=-.045, u=.05):
    m.group(.0003); m.box((x, u, z), (.0035, .0085, .026), 'steel', 'bolt', r=.0015); m.cyl((x + .0115, u, z - .007), .0048, .011, 'black', 'bolt', axis=X, round=.0015); m.ell((x + .0235, u, z - .007), (.0055, .0078, .0078), 'bronze', 'bolt')
def pins(m, x, spots, bone='body', r=.0045):
    for f, u in spots:
        for s in (1, -1): m.group(.0003); m.cyl((s * x, u, -f), r, .0014, 'bronze', bone, axis=X, round=.0007); m.box((s * (x + .0014), u, -f), (.0007, r * .7, .0006), 'black', bone, op=1, r=.0002)
def inlay(m, x, f0, f1, u, tall=.006, leaves=5):
    """A bronze vine laid into both sides of the steel, with leaves."""
    at = lambda s, t: V(s * x, u + math.sin(t * 9.4) * tall * (1 - .5 * t), -(f0 + (f1 - f0) * t))
    for s in (1, -1):
        m.group(.0003); m.chain([(at(s, i / 16), .00125 * (1.1 - .5 * i / 16)) for i in range(17)], 'bronze', 'body', k=.0004)
        for i in range(leaves):
            t = (i + .6) / (leaves + .4); p = at(s, t); up = 1 if i % 2 else -1; m.ell(p + V(0, up * .0042, -.0035), (.0009, .0022, .0052), 'bronze', 'body', R=rot(up * .75), k=.0008)
def ring(m, z, u, foot, r=.0205):
    """A ring sight with a lit thorn, on a post down to `foot`."""
    m.group(.0005); m.box((0, foot + .004, z), (.0095, .0065, .017), 'steel', 'body', r=.002); h = (u - r - foot) / 2; m.box((0, foot + h, z), (.0032, h, .0062), 'steel', 'body', r=.001, k=.002); m.torus((0, u, z), r, .0025, 'black', 'body', k=.003)
    for a in (0, 2.094, 4.189): m.cone((math.sin(a) * (r + .0035), u - math.cos(a) * (r + .0035), z), (math.sin(a) * (r + .0115), u - math.cos(a) * (r + .0115), z), .003, .0012, 'bronze', 'body', k=.002)
    m.group(.0002); m.cone((0, u - .0155, z), (0, u - .0018, z), .0013, .0005, 'amber', 'body', detail=0)
def rail(m, f0, f1, u):
    m.group(.0004); m.box((0, u, -(f0 + f1) / 2), (.0105, .0052, (f1 - f0) / 2), 'black', 'body', r=.0015); n = int((f1 - f0) / .0205)
    for i in range(n): m.box((0, u + .007, -f1 + .012 + i * .0205), (.02, .0042, .0042), 'black', 'body', op=1, r=.0006)
def cord(m, z, n, half, up, dz=.0062, bone='body'):
    m.group(.0006)
    for i in range(n): m.box((0, up, z - i * dz), (half[0], half[1], .0027), 'strap', bone, R=rot(.03 * (i % 2) + .08), r=.0026, k=.0012)
def heel(m, f, up, h, w=.0175, lean=.115):
    m.group(.0004); m.box((0, up, -f), (w, h, .009), 'rubber', 'body', R=rot(lean), r=.005); n = int(h / .0088)
    for i in range(n): m.box((0, up + h * .8 - i * .0165, -f + .0115), (.04, .0022, .004), 'rubber', 'body', op=1, R=rot(lean), r=.001)
def build(m, name, hi_u=.2, half=.06, f0=-.475, f1=.66, tris=48000, size=2048, low=-.165):
    m.build(name, (-half, low, -f1), (half, hi_u, -f0), .00125, tris, size, sigma=.001, eps=.00028, quality=(84, 84, 82))

def spread():
    """A short, wide thrower with a mouth of four bronze petals. The wooden pump is worked after each shot."""
    m = base((0, -.043, -.137), (0, .0, -.31))
    m.group(.0005); m.prof([(-.23, .0), (-.24, .07), (.1, .084), (.215, .082), (.232, .05), (.21, .012), (.1, -.012), (-.02, -.014), (-.12, -.004)], .0265, 'steel', 'body', r=.005); m.box((.0275, .052, -.05), (.004, .012, .042), 'black', 'body', op=1, r=.002)
    for s in (1, -1): m.prof([(-.2, .012), (-.05, .008), (.06, .012), (.05, .02), (-.19, .022)], .002, 'black', 'body', x=s * .0275, r=.001, op=1)
    m.group(.0004); m.prof([(-.225, .05), (-.19, .1), (-.06, .112), (.12, .11), (.23, .092), (.255, .066), (.2, .06), (.02, .062)], .032, 'shell', 'body', r=.008)
    for z in (.18, .03, -.11): m.box((0, .08, z), (.06, .06, .0011), 'black', 'body', op=1, r=.0003)
    for i in range(4): m.box((0, .094, -.035 - i * .019), (.06, .0085, .0042), 'black', 'body', op=1, R=rot(-.5), r=.003, k=.001)
    for s in (1, -1): m.box((s * .0335, .085, .105), (.003, .0028, .052), 'amber', 'body', op=1, R=rot(-.02), r=.001, detail=0); m.group(.0003); m.prof([(-.17, .064), (-.07, .064), (-.055, .073), (-.165, .073)], .0013, 'bronze', 'body', x=s * .0315, r=.0006); m.group(.0004)
    pins(m, .0265, ((-.19, .035), (.07, .03), (.17, .04))); inlay(m, .0266, -.16, .05, .036)
    for s in (1, -1): m.group(.0004); m.cyl((s * .0162, .055, -.355), .0145, .145, 'steel', 'body', round=.0012); m.cyl((s * .0162, .055, -.505), .0118, .03, 'bore', 'body', op=1)
    m.group(.0004); m.box((0, .0725, -.35), (.0035, .0036, .13), 'black', 'body', r=.001)
    for i in range(9): m.box((0, .0755, -.24 - i * .026), (.0045, .0025, .009), 'black', 'body', r=.0008)
    for f in (.262, .425): m.group(.0005); m.box((0, .055, -f), (.0335, .0175, .0055), 'bronze', 'body', r=.005); [m.cyl((s * .0162, .055, -f), .0142, .012, 'steel', 'body', op=1) for s in (1, -1)]
    # Petals.
    m.group(.0006); m.box((0, .055, -.468), (.0385, .0245, .014), 'bronze', 'body', r=.009, k=.002)
    for a, wide, r0, r1 in ((0, 2.6, .021, .048), (math.pi, 2.6, .021, .048), (math.pi / 2, 1.7, .035, .062), (-math.pi / 2, 1.7, .035, .062)):
        d = V(math.sin(a), math.cos(a), 0); p = [V(0, .055, 0) + d * q + V(0, 0, -z) for q, z in ((r0, .466), (r0 * 1.12, .512), ((r0 + r1) / 2, .558), (r1, .6))]; m.group(.0008); m.chain([(q, r) for q, r in zip(p, (.0098, .0122, .0112, .003))], 'bronze', 'body', k=.004, flat=(wide, .42), up=tuple(d))
        m.chain([(q + d * .0042, r) for q, r in zip(p[:3], (.0022, .0028, .0012))], 'steel', 'body', k=.002, up=tuple(d)); m.chain([(p[1] - d * .0052, .0018), (p[2] - d * .0048, .0014)], 'amber', 'body', k=.001, detail=0)
    # Pump.
    m.group(.0006); m.prof([(.235, .03), (.39, .036), (.397, .008), (.35, -.024), (.265, -.034), (.232, -.016)], .0245, 'wood', 'bolt', r=.01); m.box((0, .058, -.31), (.0335, .018, .12), 'wood', 'bolt', op=1, r=.006)
    for i in range(6): m.box((0, -.004, -.262 - i * .0215), (.06, .0125, .0032), 'wood', 'bolt', op=1, R=rot(.25), r=.0026, k=.002)
    m.group(.0004); m.box((0, -.03, -.31), (.012, .0035, .055), 'bronze', 'bolt', R=rot(.05), r=.002)
    # Stock: one piece of turned wood, bound where it meets the steel.
    m.group(.0008); m.prof([(-.215, .068), (-.33, .052), (-.44, .03), (-.455, -.075), (-.437, -.092), (-.395, -.086), (-.31, -.03), (-.215, .0)], .0195, 'wood', 'body', r=.014); cord(m, .238, 7, (.0225, .034), .034); heel(m, -.452, -.03, .062, .019)
    m.group(.0005); m.cyl((.0185, -.028, .39), .011, .0028, 'bronze', 'body', axis=X, round=.001); m.cyl((-.0185, -.028, .39), .011, .0028, 'bronze', 'body', axis=X, round=.001)
    rail(m, -.12, .13, .114); ring(m, -.07, .16, .121, .023); grip(m)
    # A drum of sap.
    m.group(.0002); m.cyl((0, -.043, -.137), .034, .0205, 'amber', 'cell', axis=X, round=.004, detail=0)
    for s in (1, -1): m.group(.0004); m.cyl((s * .0215, -.043, -.137), .0385, .0052, 'shell', 'cell', axis=X, round=.0025); m.cyl((s * .0275, -.043, -.137), .024, .003, 'shell', 'cell', axis=X, op=1, round=.001); m.cyl((s * .025, -.043, -.137), .009, .0045, 'bronze', 'cell', axis=X, round=.0015)
    for i in range(6): a = i * 1.047 + .5; m.group(.0004); m.box((0, -.043 + math.cos(a) * .0355, -.137 + math.sin(a) * .0355), (.023, .0028, .0042), 'steel', 'cell', R=rot(a), r=.001)
    m.group(.0004); m.box((0, -.008, -.137), (.017, .008, .024), 'steel', 'cell', r=.002); build(m, 'scatter', half=.072, f1=.62)

def beam():
    """A lantern on a branch: open ribs round a rod of light, with rings that turn while it burns."""
    m = base((0, -.02, -.1), (0, .05, -.4))
    m.group(.0005); m.prof([(-.24, .004), (-.25, .064), (.06, .078), (.225, .07), (.25, .045), (.21, .006), (.1, -.012), (-.02, -.014), (-.12, -.002)], .0205, 'steel', 'body', r=.005)
    for s in (1, -1): m.box((s * .0215, .042, .08), (.0022, .012, .06), 'black', 'body', op=1, r=.002)
    m.group(.0004); m.prof([(-.235, .048), (-.2, .092), (-.02, .102), (.12, .098), (.225, .078), (.262, .052), (.2, .05), (.02, .054)], .0258, 'shell', 'body', r=.0075)
    for z in (.19, -.02, -.16): m.box((0, .08, z), (.06, .05, .0011), 'black', 'body', op=1, r=.0003)
    for s in (1, -1):
        for i in range(3): m.box((s * .0268, .078 - i * .0075, .1), (.0024, .0016, .05 - i * .008), 'amber', 'body', op=1, r=.0008, detail=0)
        for i in range(5): m.box((s * .027, .076, -.07 - i * .016), (.004, .0095, .0035), 'black', 'body', op=1, R=rot(-.4), r=.002)
    pins(m, .0205, ((-.2, .022), (.03, .014), (.16, .022))); inlay(m, .0206, -.17, .02, .026)
    m.group(.0006); m.prof([(.1, .01), (.265, .022), (.272, .0), (.24, -.026), (.15, -.034), (.115, -.022)], .0215, 'wood', 'body', r=.009); cord(m, -.2, 7, (.0232, .0245), -.004)
    # Socket, rod, ribs.
    m.group(.0005); m.cyl((0, .05, -.262), .0275, .017, 'bronze', 'body', round=.004); m.cyl((0, .05, -.262), .03, .0035, 'steel', 'body', round=.001)
    m.group(.0002); m.cone((0, .05, -.27), (0, .05, -.525), .0085, .006, 'amber', 'body', detail=0); [m.ell((0, .05, -.31 - i * .052), (.0125 - i * .0011,) * 3, 'amber', 'body', k=.006, detail=0) for i in range(5)]
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4; d = V(math.cos(a), math.sin(a), 0); p = [V(0, .05, 0) + d * q + V(0, 0, -z) for q, z in ((.021, .258), (.041, .305), (.046, .37), (.04, .44), (.024, .51), (.0085, .552))]
        m.group(.0006); m.chain([(q, r) for q, r in zip(p, (.0072, .0062, .0054, .005, .0044, .0018))], 'shell' if i < 2 else 'bronze', 'body', k=.004, flat=(1.5, 1), up=tuple(d))
        for j, l in ((1, .017), (3, .015)): m.cone(p[j] + d * .003, p[j] + d * l + V(0, 0, -.02), .0042, .0008, 'bronze', 'body', k=.004)
    m.group(.0005); m.torus((0, .05, -.507), .0248, .0034, 'steel', 'body', k=.003); m.torus((0, .05, -.3), .0405, .0028, 'bronze', 'body', k=.003)
    # Turning rings: the part that spins.
    for z, r, t in ((-.36, .0345, .0026), (-.4, .0372, .003), (-.44, .0325, .0026)): m.group(.0004); m.torus((0, .05, z), r - .004, t, 'bronze' if z != -.4 else 'steel', 'bolt', k=.002)
    for i in range(6): a = i * 1.047; c, s = math.cos(a), math.sin(a); m.group(.0004); m.cone((c * .0305, .05 + s * .0305, -.362), (c * .0288, .05 + s * .0288, -.44), .0021, .0018, 'steel', 'bolt', k=.002); m.group(.0003); m.ell((c * .0285, .05 + s * .0285, -.4), (.0052, .0052, .0085), 'amber', 'bolt', detail=0)
    # Stock: two bent limbs lashed at the heel.
    for u0, u1, u2, r in ((.056, .066, .03, .0125), (.018, -.006, -.06, .0105)): m.group(.001); m.chain([((0, u0, .235), r), ((0, u1, .33), r * .92), ((0, (u1 + u2) / 2 + .008, .41), r * .95), ((0, u2, .452), r)], 'wood', 'body', k=.006, flat=(1.15, 1))
    m.group(.0006); m.box((0, -.012, .452), (.0145, .055, .008), 'shell', 'body', R=rot(.115), r=.004); heel(m, -.465, -.012, .057, .016)
    cord(m, .33, 5, (.013, .006), .03); m.group(.0008); m.cone((0, .064, .335), (0, -.004, .335), .0075, .0065, 'strap', 'body', k=.003)
    rail(m, -.13, .1, .104); ring(m, -.04, .15, .111, .022); grip(m)
    # The cell: a hanging drop held by three claws.
    m.group(.0002); m.ell((0, -.074, -.112), (.0215, .041, .0245), 'amber', 'cell', detail=0); m.cone((0, -.1, -.114), (0, -.126, -.119), .0145, .003, 'amber', 'cell', k=.012, detail=0)
    m.group(.0005); m.cyl((0, -.028, -.1), .0165, .013, 'steel', 'cell', axis=Y, round=.003); m.torus((0, -.044, -.106), .0205, .0035, 'bronze', 'cell', axis=Y, k=.002)
    for i in range(3): a = i * 2.094 + .5; d = V(math.cos(a), 0, math.sin(a)); m.group(.0005); m.chain([(V(0, -.04, -.105) + d * .0195, .0036), (V(0, -.074, -.112) + d * .0268, .0034), (V(0, -.104, -.117) + d * .0195, .0024), (V(0, -.119, -.119) + d * .0085, .001)], 'shell', 'cell', k=.003, flat=(1.4, 1), up=tuple(d))
    build(m, 'lantern', half=.068, f1=.58, f0=-.49)

def launcher():
    """A mortar for the shoulder, fed by a drum of three pods that turns with every shot."""
    m = base((0, .043, -.115), (.044, .09, -.02)); U = .052
    m.group(.0006); m.cyl((0, U, -.325), .0485, .135, 'steel', 'body', round=.003, sides=8); m.cyl((0, U, -.42), .036, .16, 'bore', 'body', op=1)
    for f in (.215, .335): m.group(.0006); m.cyl((0, U, -f), .054, .009, 'bronze', 'body', round=.003, sides=8)
    for a in (.4, math.pi - .4):
        for i in range(3): m.group(.0005); m.box((math.cos(a) * .046, U + math.sin(a) * .046, -.255 - i * .024), (.0035, .012, .0075), 'black', 'body', R=rot(0, 0, a), r=.002)
    m.group(.0008); m.cyl((0, U, -.443), .061, .026, 'shell', 'body', round=.007, sides=8); m.cyl((0, U, -.47), .0415, .03, 'bore', 'body', op=1, round=.004, k=.003)
    for i in range(8): a = i * math.pi / 4 + math.pi / 8; m.box((math.cos(a) * .059, U + math.sin(a) * .059, -.462), (.007, .0065, .012), 'shell', 'body', op=1, R=rot(0, 0, a), r=.002, k=.002)
    m.group(.0004); m.torus((0, U, -.405), .0365, .003, 'amber', 'body', detail=0); m.group(.0005); m.torus((0, U, -.474), .0445, .0032, 'bronze', 'body')
    # Frame round the drum.
    m.group(.0006); m.prof([(.03, .1), (.03, .124), (.21, .122), (.225, .1), (.2, .102)], .02, 'steel', 'body', r=.004); m.prof([(-.02, -.018), (.03, -.026), (.2, -.024), (.225, -.004), (.2, -.012), (.03, -.0145), (.0, .0)], .0215, 'steel', 'body', r=.003); m.cyl((0, U, -.198), .05, .0085, 'steel', 'body', round=.002, sides=8); m.cyl((0, U - .009 + .034, -.198), .024, .02, 'bore', 'body', op=1)
    m.group(.0006); m.prof([(-.24, .004), (-.25, .098), (-.2, .122), (.02, .128), (.045, .118), (.05, .02), (.03, -.012), (-.02, -.014), (-.12, -.002)], .031, 'steel', 'body', r=.006); m.box((0, .043, -.115), (.075, .0585, .067), 'black', 'body', op=1, r=.004)
    m.group(.0005); m.prof([(-.245, .07), (-.215, .124), (-.06, .137), (.05, .134), (.06, .112), (-.03, .1), (-.15, .09)], .0375, 'shell', 'body', r=.009)
    for z in (.17, .055): m.box((0, .11, z), (.06, .06, .0012), 'black', 'body', op=1, r=.0003)
    for s in (1, -1):
        m.box((s * .0385, .117, .115), (.0032, .0032, .035), 'amber', 'body', op=1, R=rot(-.05), r=.001, detail=0)
        for i in range(4): m.box((s * .032, .06 - i * .012, .12), (.0025, .003, .055 - i * .006), 'black', 'body', op=1, r=.0015)
    pins(m, .031, ((-.2, .03), (-.03, .025), (.01, .1)), r=.0055); inlay(m, .0311, -.215, -.05, .082, .005, 4)
    # Fore-end.
    m.group(.0008); m.prof([(.225, .01), (.385, .012), (.39, -.012), (.35, -.036), (.265, -.046), (.23, -.03)], .0245, 'wood', 'body', r=.011)
    for i in range(6): m.box((0, -.042, -.255 - i * .021), (.05, .006, .0033), 'wood', 'body', op=1, r=.003, k=.002)
    # Stock.
    m.group(.0008); m.prof([(-.24, .1), (-.36, .08), (-.425, .066), (-.44, -.062), (-.425, -.08), (-.375, -.072), (-.32, -.012), (-.24, .01)], .0225, 'shell', 'body', r=.01); m.prof([(-.3, .055), (-.385, .046), (-.395, -.03), (-.36, -.01), (-.31, .026)], .04, 'black', 'body', op=1, r=.006); cord(m, .262, 6, (.0255, .041), .055); heel(m, -.443, -.008, .068, .023); m.group(.0006); m.box((0, .086, .33), (.018, .006, .05), 'strap', 'body', R=rot(-.17), r=.004)
    ring(m, -.13, .176, .124, .026); handle(m, .0365, -.02, .09); grip(m)
    # The drum: three pods between two plates.
    c = V(0, .043, -.115)
    for i in range(3):
        a = i * 2.094 + math.pi / 2; d = V(math.cos(a), math.sin(a), 0); m.group(.0003); m.cyl(c + d * .03, .0215, .047, 'amber', 'cell', round=.012, detail=0)
        for z in (-.031, .031): m.group(.0004); m.torus(c + d * .03 + V(0, 0, z), .0218, .0026, 'steel', 'cell')
        m.group(.0005); e = V(math.cos(a + 1.047), math.sin(a + 1.047), 0); m.cone(c + e * .028 + V(0, 0, -.05), c + e * .028 + V(0, 0, .05), .0048, .0048, 'bronze', 'cell')
    for z in (-.053, .053): m.group(.0006); m.cyl(c + V(0, 0, z), .054, .0055, 'shell' if z > 0 else 'steel', 'cell', round=.002); m.cyl(c + V(0, 0, z * 1.1), .011, .005, 'bronze', 'cell', round=.002)
    for i in range(9): a = i * .698; m.box(c + V(math.cos(a) * .055, math.sin(a) * .055, .053), (.004, .003, .02), 'shell', 'cell', op=1, R=rot(0, 0, a), r=.001)
    build(m, 'mortar', half=.075, f1=.5, f0=-.46, hi_u=.225)

def sidearm():
    """Small enough for a coat. The clay slide runs back with each shot; the cell sits in the grip."""
    m = base((0, -.09, .04), (0, .045, -.05))
    m.group(.0004); m.prof([(-.075, .022), (.178, .026), (.186, .012), (.176, -.004), (.09, -.01), (.03, -.012), (-.02, -.012), (-.058, .0), (-.08, .01)], .0138, 'steel', 'body', r=.003); m.box((0, -.001, -.135), (.03, .0035, .028), 'black', 'body', op=1, r=.0015)
    m.group(.0004); m.cyl((0, .043, -.17), .0088, .055, 'steel', 'body', round=.001); m.cyl((0, .043, -.222), .0055, .015, 'bore', 'body', op=1); m.cyl((0, .043, -.214), .0112, .008, 'bronze', 'body', round=.0015)
    for i in range(3): m.box((0, .022, -.15 - i * .008), (.02, .0025, .002), 'black', 'body', op=1)
    pins(m, .0138, ((-.03, .012), (.055, .008)), r=.0034)
    # Slide.
    m.group(.0005); m.prof([(-.082, .024), (-.09, .056), (-.072, .063), (.12, .063), (.172, .052), (.178, .036), (.168, .025)], .0155, 'shell', 'bolt', r=.0045); m.cyl((0, .043, -.17), .0095, .03, 'bore', 'bolt', op=1); m.box((.013, .057, -.03), (.0075, .0105, .024), 'bore', 'bolt', op=1, r=.002)
    for i in range(7): [m.box((s * .0165, .043, .078 - i * .0072), (.0024, .0125, .0016), 'black', 'bolt', op=1, R=rot(-.3), r=.0006) for s in (1, -1)]
    for s in (1, -1): m.box((s * .0165, .034, -.095), (.0022, .0022, .045), 'amber', 'bolt', op=1, r=.0008, detail=0); m.box((s * .0165, .05, -.115), (.002, .0045, .035), 'black', 'bolt', op=1, r=.001)
    m.box((0, .06, .0), (.03, .02, .0008), 'black', 'bolt', op=1, r=.0002)
    m.group(.0003); m.prof([(-.02, .0625), (.09, .0625), (.082, .0655), (-.015, .0655)], .0052, 'bronze', 'bolt', r=.001)
    m.box((0, .068, -.15), (.0016, .0065, .006), 'black', 'bolt', r=.0008); m.group(.0002); m.ell((0, .0725, -.1445), (.0014, .0014, .0012), 'amber', 'bolt', detail=0)
    for s in (1, -1): m.group(.0003); m.box((s * .0072, .069, .074), (.0032, .0058, .005), 'black', 'bolt', r=.0008); m.group(.0002); m.ell((s * .0066, .0708, .0792), (.0012, .0012, .001), 'amber', 'bolt', detail=0)
    m.group(.0004); m.cone((0, .035, .086), (0, .05, .1), .005, .0038, 'steel', 'body', k=.001); m.box((0, .053, .1), (.0055, .0022, .0045), 'steel', 'body', r=.001)
    grip(m, .008)
    # Cell: slides up into the grip.
    m.group(.0002); m.prof([(-.03, -.02), (-.006, -.02), (-.037, -.128), (-.066, -.122)], .0085, 'amber', 'cell', r=.003, detail=0); m.group(.0005); m.prof([(-.02, -.135), (-.028, -.156), (-.084, -.15), (-.08, -.13)], .0185, 'shell', 'cell', r=.004); m.box((0, -.146, .055), (.021, .0022, .02), 'amber', 'cell', op=1, R=rot(-.12), r=.001, detail=0)
    m.group(.0004); m.torus((0, -.15, .082), .007, .0016, 'bronze', 'body', axis=X)
    m.build('stinger', (-.03, -.17, -.25), (.03, .09, .12), .0008, 30000, 1536, sigma=.001, eps=.00022, quality=(84, 84, 82))

def melee():
    """A pruning hook the length of an arm. The inner edge is lit."""
    m = base((0, .075, -.028), (0, 0, 0))
    m.group(.001); m.chain([((0, -.175, .078), .0155), ((0, -.12, .055), .0168), ((0, -.04, .024), .0172), ((0, .03, -.008), .0162), ((0, .1, -.036), .0175)], 'wood', 'body', k=.01, flat=(1, 1.15), up=(0, 0, 1))
    for i in range(20): t = i / 19; p = V(0, -.125 + t * .13, .057 - t * .052); m.group(.0005); m.torus(p, .0168, .0032, 'strap', 'body', axis=(0, 1, -.4 + .12 * (i % 2)))
    m.group(.0006); m.ell((0, -.182, .081), (.021, .013, .021), 'bronze', 'body', R=rot(-.35)); m.cone((0, -.19, .084), (0, -.212, .093), .009, .0015, 'bronze', 'body', k=.004); m.torus((0, -.16, .072), .0185, .0032, 'bronze', 'body', axis=(0, 1, -.4)); m.torus((0, .018, -.002), .0195, .0042, 'bronze', 'body', axis=(0, 1, -.4))
    # Blade: a thick spine, a ground bevel, and a lit edge set along the inside of the hook.
    outer = [(-.02, .05), (-.035, .11), (-.015, .2), (.045, .29), (.13, .355), (.24, .395), (.36, .402), (.48, .372), (.585, .3)]
    inner = [(.47, .335), (.36, .346), (.25, .326), (.165, .275), (.105, .2), (.075, .12), (.06, .06)]
    m.group(.0006); m.prof(outer + inner, .0045, 'blade', 'body', r=.0012)
    shrink = [(f * .985 + .004, u - .013) for f, u in outer[2:-1]]; back = [(f - .0, u) for f, u in outer[2:-1]]
    m.prof(back + shrink[::-1], .0075, 'steel', 'body', r=.002, k=.002)
    edge = [(.58, .302)] + inner
    for (f0, u0), (f1, u1) in zip(edge, edge[1:]):  # The ground bevel, cut along the inside on both faces.
        lean = math.atan2(u1 - u0, -(f1 - f0))
        for s in (1, -1): m.box((s * .0064, (u0 + u1) / 2, -(f0 + f1) / 2), (.0026, .012, math.hypot(f1 - f0, u1 - u0) / 2 + .004), 'blade', 'body', op=1, R=rot(-lean) @ rot(0, 0, s * .2), r=.0005)
    for f, u, r in ((.03, .215, .0085), (.085, .285, .007), (.16, .335, .0055)): m.cyl((0, u, -f), r, .02, 'steel', 'body', axis=X, op=1, round=.001)
    m.group(.0002); thick = (.0008, .0024, .0028, .003, .003, .0028, .0026, .0012)
    for (f0, u0), (f1, u1), r0, r1 in zip(edge, edge[1:], thick, thick[1:]): m.cone((0, u0, -f0), (0, u1, -f1), r0, r1, 'amber', 'body', k=.001, detail=0)
    # Thorns along the back.
    for i in (1, 2, 3, 4, 5):
        (f, u), (g, w) = outer[i], outer[i + 1]; n = V(0, abs(g - f) + .02, w - u); n /= np.linalg.norm(n); q = V(0, u, -f); m.group(.0006); m.cone(q - n * .004, q + n * .026 + V(0, 0, .012), .0062, .0008, 'steel', 'body', k=.006, flat=(.7, 1))
    # Clay housing that holds the blade and the cell.
    m.group(.0008); m.prof([(-.045, .045), (-.055, .11), (-.032, .185), (.02, .245), (.045, .225), (.045, .15), (.052, .085), (.05, .04), (.0, .025)], .0165, 'shell', 'body', r=.007); m.cyl((0, .1, -.008), .019, .03, 'bore', 'body', axis=X, op=1, round=.002); m.box((0, .15, -.0), (.04, .0011, .06), 'black', 'body', op=1, r=.0003, R=rot(.35)); pins(m, .0165, ((.03, .055), (-.02, .165), (.015, .205)), r=.0045)
    for s in (1, -1): m.group(.0005); m.torus((s * .0155, .1, -.008), .0195, .003, 'bronze', 'body', axis=X)
    m.group(.0002); m.ell((0, .1, -.008), (.0165, .0168, .0168), 'amber', 'cell', detail=0); m.group(.0004); [m.box((s * .014, .1, -.008), (.0032, .0026, .0175), 'steel', 'cell', R=rot(a), r=.001) for s in (1, -1) for a in (.5, 2.07)]
    m.group(.0006); m.chain([((.004, -.19, .088), .0022), ((.012, -.225, .1), .002), ((.004, -.262, .098), .0028)], 'strap', 'body')
    m.build('hook', (-.035, -.28, -.62), (.035, .46, .13), .00125, 30000, 2048, sigma=.001, eps=.00028, quality=(84, 84, 82))

def cannon():
    """Two long tines with the shot held between them, and a scope to aim it."""
    m = base((0, -.02, -.09), (0, .05, -.64)); m.bone('handle', (.03, .068, .02), 'body')
    m.group(.0005); m.prof([(-.3, .0), (-.31, .076), (.08, .092), (.2, .09), (.23, .05), (.2, .0), (.1, -.014), (-.02, -.014), (-.14, -.004)], .024, 'steel', 'body', r=.005)
    m.group(.0005); m.prof([(-.3, .055), (-.26, .108), (-.1, .117), (.12, .116), (.22, .104), (.25, .08), (.16, .07), (.0, .064)], .0305, 'shell', 'body', r=.008)
    for z in (.2, .06, -.13): m.box((0, .09, z), (.06, .06, .0011), 'black', 'body', op=1, r=.0003)
    for s in (1, -1):
        for i in range(5): m.box((s * .031, .088, -.03 - i * .0165), (.0045, .0125 - i * .001, .0038), 'black', 'body', op=1, R=rot(-.45), r=.002)
        m.box((s * .0315, .084, .13), (.0028, .0028, .05), 'amber', 'body', op=1, R=rot(-.03), r=.001, detail=0); m.box((s * .025, .032, .11), (.002, .015, .07), 'black', 'body', op=1, r=.002)
    pins(m, .024, ((-.25, .02), (-.03, .02), (.14, .018)), r=.005); inlay(m, .0241, -.22, -.01, .034)
    # Tines.
    m.group(.0006); m.prof([(.17, .068), (.17, .104), (.34, .114), (.58, .108), (.72, .09), (.79, .068), (.7, .0665), (.5, .067)], .0165, 'shell', 'body', r=.005); m.prof([(.17, .032), (.17, -.004), (.34, -.014), (.58, -.008), (.71, .01), (.77, .031), (.7, .033), (.5, .033)], .0155, 'steel', 'body', r=.005)
    for i in range(7): [m.box((s * .018, .092, -.4 - i * .036), (.0042, .0072, .0095), 'black', 'body', op=1, R=rot(-.3), r=.003) for s in (1, -1)]
    for i in range(6): m.box((0, -.012, -.38 - i * .045), (.03, .0035, .0035), 'black', 'body', op=1, r=.002)
    for u in (.0655, .0345): m.group(.0002); m.box((0, u, -.46), (.0058, .0022, .27), 'amber', 'body', r=.001, detail=0)
    for i in range(4): f = .275 + i * .105; h = .052 - i * .004; m.group(.0007); m.box((0, .05, -f), (.0235 - i * .001, h + .017, .0085), 'bronze', 'body', r=.006); m.box((0, .05, -f), (.0135, .0205, .02), 'bore', 'body', op=1, r=.006)
    for a in (1, -1): m.group(.0006); m.cone((0, .05 + a * .024, -.735), (0, .05 + a * .012, -.8), .0065, .001, 'bronze', 'body', k=.003)
    m.group(.0003); m.ell((0, .05, -.64), (.0125, .0125, .0125), 'amber', 'bolt', detail=0)
    # Fore-end.
    m.group(.0006); m.prof([(.1, .01), (.36, .002), (.37, -.016), (.33, -.032), (.16, -.036), (.12, -.022)], .0225, 'wood', 'body', r=.009); cord(m, -.285, 8, (.0242, .019), -.016)
    # Scope.
    S = .166; m.group(.0005); m.cyl((0, S, .01), .0185, .095, 'black', 'body', round=.002); m.cone((0, S, -.07), (0, S, -.095), .019, .0265, 'black', 'body', k=.003); m.cyl((0, S, -.118), .0265, .024, 'black', 'body', round=.002); m.cyl((0, S, .11), .0225, .022, 'black', 'body', round=.003); m.cyl((0, S, -.142), .0225, .012, 'bore', 'body', op=1); m.cyl((0, S, .134), .0185, .012, 'bore', 'body', op=1)
    m.group(.0002); m.ell((0, S, -.131), (.0225, .0225, .005), 'lens', 'body', detail=0); m.ell((0, S, .123), (.0185, .0185, .004), 'lens', 'body', detail=0)
    m.group(.0004); m.torus((0, S, -.138), .0255, .0022, 'bronze', 'body'); m.torus((0, S, .072), .0195, .0022, 'bronze', 'body'); m.cyl((0, S + .02, .0), .0085, .008, 'black', 'body', axis=Y, round=.0015); m.cyl((.021, S, .0), .0085, .007, 'black', 'body', axis=X, round=.0015); [m.box((math.cos(a) * .0085, S + .024, math.sin(a) * .0085), (.0008, .005, .0008), 'black', 'body', op=1) for a in np.linspace(0, 6.283, 12)[:-1]]
    for z in (.045, -.045): m.group(.0006); m.prof([(-z - .009, .112), (-z + .009, .112), (-z + .006, .142), (-z - .006, .142)], .0125, 'steel', 'body', r=.002); m.torus((0, S, z), .0205, .0045, 'steel', 'body')
    # Stock.
    m.group(.0007); m.prof([(-.3, .074), (-.44, .07), (-.465, .055), (-.48, -.072), (-.462, -.088), (-.42, -.08), (-.37, -.022), (-.3, .008)], .0185, 'shell', 'body', r=.007); m.prof([(-.335, .036), (-.425, .036), (-.438, -.036), (-.4, -.012), (-.345, .018)], .03, 'black', 'body', op=1, r=.005); heel(m, -.483, -.01, .066, .019); m.group(.0005); m.box((0, .079, .385), (.0155, .0075, .05), 'strap', 'body', R=rot(-.03), r=.005)
    m.group(.0003); m.box((.0255, .05, .02), (.0035, .0085, .026), 'steel', 'handle', r=.0015); m.cyl((.037, .05, .013), .0048, .011, 'black', 'handle', axis=X, round=.0015); m.ell((.05, .05, .013), (.0062, .0088, .0088), 'bronze', 'handle'); grip(m)
    # Cell: a pair of thick vials.
    m.group(.0002); [m.cone((s * .0085, -.02, -.1), (s * .0085, -.12, -.112), .0112, .0112, 'amber', 'cell', detail=0) for s in (1, -1)]
    m.group(.0005); m.prof([(.062, .002), (.142, -.002), (.144, -.03), (.066, -.028)], .0215, 'steel', 'cell', r=.004); m.prof([(.078, -.104), (.146, -.098), (.152, -.138), (.088, -.146)], .0225, 'shell', 'cell', r=.005); m.box((0, -.066, -.107), (.0225, .0035, .0155), 'bronze', 'cell', r=.0015); m.box((0, -.086, -.109), (.0225, .0022, .0155), 'bronze', 'cell', r=.0012)
    build(m, 'cannon', half=.062, f1=.82, f0=-.5, hi_u=.2, tris=52000)
if __name__ == '__main__':
    for n in (sys.argv[1:] or ['spread', 'beam', 'launcher', 'sidearm', 'melee', 'cannon']): globals()[n]()
