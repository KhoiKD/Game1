"""Modelling kit over sculpt.c. Build a model from solids, then `build()` meshes it, unwraps it, bakes its surface, and writes it for the game.
Same axes as the game: y is up and creatures face -z. Lengths are metres."""
import ctypes as C, json, math, os, time
import numpy as np
from PIL import Image

LIB = C.CDLL(os.environ.get('SCULPT_LIB', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'libsculpt.so')))
OUT = os.environ.get('ART_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../fps/public/art/'))
F3 = C.c_float * 3
class Prim(C.Structure):
    _fields_ = [('type', C.c_int), ('op', C.c_int), ('group', C.c_int), ('mat', C.c_int), ('bone', C.c_int), ('poly0', C.c_int), ('polyn', C.c_int), ('k', C.c_float),
                ('R', C.c_float * 9), ('t', F3), ('s', C.c_float * 2), ('p', C.c_float * 6), ('ringN', C.c_float), ('ringA', C.c_float), ('detail', C.c_float)]
class Group(C.Structure): _fields_ = [('k', C.c_float)]
class Mat(C.Structure):
    _fields_ = [('a', F3), ('b', F3), ('rough', C.c_float), ('metal', C.c_float), ('glow', C.c_float), ('dtype', C.c_float), ('damp', C.c_float), ('dfreq', C.c_float), ('mott', C.c_float), ('edge', C.c_float)]
CONE, BOX, ELL, DOME, POLY, CYL, TORUS = range(7)
def lin(h): return [((h >> s & 255) / 255) ** 2.2 for s in (16, 8, 0)]
def V(*a): return np.array(a, float)
def rot(rx=0, ry=0, rz=0):
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
def frame(a, b, up=(0, 1, 0)):
    z = b - a; n = np.linalg.norm(z); z = z / n; u = np.array(up, float)
    if abs(np.dot(u, z)) > .97: u = V(0, 0, 1) if abs(z[2]) < .9 else V(1, 0, 0)
    x = np.cross(u, z); x /= np.linalg.norm(x); return np.stack([x, np.cross(z, x), z], 1), n

