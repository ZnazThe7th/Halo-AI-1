"""Halo's 3D wallpapers. Every shape is made here from maths, so there is no third-party art to license.

  pip install bpy pillow numpy
  python wallpapers.py <name> <output.png> [size] [samples]
"""
import math, random, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

TAU = math.tau
rnd = random.Random(7)

# ---------- building blocks ----------

def mesh(name, verts, faces, mat, smooth=True, colors=None):
    m = bpy.data.meshes.new(name)
    m.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    if colors is not None:
        layer = m.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, c in enumerate(colors): layer.data[i].color = (*c, 1)
    m.update()
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    if mat: m.materials.append(mat)
    if smooth: m.polygons.foreach_set('use_smooth', [True] * len(m.polygons))
    return o

def material(name, color=(.8, .8, .8), metal=0., rough=.35, coat=0., sheen=0., emit=None, sss=0., vertex=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = .12
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Subsurface Weight'].default_value = sss
    if sss: b.inputs['Subsurface Radius'].default_value = (.5, .25, .15)
    if emit:
        b.inputs['Emission Color'].default_value = (*emit[:3], 1); b.inputs['Emission Strength'].default_value = emit[3]
    if vertex:
        a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
        m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color'])
    return m

def spline(points, n):
    """A smooth curve through the points, evenly spaced."""
    p = np.array(points, float); p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, 60, endpoint=False):
            a, b, c, d = p[i - 1:i + 3]
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    out = np.array(out + [p[-2]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(out, axis=0), axis=1))]
    return np.column_stack([np.interp(np.linspace(0, s[-1], n), s, out[:, k]) for k in range(out.shape[1])])

def unit(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)

def frames(path, side=None):
    """Direction, up and side at each point. With `side`, up stays in the plane across it."""
    t = unit(np.gradient(path, axis=0))
    if side is not None:
        u = unit(np.cross(np.array(side, float)[None], t)); return t, u, unit(np.cross(t, u))
    u = np.zeros_like(t); ref = np.array([0, 0, 1.]) if abs(t[0][2]) < .9 else np.array([1., 0, 0])
    u[0] = unit(np.cross(np.cross(t[0], ref), t[0]))
    for i in range(1, len(t)): u[i] = unit(u[i - 1] - np.dot(u[i - 1], t[i]) * t[i])
    return t, u, unit(np.cross(t, u))

def sweep(name, path, radius, mat, seg=16, flat=1., side=None):
    path = np.array(path); n = len(path); r = np.broadcast_to(np.array(radius, float), (n,))
    _, u, s = frames(path, side)
    a = np.linspace(0, TAU, seg, endpoint=False)
    v = (path[:, None] + r[:, None, None] * (np.cos(a)[None, :, None] * u[:, None] + flat * np.sin(a)[None, :, None] * s[:, None])).reshape(-1, 3)
    f = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(n - 1) for j in range(seg)]
    f += [tuple(range(seg))[::-1], tuple((n - 1) * seg + j for j in range(seg))]
    return mesh(name, v, f, mat)

def horn(points, r, mat, tip=.02, power=1., **k):
    p = spline(points, 40); t = np.linspace(0, 1, 40)
    return sweep('horn', p, r * (1 - t ** power) + tip, mat, 12, **k)

def grid(name, fn, nu, nv, mat, thick=0., closed=False, colors=None):
    U, V = np.linspace(0, 1, nu), np.linspace(0, 1, nv)
    v = [fn(u, w) for u in U for w in V]
    f = [(i * nv + j, i * nv + j + 1, (i + 1) * nv + j + 1, (i + 1) * nv + j) for i in range(nu - 1) for j in range(nv - 1)]
    o = mesh(name, v, f, mat, colors=[colors(u, w) for u in U for w in V] if colors else None)
    if thick:
        m = o.modifiers.new('s', 'SOLIDIFY'); m.thickness = thick; m.offset = 0
        b = o.modifiers.new('b', 'SUBSURF'); b.levels = b.render_levels = 1
    return o

def ball(at, size, mat=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, location=at, rotation=rot)
    o = bpy.context.object; o.scale = size
    if mat: o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o

def clay(parts, mat, voxel=.04, smooth=12):
    """Presses separate pieces into one soft body."""
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join(); o = bpy.context.object
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.use_smooth_shade = True
    s = o.modifiers.new('s', 'SMOOTH'); s.iterations = smooth; s.factor = .5
    o.data.materials.clear(); o.data.materials.append(mat)
    return o

def group(objects, matrix):
    e = bpy.data.objects.new('group', None); bpy.context.collection.objects.link(e)
    for o in objects: o.parent = e
    e.matrix_world = matrix
    return e

def new_objects(fn):
    before = set(bpy.data.objects); fn(); return [o for o in bpy.data.objects if o not in before]

def light(at, target, power, size, color):
    d = bpy.data.lights.new('l', 'AREA'); d.energy = power; d.size = size; d.color = color
    o = bpy.data.objects.new('l', d); bpy.context.collection.objects.link(o)
    o.location = at; o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()

# ---------- the designs: x is right, z is up, and the camera looks along y ----------

def dragon():
    red = material('scales', (.52, .028, .02), .55, .28, coat=.6)
    gold = material('gold', (.95, .5, .12), 1, .24)
    skin = material('skin', (.4, .02, .015), .3, .35, coat=.5)
    bone = material('bone', (.9, .72, .42), .25, .3, coat=.4)
    eye = material('eye', (1, .6, .1), 0, .1, emit=(1, .45, .05, 3))
    dark = material('dark', (.02, .002, .002), 0, .4)
    N = 620
    path = spline([(-4.9, .3, -2.3), (-4.0, .0, -3.5), (-2.0, -.4, -4.1), (.8, .2, -3.7), (3.2, .5, -2.9), (4.0, .0, -1.2), (2.3, -.6, .0), (-.4, .1, -.3), (-3.0, .5, .1), (-4.0, .0, 1.9), (-2.7, -.5, 3.5), (-.6, -.7, 3.6), (.75, -1.1, 2.75)], N)
    s = np.linspace(0, 1, N)
    r = .06 + .80 * np.sin(np.clip(s * 1.25, 0, 1) * math.pi / 2) ** 1.15
    r *= np.interp(s, [0, .82, 1], [1, 1, .74])
    T, U, W = frames(path, side=(0, 1, 0))
    sweep('body', path, r * .97, skin, 40, side=(0, 1, 0))
    # Overlapping scales
    verts, faces = [], []
    shape = [(-.55, 0, .0), (-.25, .42, .02), (.25, .5, .05), (.8, .26, .08), (1.12, 0, .085), (.8, -.26, .08), (.25, -.5, .05), (-.25, -.42, .02), (.25, 0, .15)]
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    at, row = .25, 0
    while at < length[-1] - .1:
        i = int(np.searchsorted(length, at)); rad = r[i]
        around = 20
        for k in range(around):
            a = (k + .5 * (row % 2)) / around * TAU
            if abs((a - math.pi + math.pi) % TAU - math.pi) < .62: continue  # the belly has plates
            n = math.cos(a) * U[i] + math.sin(a) * W[i]
            side = np.cross(n, T[i]); w = rad * TAU / around * 1.16
            base = len(verts)
            for x, y, z in shape: verts.append(path[i] + n * (rad * .965 + z * w * 1.5) - T[i] * x * w * 1.05 + side * y * w)
            faces += [(base + j, base + (j + 1) % 8, base + 8) for j in range(8)]
        at += max(.045, rad * TAU / around * .78); row += 1
    mesh('scale', verts, faces, red)
    # Belly plates and the crest along the back
    at = .4
    while at < length[-1] - .05:
        i = int(np.searchsorted(length, at)); rad = r[i]; w = rad * .30
        def plate(u, v, i=i, rad=rad, w=w):
            a = (v - .5) * 1.5
            return path[i] + (math.cos(a) * U[i] + math.sin(a) * W[i]) * rad * (1.0 + .05 * math.sin(u * math.pi)) + T[i] * (u - .5) * w * 1.15
        grid('plate', plate, 5, 14, gold, .03 * rad)
        at += w
    at = .5
    while at < length[-1] - .25:
        i = int(np.searchsorted(length, at)); rad = r[i]; h = rad * (.72 + .1 * math.sin(at * 9))
        p = path[i] - U[i] * rad * .9
        horn([p, p - U[i] * h * .6 - T[i] * h * .25, p - U[i] * h * 1.0 - T[i] * h * .95], rad * .21, gold, .004, .8, flat=.45, side=(0, 1, 0))
        at += rad * .36
    # The flame at the end of the tail
    for k in range(9):
        a = (k - 4) * .26; d = -T[0] * math.cos(a) + U[0] * math.sin(a); q = np.array([0, (k % 3 - 1) * .14, 0]); l = 1.25 - abs(k - 4) * .12
        horn([path[6], path[0] + d * l * .5 + q, path[0] + d * l + U[0] * .3 * math.sin(a * 2 + 1) + q * 2], .13, gold, .004, flat=.5)
    # Legs
    def leg(i, out, bend, scale=1.):
        p0 = path[i] + W[i] * out * r[i] * .55 + U[i] * r[i] * .35
        k1 = p0 + np.array([bend[0], -.55, bend[1]]) * scale; k2 = k1 + np.array([bend[2], -.25, bend[3]]) * scale
        sweep('leg', spline([p0, (p0 + k1) / 2 + np.array([0, -.1, .1]), k1, k2], 40), np.linspace(.42, .17, 40) * scale, red, 20)
        ball(k2, (.24 * scale, .24 * scale, .2 * scale), red)
        d = unit(k2 - k1)
        for j in range(4):
            a = (j - 1.5) * .62; c, s_ = math.cos(a), math.sin(a)
            v = np.array([d[0] * c - d[2] * s_, -.25, d[0] * s_ + d[2] * c]) if j < 3.5 else d
            sweep('toe', spline([k2, k2 + v * .26 * scale, k2 + v * .46 * scale + np.array([0, -.06, -.02])], 14), np.linspace(.1, .075, 14) * scale, red, 10)
            e = k2 + v * .46 * scale + np.array([0, -.06, -.02])
            horn([e, e + v * .2 * scale + np.array([0, -.1, 0]), e + v * .32 * scale + np.array([0, -.04, -.14])], .07 * scale, bone, .004)
        for j in range(4):
            q = k1 + np.array([0, .05, .05]); horn([q, q + np.array([-.3 - j * .05, .1, .2 - j * .17]) * scale, q + np.array([-.62 - j * .03, .15, .42 - j * .25]) * scale], .07, gold, .004, flat=.5)
    leg(int(N * .30), -1, (-.1, -.75, .75, -.35)); leg(int(N * .52), -1, (.35, -.85, .65, -.25)); leg(int(N * .80), -1, (-.55, -.6, -.75, -.25), 1.0)
    # The head, built facing right and then turned towards the viewer
    def head():
        clay([ball((0, 0, 0), (.72, .56, .54)), ball((-.35, 0, -.05), (.6, .5, .5)), ball((.85, 0, .0), (.75, .36, .27)), ball((1.45, 0, .07), (.3, .34, .22)),
              ball((1.55, .2, .2), (.17, .13, .13)), ball((1.55, -.2, .2), (.17, .13, .13)), ball((.42, .36, .36), (.5, .15, .15), rot=(0, .25, -.2)), ball((.42, -.36, .36), (.5, .15, .15), rot=(0, .25, .2)),
              ball((.0, .42, -.18), (.4, .2, .28)), ball((.0, -.42, -.18), (.4, .2, .28)), ball((.95, 0, .22), (.6, .09, .1))], red, .035, 6)
        clay([ball((.55, 0, -.62), (.82, .29, .12), rot=(0, .32, 0)), ball((1.12, 0, -.80), (.24, .25, .13), rot=(0, .2, 0)), ball((-.05, 0, -.36), (.42, .4, .26))], red, .035, 6)
        ball((.55, 0, -.36), (.66, .24, .18), dark, (0, .18, 0))
        sweep('tongue', spline([(.1, 0, -.44), (.8, 0, -.56), (1.35, 0, -.55), (1.75, 0, -.35)], 30), np.linspace(.13, .03, 30), material('tongue', (.8, .1, .08), 0, .3, coat=.5), 12, flat=1.3)
        for y in (-1, 1):
            ball((.52, .37 * y, .2), (.15, .1, .13), eye); ball((.56, .455 * y, .2), (.035, .02, .11), dark)
            ball((1.66, .21 * y, .19), (.06, .06, .05), dark)
            for k in range(6): horn([(1.55 - k * .2, .25 * y, -.12), (1.55 - k * .2, .27 * y, -.28 - (.16 if k == 0 else 0))], .052 if k else .075, bone, .004)
            for k in range(5): horn([(1.2 - k * .17, .2 * y, -.70 + k * .06), (1.21 - k * .17, .22 * y, -.53 + k * .06 + (.1 if k == 0 else 0))], .045 if k else .065, bone, .004)
            horn([(-.15, .27 * y, .42), (-.75, .42 * y, .95), (-1.5, .55 * y, 1.15), (-2.15, .5 * y, 1.6)], .15, bone, .01, 1.3)
            horn([(-.95, .46 * y, 1.02), (-1.15, .6 * y, 1.4), (-1.1, .62 * y, 1.8)], .085, bone, .006)
            horn([(-.35, .5 * y, .15), (-.75, .8 * y, .3), (-1.15, .86 * y, .18)], .15, red, .01, flat=.4)
            sweep('whisker', spline([(1.5, .3 * y, .02), (1.9, .65 * y, -.15), (1.95, .85 * y, -.75), (1.5, .95 * y, -1.3), (1.6, 1.0 * y, -1.9), (2.15, .95 * y, -2.15)], 90), np.linspace(.06, .008, 90), gold, 10)
            for k in range(11):  # the mane
                a = -1.15 + k * .25; l = 1.15 + .35 * math.sin(k * 2.1)
                o = (-.45, .42 * y, .05 + .32 * math.sin(a + .3)); w = .25 * math.sin(k * 1.7)
                horn([o, (o[0] - l * .55 * math.cos(a), o[1] + .22 * y, o[2] + l * .55 * math.sin(a) + .08), (o[0] - l * math.cos(a), o[1] + (.2 + w * .3) * y, o[2] + l * math.sin(a) + w)], .12, gold, .004, 1.1, flat=.5)
        for k in range(7):  # the beard
            x = 1.15 - k * .18; horn([(x, 0, -.9 + k * .07), (x - .12, .1 * (k % 3 - 1), -1.2 + k * .05), (x - .36, .1 * (k % 3 - 1), -1.5 + .06 * k)], .075, gold, .004, flat=.6)
    parts = new_objects(head)
    group(parts, Matrix.Translation(Vector(path[-1] + T[-1] * .25)) @ Matrix.Rotation(-.55, 4, 'Z') @ Matrix.Rotation(.22, 4, 'Y') @ Matrix.Scale(1.28, 4))
    # The pearl it guards
    ball((3.35, -.8, 1.2), (.46, .46, .46), material('pearl', (1, .78, .45), .1, .12, coat=1, emit=(1, .5, .15, .5)))
    return dict(size=12.4, at=(-.55, 0, -.1))