class Model:
    def __init__(s): s.P = []; s.G = []; s.M = []; s.mats = {}; s.bones = []; s.poly = []; s.boneix = {}; s.pose = None
    def mat(s, name, a, b=None, rough=.6, metal=0, glow=0, detail=0, amp=0, freq=20, mottle=4, edge=.6):
        s.mats[name] = len(s.M); s.M.append(Mat(F3(*lin(a)), F3(*lin(a if b is None else b)), rough, metal, glow, detail, amp, freq, mottle, edge)); return name
    def bone(s, name, at, parent=None): s.boneix[name] = len(s.bones); s.bones.append((name, parent, tuple(float(v) for v in at))); return name
    def group(s, k=.004): s.G.append(Group(k)); return len(s.G) - 1
    def _add(s, type, op, mat, bone, k, R, t, p, sxy=(1, 1), ring=(0, 0), detail=1, poly=(0, 0)):
        # Parts can be sculpted in one place and set down turned about a pivot, such as a jaw held open.
        if s.pose: Q, at = s.pose; R = Q @ np.asarray(R); t = Q @ (np.asarray(t, float) - at) + at
        R = np.asarray(R).T.ravel(); p = list(p) + [0] * (6 - len(p))
        if not s.G: s.group()
        s.P.append(Prim(type, op, len(s.G) - 1, s.mats[mat], s.boneix.get(bone, 0), poly[0], poly[1], k, (C.c_float * 9)(*R), F3(*t), (C.c_float * 2)(*sxy), (C.c_float * 6)(*p), ring[0], ring[1], detail))
    def cone(s, a, b, r1, r2, mat, bone=None, k=.02, flat=(1, 1), up=(0, 1, 0), bend=0, ring=(0, 0), op=0, detail=1):
        a, b = np.array(a, float), np.array(b, float); R, n = frame(a, b, up); s._add(CONE, op, mat, bone, k, R, a, (n, r1, r2, bend), flat, ring, detail)
    def chain(s, pts, mat, bone=None, k=.02, **kw):
        for (a, ra), (b, rb) in zip(pts, pts[1:]): s.cone(a, b, ra, rb, mat, bone, k, **kw)
    def ell(s, c, r, mat, bone=None, k=.02, R=None, ring=(0, 0), op=0, detail=1): s._add(ELL, op, mat, bone, k, np.eye(3) if R is None else R, c, r, ring=ring, detail=detail)
    def dome(s, c, r, th, cut, mat, bone=None, k=.01, R=None, round=.02, detail=1): s._add(DOME, 0, mat, bone, k, np.eye(3) if R is None else R, c, (*r, th, cut, round), detail=detail)
    def box(s, c, half, mat, bone=None, k=0, R=None, r=.004, op=0, detail=1): s._add(BOX, op, mat, bone, k, np.eye(3) if R is None else R, c, (*half, r), detail=detail)
    def cyl(s, c, r, half, mat, bone=None, k=0, axis=(0, 0, 1), round=.002, sides=0, op=0, detail=1):
        R, _ = frame(V(0, 0, 0), np.array(axis, float)); s._add(CYL, op, mat, bone, k, R, c, (r, half, round, sides), detail=detail)
    def torus(s, c, r, th, mat, bone=None, k=0, axis=(0, 0, 1), op=0, detail=1): R, _ = frame(V(0, 0, 0), np.array(axis, float)); s._add(TORUS, op, mat, bone, k, R, c, (r, th), detail=detail)
    def prof(s, pts, half, mat, bone=None, k=0, r=.004, x=0, op=0, detail=1):
        """Side outline as (forward, up) pairs, given a half width across x."""
        i = len(s.poly) // 2
        for f, u in pts: s.poly += [-f, u]
        s._add(POLY, op, mat, bone, k, np.eye(3), (x, 0, 0), (half, r), detail=detail, poly=(i, len(pts)))

    def arrays(s):
        return (Prim * len(s.P))(*s.P), len(s.P), (Group * len(s.G))(*s.G), len(s.G), (Mat * len(s.M))(*s.M), len(s.M), max(1, len(s.bones)), (C.c_float * max(2, len(s.poly)))(*s.poly)

    def build(s, name, lo, hi, voxel, tris, size, sigma=.03, eps=None, quality=(84, 90, 82), fine_mesh=False, extra=None):
        import fast_simplification, xatlas
        from skimage.measure import marching_cubes
        LIB.tune(C.c_float(min(.012, voxel * 1.1)), C.c_float(min(.0022, voxel * .45))); t0 = time.time(); eps = eps or max(.0006, voxel * .18); A = s.arrays(); f = lambda a: a.ctypes.data_as(C.POINTER(C.c_float))
        lo, hi = np.array(lo, float), np.array(hi, float); n = np.ceil((hi - lo) / voxel).astype(int) + 1; g = np.empty((n[2], n[1], n[0]), np.float32)
        LIB.fill(*A, int(n[0]), int(n[1]), int(n[2]), F3(*lo), C.c_float(voxel), int(fine_mesh), f(g))
        v, fc, _, _ = marching_cubes(g, 0); v = (v[:, ::-1] * voxel + lo).astype(np.float32); fc = fc.astype(np.int32)
        big = len(fc); 
        if big > tris: v, fc = fast_simplification.simplify(v, fc, target_count=int(tris), agg=5)
        v = np.ascontiguousarray(v, np.float32); fc = np.ascontiguousarray(fc, np.int32); nb = max(1, len(s.bones))
        def settle(v):
            nn = np.zeros_like(v); w = np.zeros((len(v), nb), np.float32); LIB.settle(*A, len(v), f(v), f(nn), f(w), C.c_float(voxel * .5), C.c_float(sigma)); return nn, w
        nn, w = settle(v)
        fn = np.cross(v[fc[:, 1]] - v[fc[:, 0]], v[fc[:, 2]] - v[fc[:, 0]]); 
        if (fn * nn[fc].mean(1)).sum() < 0: fc = fc[:, ::-1].copy()
        t1 = time.time(); at = xatlas.Atlas(); at.add_mesh(v, fc.astype(np.uint32), nn); po = xatlas.PackOptions(); po.resolution = size; po.padding = 5; po.bilinear = True; co = xatlas.ChartOptions(); co.max_iterations = 2; at.generate(co, po)
        vm, idx, uv = at[0]; v, nn, w = v[vm].copy(), nn[vm].copy(), w[vm].copy(); idx = idx.astype(np.int32); uv = uv.astype(np.float32); v = np.ascontiguousarray(v); 
        # Tangents that match the unwrap.
        a, b, c = idx.T; e1, e2 = v[b] - v[a], v[c] - v[a]; d1, d2 = uv[b] - uv[a], uv[c] - uv[a]; det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]; r = np.where(np.abs(det) < 1e-12, 0, 1 / np.where(det == 0, 1, det))
        T = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r[:, None]; Bt = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r[:, None]; area = np.abs(det)[:, None]
        tt, bb = np.zeros_like(v), np.zeros_like(v)
        for q in (a, b, c): np.add.at(tt, q, T * area); np.add.at(bb, q, Bt * area)
        tt -= nn * (tt * nn).sum(1, keepdims=True); L = np.linalg.norm(tt, axis=1, keepdims=True); bad = L[:, 0] < 1e-9; tt[bad] = np.cross(nn[bad], [0.3, .9, .2]); tt /= np.linalg.norm(tt, axis=1, keepdims=True) + 1e-12
        sgn = np.where((np.cross(nn, tt) * bb).sum(1) < 0, -1., 1.); bt = np.cross(nn, tt) * sgn[:, None]
        attr = np.concatenate([v, nn, tt, bt], 1).astype(np.float32); out = np.zeros((size * size, 12), np.float32); hit = np.zeros(size * size, np.uint8); uvi = uv.copy(); uvi[:, 1] = 1 - uvi[:, 1]
        LIB.raster(size, len(idx), idx.ctypes.data_as(C.POINTER(C.c_int)), f(np.ascontiguousarray(uvi)), 12, f(np.ascontiguousarray(attr)), f(out), hit.ctypes.data_as(C.POINTER(C.c_ubyte)))
        on = np.flatnonzero(hit); m = len(on); P3 = np.ascontiguousarray(out[on, :3]); N3 = np.ascontiguousarray(out[on, 3:6]); T7 = np.ascontiguousarray(np.concatenate([out[on, 6:9], np.ones((m, 1), np.float32), out[on, 9:12]], 1), np.float32)
        col, nor, orm = np.zeros((m, 4), np.uint8), np.zeros((m, 3), np.uint8), np.zeros((m, 3), np.uint8); u8 = lambda a: a.ctypes.data_as(C.POINTER(C.c_ubyte)); t2 = time.time()
        LIB.bake(*A, m, f(P3), f(N3), f(T7), u8(col), u8(nor), u8(orm), C.c_float(eps))
        def image(px, ch, fill):
            im = np.empty((size * size, ch), np.uint8); im[:] = fill; im[on] = px; im = im.reshape(size, size, ch); have = (hit > 0).reshape(size, size).copy()
            for _ in range(6):  # Grow the edges so filtering never picks up the background.
                for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
                    sh = np.roll(have, d, ax) & ~have; im[sh] = np.roll(im, d, ax)[sh]; have |= sh
            return im
        cim = image(col, 4, (90, 80, 70, 0)); Image.fromarray(cim, 'RGBA').save(OUT + name + '_color.webp', quality=quality[0], method=5, exact=True)
        Image.fromarray(image(nor, 3, (128, 128, 255))).save(OUT + name + '_normal.webp', quality=quality[1], method=5); Image.fromarray(image(orm, 3, (255, 150, 0))).resize((size // 2, size // 2), Image.BOX).save(OUT + name + '_orm.webp', quality=quality[2], method=5)
        # Mesh file: a small header, then packed arrays.
        top = np.argsort(-w, 1)[:, :4]; ww = np.take_along_axis(w, top, 1) if nb >= 4 else np.pad(np.take_along_axis(w, top, 1), ((0, 0), (0, 4 - nb))); top = top if nb >= 4 else np.pad(top, ((0, 0), (0, 4 - nb))); ww[ww < .02] = 0; ww /= ww.sum(1, keepdims=True); ww = np.round(ww * 255).astype(int); ww[:, 0] += 255 - ww.sum(1)
        lo2, hi2 = v.min(0), v.max(0); q = np.round((v - lo2) / (hi2 - lo2) * 65535).astype('<u2')
        parts = {'position': (q, 3, 'u16'), 'normal': (np.round(nn * 127).astype('i1'), 3, 'i8'), 'tangent': (np.concatenate([np.round(tt * 127), sgn[:, None] * 127], 1).astype('i1'), 4, 'i8'), 'uv': (np.round(np.clip(uvi, 0, 1) * 65535).astype('<u2'), 2, 'u16')}
        if len(s.bones) > 1: parts['skinIndex'] = (top.astype('u1'), 4, 'u8'); parts['skinWeight'] = (ww.astype('u1'), 4, 'u8')
        parts['index'] = (idx.astype('<u4' if len(v) > 65535 else '<u2').ravel(), 1, 'u32' if len(v) > 65535 else 'u16')
        head = {'name': name, 'count': len(v), 'min': lo2.tolist(), 'max': hi2.tolist(), 'bones': [[b, p, list(h)] for b, p, h in s.bones], 'parts': [], **(extra or {})}; blob = b''
        for k, (arr, c, ty) in parts.items(): blob += b'\0' * (-len(blob) % 4); head['parts'].append([k, ty, c, len(blob), int(arr.size)]); blob += np.ascontiguousarray(arr).tobytes()
        h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4); open(OUT + name + '.bin', 'wb').write(np.uint32(len(h)).tobytes() + h + blob)
        print(f'{name}: {big} -> {len(idx)} tris, {len(v)} verts, texels {m / size / size:.0%}, mesh {t1 - t0:.0f}s unwrap {t2 - t1:.0f}s bake {time.time() - t2:.0f}s', flush=True)