def lotus():
    pink = material('petal', vertex=True, rough=.42, sss=.25, coat=.15)
    gold = material('gold', (1, .62, .14), .7, .3)
    def petal(angle, tilt, l, w, curl, tone):
        def f(u, v):
            x = (v - .5) * 2; half = w * (math.sin(min(u, 1) ** .72 * math.pi) ** .8) * (1 - .10 * u) + .05 * (1 - u)
            y = u * l; cup = x * x * .34 * w * math.sin(u * math.pi * .8 + .25)
            z = cup + curl * u ** 2.2 * l * .28 + .04 * (1 - abs(x)) * math.sin(u * math.pi)
            px, py, pz = x * half, y * math.cos(tilt) - z * math.sin(tilt), y * math.sin(tilt) + z * math.cos(tilt)
            py += .16
            return (px * math.cos(angle) - py * math.sin(angle), px * math.sin(angle) + py * math.cos(angle), pz)
        def c(u, v):
            k = u ** 1.4; x = abs(v - .5) * 2; vein = .92 + .08 * math.cos((v - .5) * 44) * (1 - u)
            base, tip = np.array((1, .80, .62)), np.array((.93, .16, .36)) * tone
            return tuple((base * (1 - k) + tip * k) * vein * (1 - .12 * x))
        grid('petal', f, 26, 15, pink, .028, colors=c)
    for n, tilt, l, w, curl, tone in [(9, .10, 2.9, .78, .55, .8), (10, .42, 2.85, .8, .3, .9), (9, .78, 2.6, .76, .05, 1.0), (8, 1.08, 2.2, .66, -.22, 1.08), (6, 1.32, 1.65, .5, -.35, 1.15)]:
        for k in range(n): petal((k + .5 * (n % 2) + rnd.uniform(-.06, .06)) / n * TAU + l, tilt + rnd.uniform(-.04, .04), l * rnd.uniform(.96, 1.04), w, curl, tone)
    ball((0, 0, .5), (.42, .42, .36), gold)
    for k in range(60):
        a = k * 2.4; q = .44 + .12 * (k % 3); horn([(q * .8 * math.cos(a), q * .8 * math.sin(a), .35), (q * 1.1 * math.cos(a), q * 1.1 * math.sin(a), .8), (q * 1.05 * math.cos(a), q * 1.05 * math.sin(a), 1.12)], .03, gold, .03)
    return dict(size=6.8, at=(0, 0, .75), pitch=.72)

def whale():
    skin = material('skin', vertex=True, rough=.34, coat=.55)
    def color(p, belly): return tuple(np.array((.03, .17, .36)) * (1 - belly) + np.array((.62, .80, .88)) * belly)
    path = spline([(-4.5, 0, 1.55), (-3.4, 0, .55), (-1.6, 0, -.1), (.6, 0, .05), (2.5, 0, .5), (3.75, 0, .95)], 160)
    s = np.linspace(0, 1, 160)
    r = np.interp(s, [0, .08, .22, .42, .62, .8, .92, .975, 1], [.14, .2, .52, 1.05, 1.32, 1.2, .82, .45, .05]); k = np.hanning(15); r = np.convolve(np.pad(r, 7, 'edge'), k / k.sum(), 'valid'); r[-1] = .03
    T, U, W = frames(path, side=(0, 1, 0)); seg = 96
    v, c = [], []
    for i in range(160):
        for j in range(seg):
            a = j / seg * TAU; down = math.cos(a); b = 1 / (1 + math.exp(-(down - .32 - .25 * (1 - s[i])) * 14)) * min(1, max(0, (s[i] - .2) * 4))
            groove = .022 * b * (1 if s[i] > .48 else max(0, (s[i] - .38) * 10)) * math.cos(a * 46)
            v.append(path[i] + (down * U[i] * (1.0 if down < 0 else .92) + .94 * math.sin(a) * W[i]) * (r[i] * (1 + groove))); c.append(color(None, b * (1 - .35 * (groove < -.006))))
    f = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(159) for j in range(seg)]
    mesh('body', v, f + [tuple(range(seg)), tuple(159 * seg + j for j in range(seg))], skin, colors=c)
    def fin(origin, d, back, l, w, droop):
        d, back = unit(np.array(d, float)), unit(np.array(back, float)); n = np.cross(d, back)
        def g(u, v):
            ch = w * (1 - u ** 1.6) ** .7 * (.62 + .5 * math.sin(u * math.pi * .7)); x = v
            return np.array(origin) + d * l * u + back * (ch * (x - .35) + .55 * l * u ** 2) + n * (math.sin(x * math.pi) * .10 * w * (1 - u) + droop * u * u)
        grid('fin', g, 22, 11, skin, .09, colors=lambda u, v: color(None, .05 + .25 * u))
    p = path[104]
    fin(p + np.array([.1, -.95, -.45]), (-.25, -.75, -.75), (-1, 0, .1), 2.3, .95, .15)
    fin(p + np.array([.1, .95, -.45]), (-.25, .75, -.75), (-1, 0, .1), 2.3, .95, .15)
    fin(path[52] - U[52] * .48, (-.5, 0, 1), (-1, 0, -.2), .62, .7, 0)
    for y in (-1, 1): fin(path[2] + np.array([.12, 0, 0]), (-.35, 1 * y, .22), (-1, 0, .6), 1.75, .95, .25 * y)
    for y in (-1, 1):
        ball((2.72, -1.0 * y, .33), (.085, .05, .085), material('eye', (.005, .005, .01), 0, .05, coat=1)); ball((2.74, -1.045 * y, .36), (.02, .012, .02), material('glint', (1, 1, 1), emit=(1, 1, 1, 3)))
    glass = material('bubble', (.75, .92, 1), 0, .03, coat=1); glass.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value = .9
    for k in range(26):
        q = rnd.uniform(.05, .2) * (1.3 if k % 7 == 0 else 1); ball((rnd.uniform(-4.2, 4.4), rnd.uniform(-1.4, .6), rnd.choice([-1, 1]) * rnd.uniform(1.9, 4.2)), (q, q, q), glass)
    return dict(size=11.6, at=(-.75, 0, .35), yaw=.42, pitch=.1)

def bar(size, at, mat, bevel=.09, seg=5):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; o.data.materials.append(mat); bpy.ops.object.shade_smooth()
    return o

def cross_shape(w, top, arm, foot, flare=0.):
    h = w / 2; f = h + flare
    return [(-h, h), (-h, top * .5), (-f, top), (f, top), (h, top * .5), (h, h), (arm * .5, h), (arm, f), (arm, -f), (arm * .5, -h), (h, -h), (h, -foot * .6), (f, -foot), (-f, -foot), (-h, -foot * .6), (-h, -h), (-arm * .5, -h), (-arm, -f), (-arm, f), (-arm * .5, h)]

def slab(outline, depth, y, mat, bevel):
    n = len(outline); v = [(x, y - depth / 2, z) for x, z in outline] + [(x, y + depth / 2, z) for x, z in outline]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    o = mesh('slab', v, f, mat, smooth=False); bpy.context.view_layer.objects.active = o
    b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 4; b.limit_method = 'ANGLE'
    o.modifiers.new('w', 'WEIGHTED_NORMAL'); o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    return o

def ring(at, big, small, mat):
    bpy.ops.mesh.primitive_torus_add(major_radius=big, minor_radius=small, major_segments=120, minor_segments=24, location=at, rotation=(math.pi / 2, 0, 0))
    o = bpy.context.object; o.data.materials.append(mat); bpy.ops.object.shade_smooth(); return o

def braid(a, b, y, mat, width=.15, pitch=.55, thick=.045, strands=2):
    (x0, z0), (x1, z1) = a, b; L = math.hypot(x1 - x0, z1 - z0); turns = max(1, round(L / pitch)); n = int(L * 40); t = np.linspace(0, 1, n)
    for k in range(strands):
        w = t * turns * math.pi + k * TAU / strands; off = width * np.sin(w); out = -.04 * np.cos(w * (1 if strands == 2 else 2))
        sweep('braid', np.column_stack([x0 + (x1 - x0) * t + off * (z1 - z0) / L, y + out, z0 + (z1 - z0) * t + off * (x1 - x0) / L]), thick, mat, 10)

def cross():
    gold = material('gold', (1, .58, .18), 1, .2); deep = material('deep', (.32, .035, .03), .2, .3, coat=.8)
    slab(cross_shape(1.15, 2.9, 2.35, 4.3, .22), .62, 0, gold, .11)
    slab(cross_shape(.66, 2.62, 2.07, 4.02, .17), .2, -.27, deep, .05)
    ring((0, -.42, 0), .62, .1, gold)
    ball((0, -.42, 0), (.42, .22, .42), material('stone', (.9, .2, .05), .1, .05, coat=1, emit=(1, .25, .05, .6)))
    for x, z in [(0, 2.2), (1.65, 0), (-1.65, 0), (0, -3.5)]: ball((x, -.38, z), (.17, .13, .17), gold)
    for a, b in (((0, .8), (0, 2.0)), ((0, -.8), (0, -3.25)), ((.8, 0), (1.45, 0)), ((-.8, 0), (-1.45, 0))): braid(a, b, -.385, gold)
    return dict(size=9.0, at=(0, 0, -.7), yaw=.42, pitch=.08)

def celtic():
    silver = material('silver', (.86, .9, .92), 1, .2); green = material('green', (.01, .17, .10), .15, .25, coat=.9); dark = material('dark', (.006, .05, .035), .3, .4)
    slab(cross_shape(1.0, 2.9, 2.3, 4.2, .18), .6, 0, silver, .08); slab(cross_shape(.74, 2.76, 2.16, 4.06, .16), .2, -.25, green, .04)
    for big, small, y in ((1.78, .1, -.12), (1.22, .1, -.12)): ring((0, y, 0), big, small, silver)
    n = 180
    grid('disc', lambda u, v: ((1.25 + .5 * v) * math.cos(u * TAU), -.06, (1.25 + .5 * v) * math.sin(u * TAU)), n, 4, green, .28)
    for q in range(4):  # the knot around the ring, between the arms
        a = np.linspace(q * TAU / 4 + .46, (q + 1) * TAU / 4 - .46, 70)
        for k in range(2):
            w = np.linspace(0, 3 * math.pi, 70) + k * math.pi; r = 1.5 + .13 * np.sin(w)
            sweep('knot', np.column_stack([r * np.cos(a), -.27 - .04 * np.cos(w), r * np.sin(a)]), .045, silver, 10)
    for a, b in (((0, .62), (0, 2.6)), ((0, -.62), (0, -3.9)), ((.62, 0), (2.0, 0)), ((-.62, 0), (-2.0, 0))): braid(a, b, -.40, silver, .2, .42, .05, 3)
    ring((0, -.38, 0), .5, .075, silver); ball((0, -.36, 0), (.38, .24, .38), material('stone', (.02, .5, .3), 0, .05, coat=1, emit=(.02, .8, .4, .35)))
    return dict(size=9.0, at=(0, 0, -.65), yaw=-.40, pitch=.06)

def rose():
    red = material('petal', vertex=True, rough=.5, sss=.12, sheen=.5); green = material('leaf', (.03, .16, .05), 0, .4, coat=.3)
    count = 34
    for k in range(count):
        t = k / (count - 1); phi = k * 2.39996; span = .95 + .25 * t; h = 1.55 + .55 * t - .5 * t * t; open_ = t ** 1.5
        def f(u, v, t=t, phi=phi, span=span, h=h, open_=open_):
            x = (v - .5) * 2; top = 1 - .16 * abs(x) ** 3 - .05 * math.sin(x * 5 + phi); q = u * top
            r = .10 + .15 * t + (.20 + .95 * t) * math.sin(q * math.pi / 2) ** .8 + open_ * 1.05 * q ** 2.6
            z = h * (q - open_ * .34 * q ** 3.2) + .25 * (1 - t) - .05
            lip = max(0, q - .78) / .22; r += lip ** 2 * (.06 + .26 * t); z -= lip ** 2 * (.02 + .16 * t)
            a = phi + x * span * math.sin(math.pi * min(1, .16 + u * .62)) * (1 - .18 * t)
            return (r * math.cos(a), r * math.sin(a), z)
        def c(u, v, t=t): g = .45 + .55 * u; return (.62 * g * (1 - .2 * t) + .06, .012 * g, .045 * g)
        grid('petal', f, 24, 19, red, .03, colors=c)
    for k in range(5):
        a = k / 5 * TAU + .3
        def sepal(u, v, a=a):
            w = .34 * math.sin(math.pi * min(1, u * .9 + .1)) * (v - .5) * 2; r = .25 + 1.35 * u; z = -.02 - .35 * u + .5 * u * u - .1 * (v - .5) ** 2
            return (r * math.cos(a) - w * math.sin(a), r * math.sin(a) + w * math.cos(a), z)
        grid('sepal', sepal, 16, 7, green, .03)
    for a, l in ((-.5, 2.5), (2.6, 2.6), (4.3, 2.3)):
        def leaf(u, v, a=a, l=l):
            x = (v - .5) * 2; w = l * .30 * math.sin(math.pi * u ** .8) ** .9 * x; r = .7 + l * u; z = -.55 + .25 * math.sin(u * 2.6) + .18 * abs(x) * math.sin(u * math.pi) + .02 * math.cos(u * 46 - abs(x) * 9) * (1 - u)
            return (r * math.cos(a) - w * math.sin(a), r * math.sin(a) + w * math.cos(a), z)
        grid('leaf', leaf, 46, 17, green, .03)
    return dict(size=7.0, at=(.1, 0, .5), pitch=.88)

def blossom():
    bark = material('bark', (.30, .14, .08), 0, .5, coat=.3); pink = material('petal', vertex=True, rough=.45, sss=.25); gold = material('gold', (1, .6, .15), .5, .35); bud = material('bud', (.8, .18, .32), 0, .4, coat=.3)
    main = spline([(-5.4, .3, -3.4), (-3.3, 0, -2.3), (-1.6, .25, -1.5), (.2, 0, -.1), (1.9, .2, .6), (3.4, 0, 2.1), (4.7, .1, 2.9)], 200)
    bumps = 1 + .10 * np.sin(np.linspace(0, 70, 200)) * np.sin(np.linspace(0, 23, 200)); sweep('branch', main, np.linspace(.34, .07, 200) * bumps, bark, 18)
    twigs = [spline(p, 70) for p in ([main[62], (-2.5, -.3, .3), (-2.9, -.2, 1.7), (-2.4, -.3, 3.1)], [main[104], (1.1, -.3, -1.5), (2.5, -.4, -2.1), (3.6, -.3, -3.2)], [main[130], (.9, -.2, 1.9), (1.1, -.3, 3.3)], [main[84], (-.9, .1, .8), (-.5, 0, 2.0)])]
    for w in twigs: sweep('twig', w, np.linspace(.15, .04, 70) * (1 + .12 * np.sin(np.linspace(0, 40, 70))), bark, 12)
    def flower(at, face, size):
        face = unit(np.array(face, float)); up = unit(np.cross(face, (.3, .2, 1))); side = np.cross(face, up); turn = rnd.uniform(0, 1.3)
        def put(x, y, z): return np.array(at) + size * (x * up + y * side + z * face)
        for k in range(5):
            a = turn + k * TAU / 5; lift = rnd.uniform(.18, .34)
            def f(u, v, a=a, lift=lift):
                x = (v - .5) * 2; l = .98 * u * (1 - .10 * math.exp(-(x * 5) ** 2) * u ** 6 + .03 * math.cos(x * 9) * u); w = .56 * math.sin(math.pi * min(1, .06 + u * .80)) ** .8 * x
                z = lift * u * u + .16 * x * x * math.sin(u * math.pi) + .10 * u
                return put(l * math.cos(a) - w * math.sin(a), l * math.sin(a) + w * math.cos(a), z)
            grid('petal', f, 15, 11, pink, .02 * size, colors=lambda u, v: tuple(np.array((.86, .16, .32)) * (1 - min(1, u * 1.5)) + np.array((1, .66, .74)) * min(1, u * 1.5)))
        for k in range(13):
            a = k * 2.4; r = .12 + .17 * (k % 3) / 2; p, q = put(.03 * math.cos(a), .03 * math.sin(a), .05), put(r * math.cos(a), r * math.sin(a), .42)
            sweep('stamen', [p, (p + q) / 2, q], .010 * size, pink, 6); ball(q, (.035 * size,) * 3, gold)
    spots = [(main[30], .9), (main[88], 1.0), (main[122], 1.1), (main[160], 1.0), (main[194], .85)] + [(w[i], z) for w, a in zip(twigs, ((36, .95, 67, .9), (34, .9, 66, 1.0), (30, .8, 67, .9), (66, .95, 40, .55))) for i, z in ((a[0], a[1]), (a[2], a[3]))]
    for p, z in spots: flower(p + np.array([rnd.uniform(-.12, .12), -.38, rnd.uniform(-.1, .2)]), (rnd.uniform(-.55, .55), -1, rnd.uniform(-.25, .6)), z)
    for w in [main] + twigs:
        for i in range(12, len(w) - 2, 23):
            d = np.array([rnd.uniform(-.5, .5), -.3, rnd.uniform(.1, .5)]); sweep('stalk', [w[i], w[i] + d * .5, w[i] + d], .018, bark, 6); ball(w[i] + d, (.11, .11, .15), bud)
    return dict(size=12.4, at=(-.1, 0, -.1))

def butterfly():
    wing = material('wing', vertex=True, metal=.45, rough=.3, coat=.6); body = material('body', (.02, .02, .03), .2, .45, sheen=.6)
    def half(sgn):
        def make(reach, lo, hi, root, lift, spots):
            def shape(v): return float(np.interp(v, np.linspace(0, 1, len(reach)), reach))
            def f(u, v):
                a = lo + (hi - lo) * v; r = shape(v) * u * (1 + .018 * math.cos(v * 46) * u ** 8); x, z = root[0] + r * math.cos(a), root[1] + r * math.sin(a)
                return (sgn * x * math.cos(lift), -x * math.sin(lift) + .06 * math.sin(u * 3) + .035 * math.cos(v * 32) * u * (1 - u), z)
            def c(u, v):
                edge = 1 / (1 + math.exp(-(u - .80 - .05 * math.cos(v * 46)) * 38)); vein = max(0, math.cos(v * 32)) ** 30 * .75; root_ = max(0, 1 - u * 5)
                col = np.array((.0, .16 + .22 * u, .72 + .2 * u)) * (1 - max(edge, vein, root_)) + np.array((.006, .008, .02)) * max(edge, vein, root_)
                if spots and .86 < u < .93 and math.cos(v * 46) > .55: col = np.array((.85, .93, 1))
                return tuple(col)
            grid('wing', f, 90, 110, wing, .02, colors=c)
        make([1.2, 2.3, 3.0, 3.45, 3.95, 4.2, 3.6, 1.5], -.18, 1.16, (.12, .55), .42, True)
        make([1.5, 2.5, 2.95, 2.75, 2.5, 2.1, 1.3], -1.52, .14, (.1, .25), .34, True)
        sweep('feeler', spline([(.08 * sgn, -.15, 1.35), (.35 * sgn, -.35, 2.0), (.85 * sgn, -.45, 2.65)], 40), .022, body, 8); ball((.87 * sgn, -.45, 2.69), (.06, .06, .08), body)
    half(1); half(-1)
    ball((0, -.08, .55), (.24, .25, .52), body); ball((0, -.12, 1.2), (.2, .2, .2), body); ball((0, -.02, -.65), (.17, .17, .98), body)
    for sgn in (1, -1): ball((.13 * sgn, -.24, 1.26), (.08, .08, .09), material('eye', (.05, .01, .01), .2, .1, coat=1))
    return dict(size=8.4, at=(0, 0, .55), yaw=.34, pitch=.30, roll=-.32)

def fox():
    fur = material('fur', vertex=True, rough=.55, sheen=.35, coat=.08); black = material('black', (.008, .006, .006), 0, .18, coat=1); glint = material('glint', (1, 1, 1), emit=(1, 1, 1, 3))
    def cone(at, size, rot):
        bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=1, radius2=.10, depth=2, location=at, rotation=rot); o = bpy.context.object; o.scale = size; return o
    o = clay([ball((0, .45, .78), (.92, 1.0, .82)), ball((0, .12, 1.65), (.66, .62, 1.15), rot=(.16, 0, 0)), ball((0, -.18, 2.1), (.56, .5, .75)), ball((0, -.24, 2.8), (.60, .56, .62)), ball((0, -.48, 2.62), (.46, .30, .52)),
        ball((0, -.45, 3.68), (.84, .68, .64)), ball((.48, -.55, 3.44), (.44, .36, .30)), ball((-.48, -.55, 3.44), (.44, .36, .30)), ball((0, -1.02, 3.42), (.28, .5, .21)), ball((0, -.85, 3.55), (.34, .45, .26)),
        cone((.55, -.32, 4.45), (.33, .17, .5), (0, .26, 0)), cone((-.55, -.32, 4.45), (.33, .17, .5), (0, -.26, 0)),
        ball((.3, -.5, .95), (.2, .22, .95)), ball((-.3, -.5, .95), (.2, .22, .95)), ball((.3, -.72, .13), (.23, .33, .15)), ball((-.3, -.72, .13), (.23, .33, .15)),
        ball((.78, -.1, .58), (.38, .68, .56)), ball((-.78, -.1, .58), (.38, .68, .56)), ball((.86, -.62, .13), (.25, .42, .15)), ball((-.86, -.62, .13), (.25, .42, .15))], fur, .035, 14)
    tail = spline([(.3, 1.1, .5), (1.3, 1.15, .42), (2.05, .45, .55), (2.1, -.55, .62), (1.55, -1.2, .62), (1.0, -1.45, .72)], 120); t = np.linspace(0, 1, 120)
    tail_o = sweep('tail', tail, .10 + .46 * np.sin(np.clip(t * 1.02, 0, 1) ** .85 * math.pi) ** .75, fur, 40)
    orange, white, soot = np.array((.80, .20, .025)), np.array((.93, .86, .78)), np.array((.035, .018, .015))
    blend = lambda x: 1 / (1 + math.exp(-x))
    def paint(obj, rule):
        dg = bpy.context.evaluated_depsgraph_get(); m = bpy.data.meshes.new_from_object(obj.evaluated_get(dg)); obj.modifiers.clear(); obj.data = m
        layer = m.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, v in enumerate(m.vertices): layer.data[i].color = (*rule(*(obj.matrix_world @ v.co)), 1)
    def coat(x, y, z):
        chest = blend((.40 - abs(x) - .25 * abs(z - 2.2)) * 16) * blend((-y - .2) * 14) * (1 if 1.2 < z < 3.1 else 0) * blend((z - 1.45) * 9)
        face = blend((.16 + .55 * abs(x) + (.0 if y < -.9 else -.1) - (z - 3.28)) * 15) * blend((z - 2.95) * 12) * blend((-y - .48) * 10)
        black_ = max(blend((.62 - z) * 7) * (1 if abs(x) < .56 and y < -.25 else 0), blend((z - 4.72) * 9), blend((.2 - z) * 14) * (1 if y < -.2 else 0))
        w = min(1, max(chest, face)); c = orange * (1 - w) + white * w; return tuple(c * (1 - black_) + soot * black_)
    paint(o, coat)
    def brush(x, y, z): k = int(np.argmin(np.sum((tail - np.array((x, y, z))) ** 2, axis=1))) / 120; w = blend((k - .70 + .03 * math.sin(math.atan2(z - .6, x) * 7)) * 30); return tuple(orange * (1 - w) + white * w)
    paint(tail_o, brush)
    ball((0, -1.5, 3.50), (.13, .10, .09), black)
    for s in (1, -1):
        ball((.36 * s, -1.03, 3.72), (.105, .07, .13), black, rot=(0, .2 * s, 0)); ball((.335 * s, -1.095, 3.775), (.03, .02, .035), glint)
        ear = cone((.55 * s, -.43, 4.42), (.19, .10, .36), (0, .26 * s, 0)); ear.data.materials.append(material('inner', (.75, .42, .35), 0, .6)); bpy.ops.object.shade_smooth()
        for k in range(3): sweep('whisker', spline([(.2 * s, -1.22, 3.38 - k * .04), (.55 * s, -1.3, 3.42 - k * .1), (.92 * s, -1.2, 3.42 - k * .17)], 20), np.linspace(.010, .003, 20), black, 6)
    return dict(size=7.4, at=(.42, 0, 2.3), yaw=-.42, pitch=.10)

def waves():
    tones = [(.95, .22, .02), (.75, .08, .02), (1, .42, .06), (.35, .03, .05), (.9, .3, .1)]
    for k in range(30):
        q = k / 29; m = material(f'w{k}', tones[k % 5], .35, .24, coat=.8)
        def f(u, v, q=q):
            x = (u - .5) * 17; y = (q - .5) * 5.5
            z = 1.9 * math.sin(x * .42 + q * 2.6) + .7 * math.sin(x * .9 - q * 4.1) + (q - .5) * 5.4; tw = .9 * math.sin(x * .5 + q * 5)
            return (x, y + (v - .5) * .5 * math.cos(tw), z + (v - .5) * .5 * math.sin(tw))
        grid('ribbon', f, 360, 7, m, .03)
    return dict(size=11, at=(0, 0, 0), pitch=.18, yaw=.15)

# ---------- camera, light and rendering ----------

LIGHTS = {  # key, rim, fill colours
    'dragon': ((1, .82, .62), (1, .35, .12), (.45, .35, .8)), 'cross': ((1, .88, .7), (1, .45, .15), (.4, .45, .9)),
    'lotus': ((1, .92, .85), (.75, .5, 1), (1, .5, .55)), 'rose': ((1, .88, .82), (1, .35, .45), (.6, .4, 1)), 'blossom': ((1, .93, .9), (1, .55, .75), (.6, .55, 1)),
    'butterfly': ((.9, .96, 1), (.45, .7, 1), (.6, .35, 1)), 'fox': ((1, .9, .76), (1, .5, .2), (.45, .45, 1)), 'celtic': ((.92, 1, .96), (.5, 1, .8), (.35, .55, 1)), 'waves': ((1, .88, .75), (1, .4, .15), (.6, .2, .6)), 'whale': ((.85, .95, 1), (.3, .75, 1), (.3, .4, 1)),
}

def render(name, out, size, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    view = globals()[name]()
    sc = bpy.context.scene; d = view['size']; at = Vector(view['at'])
    spin = Matrix.Rotation(view.get('yaw', 0), 4, 'Z') @ Matrix.Rotation(-view.get('pitch', 0), 4, 'X') @ Matrix.Rotation(view.get('roll', 0), 4, 'Y')
    cam = bpy.data.cameras.new('c'); cam.lens = 85; c = bpy.data.objects.new('c', cam); sc.collection.objects.link(c); sc.camera = c
    place = lambda v: at + spin @ Vector(v)
    c.location = place((0, -d * 85 / 36, 0)); c.rotation_euler = (at - c.location).to_track_quat('-Z', 'Y').to_euler()
    key, rim, fill = LIGHTS.get(name, LIGHTS['cross'])
    light(place((-.7 * d, -.9 * d, .9 * d)), at, 16 * d * d, .7 * d, key)
    light(place((.9 * d, .5 * d, .5 * d)), at, 30 * d * d, .5 * d, rim)
    light(place((-.8 * d, .5 * d, -.5 * d)), at, 14 * d * d, .6 * d, fill)
    light(place((.6 * d, -1.1 * d, -.5 * d)), at, 3 * d * d, 1. * d, fill)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.06, .07, .1, 1)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6
    sc.render.film_transparent = True; sc.render.resolution_x = sc.render.resolution_y = size; sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.filepath = out
    bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    name, out = sys.argv[1:3]
    render(name, out, int(sys.argv[3]) if len(sys.argv) > 3 else 1400, int(sys.argv[4]) if len(sys.argv) > 4 else 96)
