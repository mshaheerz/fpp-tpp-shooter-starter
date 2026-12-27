"""The game's own soldiers, made from code.

    blender -b -P scripts/models/soldier.py -- <ranger|scout|breacher> [--draft] [--out folder]

Writes public/assets/character/<name>.glb. The bones carry the same names and
directions as the Mixamo rig, so that every animation in the game fits, but
their lengths and everything around them are the game's own.

Metres; stands on the origin in a T-pose, looks along -Y, its left hand at +X.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import box, curve, cut, lathe, loft, plate, rod, slot, wire

HERE = os.path.dirname(os.path.abspath(__file__))
CHARACTERS = os.path.join(HERE, '..', '..', 'public', 'assets', 'character')
PREFIX = 'mixamorig:'

# --- bones --------------------------------------------------------------------

# Name, parent, place from the parent, turn (x, y, z, w), in the game's axes (Y up, Z forward).
SPINE = [
    ('Hips', None, (0, 1.020, 0.010), (0.0065, 0, 0, 1)),
    ('Spine', 'Hips', (0, 0.104, 0), (-0.0802, 0, 0, 0.9968)),
    ('Spine1', 'Spine', (0, 0.106, 0), (0, 0, 0, 1)),
    ('Spine2', 'Spine1', (0, 0.104, 0), (0.0129, 0, 0, 0.9999)),
    ('Neck', 'Spine2', (0, 0.152, 0), (0, 0, 0, 1)),
    ('Head', 'Neck', (0, 0.070, 0.026), (0, 0, 0, 1)),
    ('HeadTop_End', 'Head', (0, 0.205, 0.060), (0, 0, 0, 1)),
]
LEFT = [
    ('Shoulder', 'Spine2', (0.052, 0.112, -0.006), (0.4844, 0.571, -0.5262, 0.4031)),
    ('Arm', 'Shoulder', (0, 0.134, 0), (-0.0246, -0.0026, 0.1035, 0.9943)),
    ('ForeArm', 'Arm', (0, 0.278, 0), (0, 0, 0, 1)),
    ('Hand', 'ForeArm', (0, 0.268, 0), (0, 0, 0, 1)),
    ('HandThumb1', 'Hand', (-0.028, 0.028, 0.014), (0.2531, -0.0613, 0.2274, 0.9383)),
    ('HandThumb2', 'HandThumb1', (0, 0.044, 0), (0, 0, 0, 1)),
    ('HandThumb3', 'HandThumb2', (0, 0.034, 0), (0, 0, 0, 1)),
    ('HandThumb4', 'HandThumb3', (0, 0.028, 0), (0, 0, 0, 1)),
    ('HandIndex1', 'Hand', (-0.029, 0.098, 0.004), (0, 0, 0, 1)),
    ('HandIndex2', 'HandIndex1', (0, 0.040, 0), (0, 0, 0, 1)),
    ('HandIndex3', 'HandIndex2', (0, 0.027, 0), (0, 0, 0, 1)),
    ('HandIndex4', 'HandIndex3', (0, 0.025, 0), (0, 0, 0, 1)),
    ('HandMiddle1', 'Hand', (-0.004, 0.100, 0), (0, 0, 0, 1)),
    ('HandMiddle2', 'HandMiddle1', (0, 0.044, 0), (0, 0, 0, 1)),
    ('HandMiddle3', 'HandMiddle2', (0, 0.030, 0), (0, 0, 0, 1)),
    ('HandMiddle4', 'HandMiddle3', (0, 0.026, 0), (0, 0, 0, 1)),
    ('HandRing1', 'Hand', (0.019, 0.096, 0), (0, 0, 0, 1)),
    ('HandRing2', 'HandRing1', (0, 0.040, 0), (0, 0, 0, 1)),
    ('HandRing3', 'HandRing2', (0, 0.028, 0), (0, 0, 0, 1)),
    ('HandRing4', 'HandRing3', (0, 0.025, 0), (0, 0, 0, 1)),
    ('HandPinky1', 'Hand', (0.040, 0.087, 0.004), (0, 0, 0, 1)),
    ('HandPinky2', 'HandPinky1', (0, 0.032, 0), (0, 0, 0, 1)),
    ('HandPinky3', 'HandPinky2', (0, 0.021, 0), (0, 0, 0, 1)),
    ('HandPinky4', 'HandPinky3', (0, 0.021, 0), (0, 0, 0, 1)),
    ('UpLeg', 'Hips', (0.092, -0.066, -0.010), (0, 0.0104, 0.9999, 0)),
    ('Leg', 'UpLeg', (0, 0.434, 0), (-0.0381, 0, 0, 0.9993)),
    ('Foot', 'Leg', (0, 0.426, 0), (0.4597, 0, 0, 0.888)),
    ('ToeBase', 'Foot', (0, 0.142, 0), (0.3352, 0, 0, 0.9421)),
    ('Toe_End', 'ToeBase', (0, 0.092, 0), (0, 0, 0, 1)),
]
CENTRAL = {name for name, *_ in SPINE}
TO_BLENDER = Matrix.Rotation(math.pi / 2, 4, 'X')


def all_bones():
    bones = list(SPINE)
    for side, sign in (('Left', 1), ('Right', -1)):
        for name, parent, (x, y, z), (a, b, c, d) in LEFT:
            # The other side is the mirror image: x turned round, and with it two parts of the turn.
            bones.append((side + name, parent if parent in CENTRAL else side + parent, (sign * x, y, z), (a, sign * b, sign * c, d)))
    return bones


# Which soldier is being made: ranger, scout or breacher.
STYLE = 'ranger'

REST = {}
for _name, _parent, _at, (_x, _y, _z, _w) in all_bones():
    _local = Matrix.Translation(_at) @ Quaternion((_w, _x, _y, _z)).normalized().to_matrix().to_4x4()
    REST[_name] = (REST[_parent] if _parent else TO_BLENDER) @ _local
JOINT = {name: matrix.to_translation() for name, matrix in REST.items()}


def build_rig():
    data = bpy.data.armatures.new('rig')
    rig = bpy.data.objects.new('rig', data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    children = {}
    for name, parent, *_ in all_bones():
        children.setdefault(parent, []).append(name)
    for name, parent, *_ in all_bones():
        bone = data.edit_bones.new(PREFIX + name)
        reach = max(((JOINT[c] - JOINT[name]).length for c in children.get(name, [])), default=0.02)
        bone.head, bone.tail = (0, 0, 0), (0, max(reach, 0.01), 0)
        bone.matrix = REST[name]
        if parent:
            bone.parent = data.edit_bones[PREFIX + parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


# --- weights ------------------------------------------------------------------

def step(x, low, high):
    t = min(1, max(0, (x - low) / (high - low)))
    return t * t * (3 - 2 * t)


def chain(value, *joints):
    """Share a point between bones along a line: (first bone, (place, half width, next bone), ...)."""
    weights = {joints[0]: 1.0}
    for place, half, bone in joints[1:]:
        t = step(value, place - half, place + half)
        weights = {k: v * (1 - t) for k, v in weights.items()}
        weights[bone] = t
    return {k: v for k, v in weights.items() if v > 0.004}


def torso_weights(p):
    return chain(p.z, 'Hips', (JOINT['Spine'].z, 0.05, 'Spine'), (JOINT['Spine1'].z, 0.05, 'Spine1'), (JOINT['Spine2'].z, 0.05, 'Spine2'), (JOINT['Neck'].z + 0.012, 0.03, 'Neck'))


def only(bone):
    return lambda p: {bone: 1.0}


def arm_weights(side):
    s = 1 if side == 'Left' else -1

    def weights(p):
        x = p.x * s
        shoulder, elbow, wrist = (JOINT[side + b].x * s for b in ('Arm', 'ForeArm', 'Hand'))
        return chain(x, 'Spine2', (shoulder - 0.055, 0.030, side + 'Shoulder'), (shoulder + 0.008, 0.050, side + 'Arm'), (elbow, 0.040, side + 'ForeArm'), (wrist, 0.018, side + 'Hand'))
    return weights


def leg_weights(side):
    def weights(p):
        down = -p.z
        # The inside of the thigh follows the hips less far down than the outside.
        return chain(down, 'Hips', (-JOINT[side + 'UpLeg'].z + 0.005, 0.075, side + 'UpLeg'), (-JOINT[side + 'Leg'].z, 0.050, side + 'Leg'), (-JOINT[side + 'Foot'].z - 0.02, 0.035, side + 'Foot'))
    return weights


def boot_weights(side):
    ball = JOINT[side + 'ToeBase'].y

    def weights(p):
        up = step(p.z, JOINT[side + 'Foot'].z - 0.015, JOINT[side + 'Foot'].z + 0.060)
        toe = step(-p.y, -ball - 0.022, -ball + 0.022) * (1 - up)
        out = {side + 'Leg': up, side + 'ToeBase': toe, side + 'Foot': max(0, 1 - up - toe)}
        return {k: v for k, v in out.items() if v > 0.004}
    return weights


def bind(obj, weights):
    """Tie every point of a part to its bones."""
    groups = {}
    for v in obj.data.vertices:
        for bone, w in weights(v.co).items():
            group = groups.get(bone) or groups.setdefault(bone, obj.vertex_groups.new(name=PREFIX + bone))
            group.add([v.index], w, 'REPLACE')
    return obj


# --- cloth --------------------------------------------------------------------

def folds(turn, along, seed):
    """Height of the creases (-1 to 1) at an angle around a limb and a distance along it."""
    p = Vector((math.cos(turn) * 0.85, math.sin(turn) * 0.85, along * 15 + seed * 7.3))
    warp = noise.noise(p * 0.8 + Vector((3.1, 7.7, 1.3)))
    p.z += warp * 1.5
    big = 1 - abs(noise.noise(p)) * 3.2
    small = 1 - abs(noise.noise(Vector((p.x * 1.7, p.y * 1.7, p.z * 2.1 + 5)))) * 3.0
    return max(-1, big) * 0.7 + max(-1, small) * 0.3


def sleeve(name, rings, mat, weights, sides=20, crease=0.0, seed=0.0, smooth=70, closed=(True, True)):
    """Cloth around a line of rings {c: middle, u, v: directions across, a, b: half widths, p: squareness, f: folds}.

    `b2` is the half width against `v`, when front and back differ.
    """
    bm = bmesh.new()
    limb = bm.verts.layers.float_vector.new('limb')
    fold = bm.verts.layers.float.new('fold')
    loops, along, last = [], 0.0, None
    for ring in rings:
        c, u, v = Vector(ring['c']), Vector(ring['u']).normalized(), Vector(ring['v']).normalized()
        along += (c - last).length if last else 0
        last = c
        p, f = ring.get('p', 2.2), ring.get('f', 0.3)
        loop = []
        for i in range(sides):
            t = 2 * math.pi * i / sides
            x, y = math.cos(t), math.sin(t)
            ex = math.copysign(abs(x) ** (2 / p), x) * ring['a']
            ey = math.copysign(abs(y) ** (2 / p), y) * (ring['b'] if y >= 0 else ring.get('b2', ring['b']))
            across = u * ex + v * ey
            grow = crease * f * (folds(t, along, seed) - 0.35)
            vert = bm.verts.new(c + across + across.normalized() * grow)
            vert[limb] = (x, y, along + seed)
            vert[fold] = f
            loop.append(vert)
        loops.append(loop)
    for a, b in zip(loops, loops[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((a[i], a[j], b[j], b[i]))
    for is_closed, loop in zip(closed, (loops[0], loops[-1])):
        if is_closed:
            bm.faces.new(loop)
    return bind(kit._finish(bm, name, mat, smooth=smooth), weights)


def blend_rings(keys, count):
    """Fill in rings between a few given ones."""
    out = []
    total = keys[-1]['at']
    for i in range(count + 1):
        at = keys[0]['at'] + (total - keys[0]['at']) * i / count
        k = next(n for n in range(len(keys) - 1) if at <= keys[n + 1]['at'] + 1e-9)
        lo, hi = keys[k], keys[k + 1]
        t = (at - lo['at']) / (hi['at'] - lo['at'])
        before, after = keys[max(k - 1, 0)], keys[min(k + 2, len(keys) - 1)]
        ring = {}
        for key in lo:
            a, b = lo[key], hi[key]
            # Smooth through the given values, without overshooting much.
            ma = (b - before[key]) / max(hi['at'] - before['at'], 1e-6) * (hi['at'] - lo['at'])
            mb = (after[key] - a) / max(after['at'] - lo['at'], 1e-6) * (hi['at'] - lo['at'])
            t2, t3 = t * t, t * t * t
            ring[key] = a * (2 * t3 - 3 * t2 + 1) + ma * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + mb * (t3 - t2)
        ring['at'] = at
        out.append(ring)
    return out


# --- the body -----------------------------------------------------------------

# Height, half width, half depth in front and behind, middle (depth), squareness, folds.
TORSO = [
    dict(at=0.880, a=0.070, b=0.060, b2=0.070, y=0.005, p=2.2, f=0.2),
    dict(at=0.915, a=0.140, b=0.092, b2=0.112, y=0.006, p=2.4, f=0.3),
    dict(at=0.965, a=0.166, b=0.106, b2=0.124, y=0.006, p=2.5, f=0.3),
    dict(at=1.030, a=0.164, b=0.108, b2=0.112, y=0.004, p=2.5, f=0.3),
    dict(at=1.100, a=0.156, b=0.110, b2=0.100, y=0.002, p=2.5, f=0.7),
    dict(at=1.180, a=0.158, b=0.114, b2=0.104, y=0.004, p=2.5, f=0.8),
    dict(at=1.280, a=0.172, b=0.122, b2=0.112, y=0.010, p=2.6, f=0.5),
    dict(at=1.360, a=0.180, b=0.122, b2=0.112, y=0.014, p=2.6, f=0.4),
    dict(at=1.420, a=0.172, b=0.106, b2=0.104, y=0.018, p=2.5, f=0.4),
    dict(at=1.460, a=0.142, b=0.086, b2=0.092, y=0.018, p=2.3, f=0.3),
    dict(at=1.490, a=0.094, b=0.068, b2=0.076, y=0.014, p=2.1, f=0.3),
    dict(at=1.515, a=0.068, b=0.062, b2=0.066, y=0.006, p=2.0, f=0.3),
]


def torso_ring(z):
    z = min(max(z, TORSO[0]['at']), TORSO[-1]['at'])
    k = next(n for n in range(len(TORSO) - 1) if z <= TORSO[n + 1]['at'] + 1e-9)
    lo, hi = TORSO[k], TORSO[k + 1]
    t = (z - lo['at']) / (hi['at'] - lo['at'])
    return {key: lo[key] + (hi[key] - lo[key]) * t for key in lo}


def on_ring(ring, turn):
    """A point on a ring and the way out of it; turn 0 is the front, a quarter is the left side."""
    x, y = math.sin(turn), -math.cos(turn)
    p = ring['p']
    depth = ring['b'] if y < 0 else ring['b2']
    point = Vector((math.copysign(abs(x) ** (2 / p), x) * ring['a'], math.copysign(abs(y) ** (2 / p), y) * depth + ring['y'], 0))
    return point


_arcs = {}
# Add this to a distance to count from the middle of the back instead.
BACK = 1000.0


def around(ring_at, s, z, out):
    """Where a point `s` metres round the body from the middle of the chest is, `out` metres off it."""
    ring = ring_at(z)
    key = (ring_at.__name__, round(z, 3))
    if key not in _arcs:
        points = [on_ring(ring, math.pi * i / 90) for i in range(91)]
        lengths = [0.0]
        for a, b in zip(points, points[1:]):
            lengths.append(lengths[-1] + (b - a).length)
        _arcs[key] = points, lengths
    points, lengths = _arcs[key]
    if s > BACK / 2:
        s = lengths[-1] + s - BACK
    side = 1 if s >= 0 else -1
    # Past the middle of the back, come round on the other side.
    if abs(s) > lengths[-1]:
        s, side = side * (2 * lengths[-1] - abs(s)), -side
    s = abs(s)
    k = next((i for i in range(90) if s <= lengths[i + 1]), 89)
    t = (s - lengths[k]) / max(lengths[k + 1] - lengths[k], 1e-9)
    p = points[k].lerp(points[k + 1], t)
    a, b = points[max(k - 1, 0)], points[min(k + 2, 90)]
    way = (b - a).normalized()
    outward = Vector((-way.y, way.x, 0)) * -1
    if outward.dot(p - Vector((0, ring['y'], 0))) < 0:
        outward = -outward
    if k == 0 and t < 0.5 or s < 1e-6:
        outward = Vector((0, -1, 0)) if s < 1e-6 else outward
    p = p + outward * out
    return Vector((p.x * side, p.y, z))


def lay_on(obj, ring_at, weights, spacing=0.030, lift=0.0):
    """Bend a flat part around the body. It was made with x = round the body, -y = off it, z = height."""
    kit._cut_all(obj)
    kit._round_edges(obj)
    obj['bevel'] = 0.0
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    xs, zs = [v.co.x for v in bm.verts], [v.co.z for v in bm.verts]
    for low, high, normal in ((min(xs), max(xs), (1, 0, 0)), (min(zs), max(zs), (0, 0, 1))):
        n = int((high - low) / spacing)
        for i in range(1, n):
            at = low + (high - low) * i / n
            bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=Vector(normal) * at, plane_no=normal, dist=1e-5)
    for v in bm.verts:
        v.co = around(ring_at, v.co.x, v.co.z, -v.co.y + lift)
    bm.to_mesh(obj.data)
    bm.free()
    obj['smooth'] = 40
    return bind(obj, weights)


def carrier_ring(z):
    ring = torso_ring(z)
    return {**ring, 'a': ring['a'] + 0.012, 'b': ring['b'] + 0.014, 'b2': ring['b2'] + 0.014, 'p': 2.9}


def belt_ring(z):
    ring = torso_ring(1.02)
    return {**ring, 'a': ring['a'] + 0.010, 'b': ring['b'] + 0.010, 'b2': ring['b2'] + 0.010, 'p': 2.6}


def pouch(s, z0, z1, wide, thick, mat, ring_at, weights, flap=0.35, lift=0.0, clip=True):
    """A closed pocket with a lid and a buckle."""
    lay_on(plate('pouch', [(s - wide / 2, z0), (s + wide / 2, z0), (s + wide / 2, z1), (s - wide / 2, z1)], thick, mat, y=-thick / 2, radius=0.006, bevel=0.0045, segments=1), ring_at, weights, lift=lift)
    if flap:
        z = z1 - (z1 - z0) * flap
        lay_on(plate('flap', [(s - wide / 2 - 0.0016, z, 0.012), (s + wide / 2 + 0.0016, z, 0.012), (s + wide / 2 + 0.0016, z1 + 0.003), (s - wide / 2 - 0.0016, z1 + 0.003)], thick + 0.004, mat, y=-thick / 2 - 0.002, radius=0.005, bevel=0.0018), ring_at, weights, lift=lift)
        if clip:
            lay_on(plate('strap', [(s - 0.009, z - 0.018), (s + 0.009, z - 0.018), (s + 0.009, z1), (s - 0.009, z1)], 0.0030, 'webbing', y=-thick - 0.0050, bevel=0), ring_at, weights, lift=lift)
            lay_on(plate('clip', [(s - 0.0125, z - 0.004), (s + 0.0125, z - 0.004), (s + 0.0125, z + 0.016), (s - 0.0125, z + 0.016)], 0.0060, 'plastic', y=-thick - 0.0075, radius=0.003, bevel=0.0014), ring_at, weights, lift=lift)


def webbing_rows(s0, s1, heights, ring_at, weights, lift=0.0):
    """Rows of sewn straps that things clip onto."""
    for z in heights:
        lay_on(plate('row', [(s0, z), (s1, z), (s1, z + 0.020), (s0, z + 0.020)], 0.0024, 'webbing', y=-0.0012, bevel=0), ring_at, weights, lift=lift)
        n = max(1, round((s1 - s0) / 0.038))
        for i in range(n + 1):
            s = s0 + (s1 - s0) * i / n
            lay_on(plate('stitch', [(s - 0.0014, z + 0.001), (s + 0.0014, z + 0.001), (s + 0.0014, z + 0.019), (s - 0.0014, z + 0.019)], 0.0030, 'thread', y=-0.0014, bevel=0), ring_at, weights, lift=lift, spacing=1)


def body():
    rings = [dict(c=(0, r['y'], r['at']), u=(1, 0, 0), v=(0, -1, 0), a=r['a'], b=r['b'], b2=r['b2'], p=r['p'], f=r['f']) for r in blend_rings(TORSO, 34)]
    split = next(i for i, r in enumerate(rings) if r['c'][2] > 1.045)
    sleeve('seat', rings[:split + 1], 'trousers', torso_weights, sides=34, crease=0.004, seed=1.0)
    sleeve('shirt', rings[split:], 'shirt', torso_weights, sides=34, crease=0.007, seed=2.0)

    for side, s in (('Left', 1), ('Right', -1)):
        # Sleeve, from inside the shoulder to the wrist.
        a, e, h = JOINT[side + 'Arm'], JOINT[side + 'ForeArm'], JOINT[side + 'Hand']
        reach = (h - a).length
        keys = [
            dict(at=-0.085, a=0.062, b=0.068, b2=0.064, p=2.1, f=0.3, d=-0.020), dict(at=-0.040, a=0.078, b=0.072, b2=0.072, p=2.1, f=0.4, d=-0.014),
            dict(at=0.0, a=0.079, b=0.067, b2=0.070, p=2.1, f=0.6, d=-0.007), dict(at=0.050, a=0.070, b=0.060, b2=0.064, p=2.1, f=0.7, d=0),
            dict(at=0.130, a=0.058, b=0.055, b2=0.057, p=2.1, f=0.6, d=0), dict(at=0.215, a=0.052, b=0.049, b2=0.051, p=2.1, f=1.0, d=0),
            dict(at=0.278, a=0.050, b=0.047, b2=0.050, p=2.1, f=1.1, d=0), dict(at=0.330, a=0.051, b=0.047, b2=0.047, p=2.1, f=0.9, d=0),
            dict(at=0.420, a=0.045, b=0.041, b2=0.041, p=2.1, f=0.7, d=0), dict(at=reach - 0.030, a=0.036, b=0.034, b2=0.034, p=2.1, f=0.9, d=0),
            dict(at=reach + 0.002, a=0.0335, b=0.0315, b2=0.0315, p=2.1, f=0.2, d=0),
        ]
        way = (h - a).normalized()
        up = (Vector((0, 0, 1)) - way * way.z).normalized()
        front = Vector((0, -1, 0))
        rings = [dict(c=a + way * r['at'] + up * r['d'], u=up, v=front, a=r['a'], b=r['b'], b2=r['b2'], p=r['p'], f=r['f']) for r in blend_rings(keys, 38)]
        if s < 0:
            for r in rings:
                r['u'] = -r['u']
        sleeve('sleeve', rings, 'shirt', arm_weights(side), sides=22, crease=0.0075, seed=4.0 + s)
        # Cuff strap, elbow pad, and a patch on the shoulder.
        cuff = [dict(c=a + way * at, u=up * s, v=front, a=r, b=r * 0.95, f=0) for at, r in ((reach - 0.026, 0.0335), (reach - 0.025, 0.0385), (reach - 0.004, 0.0375), (reach - 0.003, 0.0330))]
        sleeve('cuff', cuff, 'webbing', arm_weights(side), sides=22, smooth=30)

        # Trouser leg, gathered over the boot.
        t, k, f = JOINT[side + 'UpLeg'], JOINT[side + 'Leg'], JOINT[side + 'Foot']
        keys = [
            dict(at=-0.045, a=0.060, b=0.080, b2=0.092, p=2.2, f=0.3, x=-0.010, y=0.010), dict(at=0.0, a=0.081, b=0.094, b2=0.110, p=2.3, f=0.5, x=-0.004, y=0.008),
            dict(at=0.060, a=0.090, b=0.096, b2=0.108, p=2.3, f=0.8, x=0.002, y=0.006), dict(at=0.150, a=0.086, b=0.090, b2=0.094, p=2.2, f=0.6, x=0.004, y=0.004),
            dict(at=0.270, a=0.076, b=0.079, b2=0.079, p=2.2, f=0.6, x=0.004, y=0.002), dict(at=0.380, a=0.067, b=0.070, b2=0.066, p=2.2, f=0.9, x=0.002, y=0.0),
            dict(at=0.440, a=0.066, b=0.068, b2=0.064, p=2.2, f=1.1, x=0, y=0), dict(at=0.520, a=0.066, b=0.062, b2=0.070, p=2.2, f=0.8, x=0, y=0.002),
            dict(at=0.600, a=0.064, b=0.058, b2=0.074, p=2.2, f=0.8, x=0, y=0.004), dict(at=0.660, a=0.063, b=0.059, b2=0.076, p=2.2, f=1.2, x=0, y=0.004),
            dict(at=0.720, a=0.062, b=0.060, b2=0.074, p=2.2, f=1.2, x=0, y=0.004), dict(at=0.748, a=0.047, b=0.050, b2=0.052, p=2.1, f=0.3, x=0, y=0.004),
        ]

        def line(at, start=t, knee=k, foot=f):
            thigh = (knee - start).length
            return start.lerp(knee, at / thigh) if at <= thigh else knee.lerp(foot, (at - thigh) / (foot - knee).length)
        rings = [dict(c=line(r['at']) + Vector((s * r['x'], r['y'], 0)), u=(s, 0, 0), v=(0, -1, 0), a=r['a'], b=r['b'], b2=r['b2'], p=r['p'], f=r['f']) for r in blend_rings(keys, 46)]
        sleeve('trouser', rings, 'trousers', leg_weights(side), sides=26, crease=0.0085, seed=9.0 + s)
        boot(side, s)
        hand(side, s)
        leg_gear(side, s)


def boot(side, s):
    f, ball = JOINT[side + 'Foot'], JOINT[side + 'ToeBase']
    x = f.x + s * 0.002
    weights = boot_weights(side)
    front, up = Vector((0, -1, 0)), Vector((0, 0, 1))
    y = f.y
    # From the shaft down, over the ankle and out along the foot: middle, tilt, half width, half height.
    keys = [
        (0.300, -0.006, 0, 0.0500, 0.0540), (0.250, -0.006, 0, 0.0490, 0.0530), (0.200, -0.006, 0.02, 0.0460, 0.0500), (0.160, -0.004, 0.08, 0.0430, 0.0490),
        (0.128, 0.000, 0.24, 0.0410, 0.0530), (0.102, 0.010, 0.50, 0.0410, 0.0620), (0.084, 0.028, 0.80, 0.0425, 0.0640), (0.070, 0.052, 1.08, 0.0445, 0.0560),
        (0.0600, 0.080, 1.28, 0.0470, 0.0450), (0.0525, 0.108, 1.42, 0.0485, 0.0370), (0.0465, 0.136, 1.50, 0.0480, 0.0315), (0.0425, 0.160, 1.55, 0.0440, 0.0275), (0.0395, 0.180, 1.57, 0.0340, 0.0220), (0.0380, 0.190, 1.57, 0.0200, 0.0140),
    ]
    dense = []
    for i in range(len(keys) - 1):
        for t in (0, 0.5):
            dense.append(tuple(a + (b - a) * t for a, b in zip(keys[i], keys[i + 1])))
    dense.append(keys[-1])
    rings = []
    for z, ahead, tilt, wide, tall in dense:
        # The ring lies flat on the shaft and stands up at the toes.
        v = front * math.cos(tilt) + up * math.sin(tilt)
        rings.append(dict(c=(x, y - ahead, z), u=(s, 0, 0), v=v, a=wide, b=tall, p=2.35, f=0.45 if z > 0.09 else 0.12))
    sleeve('boot', rings, 'leather', weights, sides=22, crease=0.0035, seed=14 + s)
    # Heel, filled in behind, and the sole with its tread.
    sleeve('heel', [dict(c=(x, y + 0.016, z), u=(s, 0, 0), v=(0, -1, 0), a=a, b=b, b2=b2, p=2.3, f=0.1) for z, a, b, b2 in ((0.020, 0.0350, 0.05, 0.0440), (0.040, 0.0385, 0.05, 0.0480), (0.070, 0.0390, 0.05, 0.0480), (0.100, 0.0380, 0.05, 0.0440), (0.130, 0.0360, 0.04, 0.0360), (0.150, 0.030, 0.03, 0.025))], 'leather', weights, sides=20)

    def outline(grow):
        half = [(0.0, 0.066), (0.026, 0.060), (0.036, 0.044), (0.038, 0.010), (0.035, -0.035), (0.040, -0.080), (0.048, -0.112), (0.047, -0.146), (0.036, -0.176), (0.018, -0.192), (0.0, -0.196)]
        right = [(a, b) for a, b in half]
        left = [(-a * 0.93, b) for a, b in half[1:-1]]
        points = right + left[::-1]
        return [(x + s * a * (1 + grow / 0.045), y + b + (grow if b > 0 else -grow)) for a, b in points]
    bind(_ready(plate('welt', outline(0.004), 0.011, 'rubber', y=0.0285, axis='z', bevel=0.0025)), weights)
    bind(_ready(plate('sole', outline(0.001), 0.013, 'rubber', y=0.0170, axis='z', bevel=0.0015)), weights)
    lugs = [(-0.170, 0.020), (-0.148, 0.038), (-0.126, 0.040), (-0.104, 0.038), (-0.082, 0.032), (0.012, 0.030), (0.030, 0.030), (0.048, 0.022)]
    for ahead, wide in lugs:
        for half in (1, -1):
            bind(_ready(box('lug', (wide * 0.88, 0.013, 0.012), (x + half * wide * 0.54, y + ahead, 0.0060), 'rubber', bevel=0, turn=(0, 0, half * 0.18))), weights)
    # A cap over the toes, laces and a pull loop.
    cap = [dict(c=(x, y - ahead, z), u=(s, 0, 0), v=front * math.cos(tilt) + up * math.sin(tilt), a=wide + 0.0022, b=tall + 0.0022, p=2.35, f=0) for z, ahead, tilt, wide, tall in dense if ahead > 0.140]
    sleeve('cap', cap, 'rubber', weights, sides=22)
    for i in range(8):
        z, ahead, tilt, wide, tall = dense[8 + i * 2 - (i // 3)] if 8 + i * 2 - (i // 3) < len(dense) - 6 else dense[-7]
        v = front * math.cos(tilt) + up * math.sin(tilt)
        top = Vector((x, y - ahead, z)) + v * (tall + 0.0030)
        w = 0.0190
        dip = v * -0.0065
        for lean in (1 if i % 2 else -1,):
            bind(_ready(wire('lace', [top + Vector((-w, 0, 0)) + dip, top + Vector((-w * 0.4, 0, 0.004 * lean)), top + Vector((w * 0.4, 0, -0.004 * lean)), top + Vector((w, 0, 0)) + dip], 0.0026, 'thread', sides=5)), weights)


def _ready(obj):
    """Cut and round a part now, so that all its points exist before it is tied to bones."""
    kit._cut_all(obj)
    kit._round_edges(obj)
    obj['bevel'] = 0.0
    return obj


def hand(side, s):
    """A glove, with every finger along its own bones."""
    m = REST[side + 'Hand']
    # In the hand's own axes: Y to the fingers, X across, Z out of the palm or the back.
    across, ahead, thick = (m.to_3x3() @ Vector(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
    wrist = JOINT[side + 'Hand']
    # The thumb's side is where the index finger is.
    thumbward = across if (JOINT[side + 'HandIndex1'] - wrist).dot(across) > 0 else -across

    def palm_weights(p):
        t = step((p - wrist).dot(ahead), -0.022, 0.010)
        return {k: v for k, v in {side + 'ForeArm': 1 - t, side + 'Hand': t}.items() if v > 0.004}
    keys = [(-0.030, 0.0350, 0.0320, 0), (-0.010, 0.0325, 0.0260, 0), (0.012, 0.0330, 0.0220, 0.001), (0.036, 0.0400, 0.0205, 0.002), (0.062, 0.0440, 0.0180, 0.000), (0.086, 0.0440, 0.0155, -0.002), (0.102, 0.0415, 0.0130, -0.003), (0.110, 0.0360, 0.0095, -0.003)]
    sleeve('palm', [dict(c=wrist + ahead * a + thumbward * x, u=across, v=thick * 1, a=w, b=t, p=2.7, f=0.3) for a, w, t, x in keys], 'glove', palm_weights, sides=20, crease=0.0015, seed=20 + s)
    sleeve('wristband', [dict(c=wrist + ahead * a, u=across, v=thick, a=w, b=t, p=2.4, f=0) for a, w, t in ((-0.026, 0.0330, 0.0300), (-0.025, 0.0368, 0.0330), (-0.006, 0.0350, 0.0290), (-0.005, 0.0310, 0.0250))], 'rubber', palm_weights, sides=20, smooth=30)
    for finger, r in (('Index', 0.0104), ('Middle', 0.0108), ('Ring', 0.0103), ('Pinky', 0.0092), ('Thumb', 0.0122)):
        joints = [JOINT[f'{side}Hand{finger}{i}'] for i in (1, 2, 3, 4)]
        mat = REST[f'{side}Hand{finger}1'].to_3x3()
        u, v, way = mat @ Vector((1, 0, 0)), mat @ Vector((0, 0, 1)), mat @ Vector((0, 1, 0))
        start = joints[0] - way * (0.026 if finger == 'Thumb' else 0.018)
        stations = [start, joints[0] - way * 0.006, joints[0] + way * 0.008]
        for a, b in zip(joints, joints[1:]):
            stations += [a.lerp(b, 0.5), b - way * 0.006, b + way * 0.004]
        stations = stations[:-1] + [joints[3] + way * 0.001, joints[3] + way * 0.0045]
        n = len(stations)
        places = [(p - joints[0]).dot(way) for p in joints]

        def finger_weights(p, first=joints[0], way=way, places=places, name=f'{side}Hand{finger}'):
            return chain((p - first).dot(way), side + 'Hand', (0.0, 0.010, name + '1'), (places[1], 0.007, name + '2'), (places[2], 0.007, name + '3'))
        rings = []
        for i, c in enumerate(stations):
            size = r * (1.10 if i < 3 else 1.0) * (1 - 0.14 * i / n)
            if i == n - 2:
                size *= 0.80
            if i == n - 1:
                size *= 0.42
            # A little thicker at each joint.
            near = min(abs((c - j).length) for j in joints[1:3])
            size *= 1 + 0.07 * max(0, 1 - near / 0.010)
            rings.append(dict(c=c, u=u, v=v, a=size, b=size * 0.96, p=2.3, f=0.2))
        sleeve('finger', rings, 'glove', finger_weights, sides=10, crease=0.001, seed=30 + r * 900)
    # Hard cover over the knuckles, on the back of the hand.
    back = thick if thick.z > 0 else -thick
    middle = wrist + ahead * 0.084 - thumbward * 0.001 + back * 0.0165
    bm = bmesh.new()
    rows = []
    for i in range(7):
        a = (i - 3) / 3
        rows.append([bm.verts.new(middle + ahead * b + across * a * 0.0375 + back * (h * (1 - 0.55 * a * a) - 0.006 * a * a)) for b, h in ((-0.015, -0.004), (-0.012, 0.0040), (0.000, 0.0070), (0.012, 0.0045), (0.017, -0.004))])
    for a, b in zip(rows, rows[1:]):
        for i in range(4):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bind(kit._finish(bm, 'knuckles', 'plastic', smooth=45), only(side + 'Hand'))


def knee_pad(place, shape, leg, knee, z, side, s):
    place(shape([(-0.054, z - 0.076, 0.03), (0.054, z - 0.076, 0.03), (0.060, z + 0.010), (0.050, z + 0.076, 0.03), (-0.050, z + 0.076, 0.03), (-0.060, z + 0.010)], 0.012, 'webbing', -0.005, 0.0030), leg, knee)
    place(shape([(-0.040, z - 0.062, 0.03), (0.040, z - 0.062, 0.03), (0.048, z + 0.006), (0.036, z + 0.058, 0.03), (-0.036, z + 0.058, 0.03), (-0.048, z + 0.006)], 0.012, 'plastic', -0.0150, 0.0050, segments=2), leg, knee)
    for dz, w in ((-0.036, 0.024), (-0.012, 0.030), (0.014, 0.030), (0.036, 0.024)):
        place(shape([(-w, z + dz - 0.004), (w, z + dz - 0.004), (w, z + dz + 0.004), (-w, z + dz + 0.004)], 0.003, 'rubber', -0.0220, 0.0010, radius=0.003), leg, knee)
    for dz in (-0.058, 0.046):
        band = [dict(c=(knee.x, knee.y + 0.001, z + dz + o), u=(s, 0, 0), v=(0, -1, 0), a=0.0705 + g, b=0.0700 + g, b2=0.0710 + g, p=2.2, f=0) for o, g in ((-0.012, -0.004), (-0.011, 0.0022), (0.011, 0.0022), (0.012, -0.004))]
        sleeve('kneeband', band, 'webbing', leg_weights(side), sides=26, smooth=30)


def leg_gear(side, s):
    """Knee pad, a pocket on the thigh, and a holster on the right."""
    knee = JOINT[side + 'Leg']
    # The kneecap turns half as far as the shin.
    leg = lambda p: {side + 'UpLeg': 0.45, side + 'Leg': 0.55}

    def knee_ring(z):
        return dict(a=0.069, b=0.0720, b2=0.068, y=0, p=2.3)

    def place(obj, weights, middle):
        for v in obj.data.vertices:
            v.co += Vector((middle.x, middle.y, 0))
        return bind(obj, weights)

    def shape(points, thick, mat, y, bevel, radius=0.012, ring=knee_ring, **kw):
        obj = plate('pad', points, thick, mat, y=y, radius=radius, bevel=bevel, **kw)
        lay_on(obj, ring, lambda p: {}, spacing=0.026)
        obj.vertex_groups.clear()
        return obj
    z = knee.z - 0.006
    if STYLE != 'scout':
        knee_pad(place, shape, leg, knee, z, side, s)

    # Things on the thigh, laid on the trouser leg.
    hip = JOINT[side + 'UpLeg']

    def thigh_ring(z):
        t = step(hip.z - z, 0.10, 0.36)
        return dict(a=0.092 - 0.020 * t, b=0.096 - 0.018 * t, b2=0.100 - 0.024 * t, y=0.004, p=2.25)
    thigh = only(side + 'UpLeg')
    quarter = 0.148

    def shift(obj):
        obj.vertex_groups.clear()
        place(obj, thigh, Vector((hip.x + s * 0.002, hip.y, 0)))
    before = set(kit.parts)
    top = hip.z - 0.150
    if side == 'Left':
        pouch(s * quarter, top - 0.150, top, 0.120, 0.022, 'trousers', thigh_ring, thigh, flap=0.30, clip=False)
        for ds in (-0.032, 0.032):
            lay_on(lathe('button', [(0, 0.0055), (0.0014, 0.0052), (0.0020, 0)], 'plastic', (s * quarter + ds, -0.0255, top - 0.032), (0, -1, 0), 12), thigh_ring, thigh)
    else:
        # The holster: a hard shell on a plate, with the pistol's grip showing.
        c = s * (quarter - 0.010)
        top += 0.020
        lay_on(plate('holsterplate', [(c - 0.050, top - 0.150, 0.02), (c + 0.050, top - 0.150, 0.02), (c + 0.054, top, 0.02), (c - 0.054, top, 0.02)], 0.007, 'plastic', y=-0.0035, bevel=0.0020), thigh_ring, thigh)
        lay_on(plate('holster', [(c - 0.024, top - 0.172, 0.010), (c + 0.018, top - 0.172, 0.010), (c + 0.034, top - 0.036, 0.008), (c + 0.030, top + 0.006, 0.006), (c - 0.032, top + 0.006, 0.006), (c - 0.030, top - 0.080, 0.02)], 0.034, 'plastic', y=-0.0240, bevel=0.0060, segments=2), thigh_ring, thigh)
        lay_on(plate('pistolslide', [(c - 0.018, top), (c + 0.020, top), (c + 0.020, top + 0.022, 0.004), (c - 0.018, top + 0.022, 0.004)], 0.026, 'gunmetal', y=-0.0240, bevel=0.0025), thigh_ring, thigh)
        lay_on(plate('pistolgrip', [(c + 0.012, top - 0.022, 0.006), (c + 0.078, top + 0.004, 0.010), (c + 0.064, top + 0.046, 0.010), (c + 0.006, top + 0.018, 0.004)], 0.026, 'polymer', y=-0.0240, bevel=0.0060, segments=2), thigh_ring, thigh)
        lay_on(plate('hood', [(c - 0.028, top - 0.014, 0.004), (c - 0.010, top - 0.014, 0.004), (c - 0.010, top + 0.030, 0.006), (c - 0.028, top + 0.030, 0.006)], 0.040, 'plastic', y=-0.0240, bevel=0.0030), thigh_ring, thigh)
        lay_on(plate('drop', [(c - 0.018, top - 0.02), (c + 0.018, top - 0.02), (c + 0.014, top + 0.110), (c - 0.014, top + 0.110)], 0.0040, 'webbing', y=-0.0040, bevel=0.0010), thigh_ring, thigh)
    for obj in [p for p in kit.parts if p not in before]:
        shift(obj)
    if side == 'Right':
        for dz in (0.166, 0.255):
            r = thigh_ring(hip.z - dz)
            band = [dict(c=(hip.x + s * 0.002, hip.y + 0.004, hip.z - dz + o), u=(s, 0, 0), v=(0, -1, 0), a=r['a'] + g, b=r['b'] + g, b2=r['b2'] + g, p=2.25, f=0) for o, g in ((-0.014, -0.005), (-0.013, 0.0030), (0.013, 0.0030), (0.014, -0.005))]
            sleeve('legband', band, 'webbing', leg_weights(side), sides=28, smooth=30)


def armour():
    """What is worn over the shirt, and the belt."""
    if STYLE == 'scout':
        chest_rig()
    else:
        plate_carrier()
    if STYLE == 'breacher':
        heavy_plates()
    belt()


def shoulder_straps(wide, thick):
    for s in (1, -1):
        path = curve([(s * 0.066, -0.108, 1.405), (s * 0.074, -0.092, 1.452), (s * 0.083, -0.046, 1.488), (s * 0.086, 0.012, 1.500), (s * 0.084, 0.066, 1.488), (s * 0.075, 0.104, 1.452), (s * 0.066, 0.122, 1.405)], 5)
        ribbon('strap', path, wide, thick, 'carrier', torso_weights)
        ribbon('strapweb', [p + n * (thick * 0.6) for p, n in zip(path, normals(path))], wide * 0.52, 0.003, 'webbing', torso_weights)


def rig_ring(z):
    ring = torso_ring(z)
    return {**ring, 'a': ring['a'] + 0.006, 'b': ring['b'] + 0.007, 'b2': ring['b2'] + 0.007, 'p': 2.6}


def chest_rig():
    """Light: pockets on a band around the chest, thin straps, and a small bag."""
    w = torso_weights
    half = around_length(1.18, rig_ring)
    lay_on(plate('panel', [(-0.170, 1.105, 0.02), (0.170, 1.105, 0.02), (0.170, 1.225, 0.02), (0.110, 1.262, 0.03), (-0.110, 1.262, 0.03), (-0.170, 1.225, 0.02)], 0.009, 'carrier', y=-0.002, bevel=0.0028), rig_ring, w)
    for s in (1, -1):
        for z in (1.125, 1.195):
            lay_on(plate('band', [(s * 0.150, z), (s * half, z), (s * half, z + 0.026), (s * 0.150, z + 0.026)], 0.0045, 'webbing', y=-0.001, bevel=0.0010), rig_ring, w)
        front = curve([(s * 0.098, -0.128, 1.250), (s * 0.094, -0.128, 1.330), (s * 0.084, -0.116, 1.400), (s * 0.080, -0.090, 1.452), (s * 0.086, -0.046, 1.486), (s * 0.088, 0.012, 1.498), (s * 0.078, 0.066, 1.488), (s * 0.058, 0.104, 1.450), (s * 0.030, 0.126, 1.390)], 5)
        ribbon('strap', front, 0.036, 0.008, 'carrier', w)
        ribbon('strapweb', [p + n * 0.0050 for p, n in zip(front, normals(front))], 0.020, 0.0028, 'webbing', w)
    lift = 0.006
    for i, s in enumerate((-0.114, -0.038, 0.038, 0.114)):
        lay_on(plate('magazine', [(s - 0.029, 1.150), (s + 0.029, 1.150), (s + 0.029, 1.262, 0.004), (s - 0.029, 1.268, 0.004)], 0.018, 'plastic', y=-0.0120, bevel=0.0030), rig_ring, w, lift=lift)
        pouch(s, 1.100, 1.222, 0.069, 0.025, 'carrier', rig_ring, w, flap=0, lift=lift)
        lay_on(plate('bungee', [(s - 0.0040, 1.190), (s + 0.0040, 1.190), (s + 0.0040, 1.273), (s - 0.0040, 1.273)], 0.0036, 'webbing', y=-0.0265, bevel=0.0010), rig_ring, w, lift=lift)
        lay_on(plate('pull', [(s - 0.009, 1.172, 0.004), (s + 0.009, 1.172, 0.004), (s + 0.009, 1.192, 0.004), (s - 0.009, 1.192, 0.004)], 0.0050, 'rubber', y=-0.0270, bevel=0.0014), rig_ring, w, lift=lift)
    pouch(0.205, 1.112, 1.212, 0.062, 0.032, 'carrier', rig_ring, w, flap=0.38, lift=0.003)
    pouch(-0.205, 1.112, 1.212, 0.062, 0.032, 'carrier', rig_ring, w, flap=0.38, lift=0.003)
    lay_on(plate('patch', [(BACK - 0.036, 1.205), (BACK + 0.036, 1.205), (BACK + 0.036, 1.231), (BACK - 0.036, 1.231)], 0.0030, 'badge', y=-0.1120, radius=0.003, bevel=0.0010), rig_ring, w, lift=0.004)
    # The bag: high on the back, with a rolled jacket under it.
    lay_on(plate('pack', [(BACK - 0.118, 1.150, 0.03), (BACK + 0.118, 1.150, 0.03), (BACK + 0.104, 1.418, 0.05), (BACK - 0.104, 1.418, 0.05)], 0.090, 'carrier', y=-0.0450, bevel=0.0200, segments=3), rig_ring, w, lift=0.004)
    lay_on(plate('packpocket', [(BACK - 0.080, 1.170, 0.02), (BACK + 0.080, 1.170, 0.02), (BACK + 0.076, 1.290, 0.02), (BACK - 0.076, 1.290, 0.02)], 0.026, 'carrier', y=-0.0980, bevel=0.0090, segments=2), rig_ring, w, lift=0.004)
    lay_on(plate('packlid', [(BACK - 0.110, 1.350, 0.02), (BACK + 0.110, 1.350, 0.02), (BACK + 0.102, 1.424, 0.04), (BACK - 0.102, 1.424, 0.04)], 0.098, 'carrier', y=-0.0490, bevel=0.0160, segments=2), rig_ring, w, lift=0.004)
    for ds in (-0.056, 0.056):
        lay_on(plate('packstrap', [(BACK + ds - 0.010, 1.300), (BACK + ds + 0.010, 1.300), (BACK + ds + 0.010, 1.418), (BACK + ds - 0.010, 1.418)], 0.0030, 'webbing', y=-0.0985, bevel=0.0008), rig_ring, w, lift=0.004)
        lay_on(plate('clip', [(BACK + ds - 0.0125, 1.312), (BACK + ds + 0.0125, 1.312), (BACK + ds + 0.0125, 1.334), (BACK + ds - 0.0125, 1.334)], 0.0060, 'plastic', y=-0.1010, radius=0.003, bevel=0.0014), rig_ring, w, lift=0.004)
    roll = [dict(c=(x, 0.182, 1.120), u=(0, 0, 1), v=(0, -1, 0), a=r, b=r, f=0.8) for x, r in ((-0.150, 0.030), (-0.146, 0.040), (-0.080, 0.043), (0.0, 0.043), (0.080, 0.043), (0.146, 0.040), (0.150, 0.030))]
    sleeve('jacketroll', roll, 'trousers', w, sides=18, crease=0.006, seed=60)


def heavy_plates():
    """Extra armour on the shoulders, forearms, neck and below the vest."""
    w = torso_weights
    for side, s in (('Left', 1), ('Right', -1)):
        a, h = JOINT[side + 'Arm'], JOINT[side + 'Hand']
        way = (h - a).normalized()
        up = (Vector((0, 0, 1)) - way * way.z).normalized()

        def shell_on_arm(name, stations, mat, sides=22):
            rings = [dict(c=a + way * at + up * d, u=up * s, v=(0, -1, 0), a=r, b=r * wide, p=2.5, f=0) for at, d, r, wide in stations]
            sleeve(name, rings, mat, arm_weights(side), sides=sides, smooth=35)
        shell_on_arm('shoulderpad', [(-0.012, 0.018, 0.050, 1.0), (-0.006, 0.020, 0.071, 0.98), (0.030, 0.019, 0.074, 0.98), (0.075, 0.017, 0.071, 0.98), (0.080, 0.017, 0.055, 1.0)], 'carrier')
        shell_on_arm('shoulderplate', [(0.066, 0.016, 0.050, 1.0), (0.070, 0.017, 0.066, 0.98), (0.110, 0.015, 0.064, 0.97), (0.158, 0.013, 0.058, 0.97), (0.163, 0.013, 0.045, 1.0)], 'plastic')
        shell_on_arm('elbowpad', [(0.232, 0.010, 0.040, 1.0), (0.238, 0.011, 0.052, 0.95), (0.280, 0.013, 0.053, 0.95), (0.322, 0.010, 0.051, 0.95), (0.328, 0.010, 0.040, 1.0)], 'plastic')
        shell_on_arm('forearmguard', [(0.352, 0.008, 0.036, 1.0), (0.357, 0.009, 0.048, 0.93), (0.420, 0.008, 0.044, 0.93), (0.488, 0.006, 0.037, 0.95), (0.493, 0.006, 0.028, 1.0)], 'plastic')
        for at in (0.375, 0.455):
            shell_on_arm('guardstrap', [(at, 0.002, 0.030, 1.0), (at + 0.001, 0.004, 0.0505 - (at - 0.375) * 0.10, 0.96), (at + 0.017, 0.004, 0.0500 - (at - 0.375) * 0.10, 0.96), (at + 0.018, 0.002, 0.030, 1.0)], 'webbing')
    neck = [dict(c=(0, y, z), u=(1, 0, 0), v=(0, -1, 0), a=a, b=b, b2=b2, p=2.3, f=0) for z, y, a, b, b2 in ((1.455, 0.012, 0.100, 0.090, 0.094), (1.470, 0.010, 0.124, 0.106, 0.108), (1.500, 0.008, 0.120, 0.106, 0.106), (1.532, 0.006, 0.112, 0.102, 0.102), (1.536, 0.006, 0.104, 0.094, 0.094), (1.500, 0.006, 0.092, 0.084, 0.086))]
    sleeve('neckguard', neck, 'carrier', w, sides=36, smooth=40, closed=(False, False))
    # A flap that hangs from the vest.
    lay_on(plate('apron', [(-0.070, 0.880, 0.03), (0.070, 0.880, 0.03), (0.094, 1.000, 0.02), (0.094, 1.092, 0.01), (-0.094, 1.092, 0.01), (-0.094, 1.000, 0.02)], 0.018, 'carrier', y=-0.022, bevel=0.0060, segments=2), belt_ring, only('Hips'), lift=0.012)
    webbing_rows(-0.060, 0.060, (0.930, 0.968), belt_ring, only('Hips'), lift=0.043)


def plate_carrier():
    """A vest with plates and what hangs on it."""
    w = torso_weights
    front = [(-0.128, 1.090, 0.020), (0.128, 1.090, 0.020), (0.142, 1.130, 0.02), (0.142, 1.300, 0.03), (0.100, 1.372, 0.03), (0.092, 1.440, 0.012), (-0.092, 1.440, 0.012), (-0.100, 1.372, 0.03), (-0.142, 1.300, 0.03), (-0.142, 1.130, 0.02)]
    half = around_length(1.25)
    lay_on(plate('front', front, 0.026, 'carrier', y=-0.006, bevel=0.0075, segments=2), carrier_ring, w)
    back = [(BACK + x, z, r) for x, z, r in front]
    lay_on(plate('back', back, 0.028, 'carrier', y=-0.006, bevel=0.0075, segments=2), carrier_ring, w)
    # Side wings that close the vest.
    for s in (1, -1):
        lay_on(plate('wing', [(s * 0.110, 1.112, 0.01), (s * (half - 0.110), 1.112, 0.01), (s * (half - 0.110), 1.235, 0.01), (s * 0.110, 1.235, 0.01)], 0.012, 'carrier', y=-0.002, bevel=0.0030), carrier_ring, w)
        webbing_rows(min(s * 0.150, s * (half - 0.150)), max(s * 0.150, s * (half - 0.150)), (1.128, 1.166, 1.204), carrier_ring, w, lift=0.008)
    # Straps over the shoulders.
    shoulder_straps(0.050, 0.013)

    # In front: three magazines, a flat pocket above, a radio and small things.
    lift = 0.018
    webbing_rows(-0.120, 0.120, (1.110,), carrier_ring, w, lift=lift)
    for i, s in enumerate((-0.080, 0.0, 0.080)):
        lay_on(plate('magazine', [(s - 0.031, 1.150), (s + 0.031, 1.150), (s + 0.031, 1.292, 0.004), (s - 0.031, 1.300, 0.004)], 0.020, 'plastic', y=-0.0130, bevel=0.0030), carrier_ring, w, lift=lift)
        for dz in (0.0, 0.010):
            lay_on(box('magline', (0.050, 0.0220, 0.0030), (s, -0.0130, 1.270 + dz), 'plastic', bevel=0.0010), carrier_ring, w, lift=lift)
        pouch(s, 1.106, 1.250, 0.073, 0.027, 'carrier', carrier_ring, w, flap=0, lift=lift)
        lay_on(plate('bungee', [(s - 0.0045, 1.215), (s + 0.0045, 1.215), (s + 0.0045, 1.306), (s - 0.0045, 1.306)], 0.0036, 'webbing', y=-0.0285, bevel=0.0010), carrier_ring, w, lift=lift)
        lay_on(plate('pull', [(s - 0.010, 1.196, 0.004), (s + 0.010, 1.196, 0.004), (s + 0.010, 1.218, 0.004), (s - 0.010, 1.218, 0.004)], 0.0050, 'rubber', y=-0.0290, bevel=0.0014), carrier_ring, w, lift=lift)
        for dz in (0.024, 0.052):
            lay_on(plate('row', [(s - 0.035, 1.106 + dz), (s + 0.035, 1.106 + dz), (s + 0.035, 1.124 + dz), (s - 0.035, 1.124 + dz)], 0.0024, 'webbing', y=-0.0282, bevel=0), carrier_ring, w, lift=lift)
    pouch(0.0, 1.322, 1.392, 0.132, 0.014, 'carrier', carrier_ring, w, flap=0.32, lift=lift, clip=False)
    lay_on(plate('patch', [(-0.048, 1.330), (0.048, 1.330), (0.048, 1.362), (-0.048, 1.362)], 0.0030, 'badge', y=-0.0155, radius=0.003, bevel=0.0010), carrier_ring, w, lift=lift)
    # Radio on the left, with its aerial, and a medical pocket on the right.
    pouch(0.186, 1.120, 1.215, 0.060, 0.034, 'carrier', carrier_ring, w, flap=0, lift=0.010)
    lay_on(plate('radio', [(0.162, 1.170), (0.210, 1.170), (0.210, 1.252, 0.005), (0.162, 1.252, 0.005)], 0.026, 'plastic', y=-0.0175, bevel=0.0035, segments=2), carrier_ring, w, lift=0.010)
    root = around(carrier_ring, 0.174, 1.250, 0.026)
    bind(_ready(rod('aerial', root, root + Vector((0.004, 0.004, 0.150)), 0.0038, 'rubber', sides=8)), only('Spine2'))
    bind(_ready(rod('dial', around(carrier_ring, 0.198, 1.250, 0.026), around(carrier_ring, 0.198, 1.250, 0.026) + Vector((0, 0, 0.016)), 0.0062, 'plastic', sides=12)), only('Spine2'))
    pouch(-0.190, 1.116, 1.222, 0.076, 0.034, 'carrier', carrier_ring, w, flap=0.40, lift=0.010)
    # On the back: webbing, a flat pack and a drinking tube.
    webbing_rows(BACK - 0.110, BACK + 0.110, (1.106, 1.144), carrier_ring, w, lift=lift + 0.002)
    lay_on(plate('pack', [(BACK - 0.098, 1.176, 0.02), (BACK + 0.098, 1.176, 0.02), (BACK + 0.092, 1.402, 0.03), (BACK - 0.092, 1.402, 0.03)], 0.040, 'carrier', y=-0.0200, bevel=0.0110, segments=2), carrier_ring, w, lift=lift)
    lay_on(plate('packpocket', [(BACK - 0.078, 1.190, 0.015), (BACK + 0.078, 1.190, 0.015), (BACK + 0.078, 1.290, 0.015), (BACK - 0.078, 1.290, 0.015)], 0.018, 'carrier', y=-0.0460, bevel=0.0060, segments=2), carrier_ring, w, lift=lift)
    for ds in (-0.058, 0.058):
        lay_on(plate('packstrap', [(BACK + ds - 0.010, 1.176), (BACK + ds + 0.010, 1.176), (BACK + ds + 0.010, 1.402), (BACK + ds - 0.010, 1.402)], 0.0030, 'webbing', y=-0.0415, bevel=0.0008), carrier_ring, w, lift=lift)
    lay_on(plate('packpatch', [(BACK - 0.040, 1.330), (BACK + 0.040, 1.330), (BACK + 0.040, 1.376), (BACK - 0.040, 1.376)], 0.0030, 'badge', y=-0.0410, radius=0.003, bevel=0.0010), carrier_ring, w, lift=lift)


def belt():
    """The belt with its pouches."""
    hips = only('Hips')
    z = 1.020
    belt = [dict(c=(0, belt_ring(z)['y'], z + o), u=(1, 0, 0), v=(0, -1, 0), a=belt_ring(z)['a'] + g, b=belt_ring(z)['b'] + g, b2=belt_ring(z)['b2'] + g, p=2.6, f=0) for o, g in ((-0.024, -0.006), (-0.0225, 0.0030), (0.0225, 0.0030), (0.024, -0.006))]
    sleeve('belt', belt, 'webbing', hips, sides=48, smooth=30)
    lay_on(plate('buckle', [(-0.030, z - 0.023, 0.005), (0.030, z - 0.023, 0.005), (0.030, z + 0.023, 0.005), (-0.030, z + 0.023, 0.005)], 0.010, 'gunmetal', y=-0.0050, bevel=0.0025, segments=2), belt_ring, hips, lift=0.003)
    lay_on(plate('buckleslot', [(-0.012, z - 0.012, 0.003), (0.012, z - 0.012, 0.003), (0.012, z + 0.012, 0.003), (-0.012, z + 0.012, 0.003)], 0.003, 'plastic', y=-0.0110, bevel=0.0010), belt_ring, hips, lift=0.003)
    for s, wide, thick, low, high in ((0.150, 0.058, 0.028, -0.066, 0.030), (-0.140, 0.064, 0.030, -0.062, 0.028)) if STYLE == 'scout' else ((0.120, 0.058, 0.030, -0.070, 0.030), (0.190, 0.058, 0.030, -0.070, 0.030), (-0.130, 0.070, 0.034, -0.062, 0.028), (BACK - 0.080, 0.120, 0.044, -0.080, 0.036), (BACK + 0.080, 0.110, 0.040, -0.074, 0.034)):
        pouch(s, z + low, z + high, wide, thick, 'carrier', belt_ring, hips, flap=0.38, lift=0.004)


def around_length(z, ring_at=None):
    """Half the way round the body: from the chest to the middle of the back."""
    ring_at = ring_at or carrier_ring
    around(ring_at, 0, z, 0)
    return _arcs[(ring_at.__name__, round(z, 3))][1][-1]


def normals(path):
    out = []
    for i, p in enumerate(path):
        way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        out.append(way.cross(Vector((1, 0, 0))).normalized() * -1)
    return [n if n.z > -0.2 else n for n in out]


def ribbon(name, path, wide, thick, mat, weights):
    """A flat strap along a path that runs from front to back."""
    bm = bmesh.new()
    rows = []
    for p, n in zip(path, normals(path)):
        x = Vector((wide / 2, 0, 0))
        e = 0.18
        rows.append([bm.verts.new(p + q) for q in (-x - n * thick / 2, -x + n * thick * (0.5 - e), -x * 0.90 + n * thick / 2, x * 0.90 + n * thick / 2, x + n * thick * (0.5 - e), x - n * thick / 2)])
    for a, b in zip(rows, rows[1:]):
        for i in range(6):
            j = (i + 1) % 6
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1])
    return bind(kit._finish(bm, name, mat, smooth=40), weights)


# --- the head -----------------------------------------------------------------

def bump(x, z, at, size, high):
    return high * math.exp(-(((x - at[0]) / size[0]) ** 2 + ((z - at[1]) / size[1]) ** 2))


def head():
    base = JOINT['Head']
    on_head = only('Head')
    middle = Vector((0, base.y + 0.000, base.z))

    def mask_weights(p):
        return chain(p.z, 'Spine2', (JOINT['Neck'].z + 0.004, 0.030, 'Neck'), (base.z + 0.006, 0.034, 'Head'))

    # The face under a cloth mask: rings from the collar to the crown (height over the head joint).
    keys = [
        dict(at=-0.118, a=0.078, b=0.068, b2=0.074, y=0.022), dict(at=-0.095, a=0.076, b=0.068, b2=0.075, y=0.018), dict(at=-0.060, a=0.072, b=0.066, b2=0.074, y=0.010),
        dict(at=-0.030, a=0.069, b=0.068, b2=0.073, y=0.004), dict(at=-0.008, a=0.068, b=0.083, b2=0.075, y=0.000), dict(at=0.012, a=0.068, b=0.092, b2=0.080, y=-0.002),
        dict(at=0.040, a=0.071, b=0.094, b2=0.088, y=-0.002), dict(at=0.075, a=0.075, b=0.095, b2=0.094, y=-0.002), dict(at=0.110, a=0.077, b=0.096, b2=0.098, y=-0.002),
        dict(at=0.150, a=0.076, b=0.094, b2=0.096, y=-0.002), dict(at=0.185, a=0.066, b=0.080, b2=0.084, y=0.0), dict(at=0.212, a=0.042, b=0.050, b2=0.056, y=0.002), dict(at=0.222, a=0.010, b=0.012, b2=0.014, y=0.002),
    ]
    fine = STYLE == 'scout'
    if fine:
        # Seen without goggles: a jaw, cheekbones and a slimmer neck.
        slim = {-0.060: 0.062, -0.030: 0.058, -0.008: 0.0560, 0.012: 0.0590, 0.040: 0.0665, 0.075: 0.0735}
        keys = [{**k, 'a': slim.get(k['at'], k['a']), 'b': k['b'] - (0.004 if 0.02 < k['at'] < 0.12 else 0)} for k in keys]
    rows = blend_rings(keys, 54 if fine else 34)
    face = sleeve('mask', [dict(c=(0, middle.y + r['y'], base.z + r['at']), u=(1, 0, 0), v=(0, -1, 0), a=r['a'], b=r['b'], b2=r['b2'], p=2.15, f=0.9 if r['at'] < -0.03 else 0.45 if fine and r['at'] < 0.05 else 0.12) for r in rows], 'mask', mask_weights, sides=54 if fine else 30, crease=0.0045, seed=40)
    for v in face.data.vertices:
        if v.co.y > middle.y - 0.02:
            continue
        x, z = v.co.x, v.co.z - base.z
        out = bump(x, z, (0, 0.062), (0.013, 0.021), 0.021) + bump(x, z, (0, 0.082), (0.010, 0.022), 0.010)
        out += bump(x, z, (0, 0.028), (0.026, 0.010), 0.004) + bump(x, z, (0, -0.002), (0.022, 0.014), 0.007)
        out += bump(abs(x), z, (0.040, 0.070), (0.016, 0.014), 0.004) - bump(abs(x), z, (0.032, 0.094), (0.017, 0.012), 0.010)
        if fine:
            # The mouth under the cloth, the cloth drawn tight from the nose to the cheeks, and the sides of the nose.
            out += bump(x, z, (0, 0.022), (0.024, 0.007), 0.005) - bump(x, z, (0, 0.012), (0.026, 0.004), 0.003) + bump(x, z, (0, 0.058), (0.019, 0.013), 0.008)
            out -= bump(abs(x), z, (0.030, 0.045), (0.012, 0.018), 0.005)
        v.co.y -= out
    collar = [dict(c=(0, 0.012, 1.470), a=0.097, b=0.086, b2=0.090), dict(c=(0, 0.010, 1.492), a=0.087, b=0.080, b2=0.085), dict(c=(0, 0.007, 1.520), a=0.082, b=0.076, b2=0.081), dict(c=(0, 0.005, 1.527), a=0.078, b=0.072, b2=0.077), dict(c=(0, 0.005, 1.510), a=0.066, b=0.062, b2=0.066)]
    sleeve('collar', [{**r, 'u': (1, 0, 0), 'v': (0, -1, 0), 'f': 0.5} for r in collar], 'shirt', mask_weights, sides=32, crease=0.003, seed=41, closed=(False, False))

    if STYLE == 'scout':
        cap_and_scarf(middle, base, mask_weights, on_head)
        return
    if STYLE == 'breacher':
        face_shield(middle, base, on_head)
    else:
        goggles(middle, base, on_head)
    helmet(middle, base, on_head)


def goggles(middle, base, on_head):
    # Goggles: a wide curved lens in a frame, and the strap.
    def eye_ring(z):
        return dict(a=0.080, b=0.108, b2=0.100, y=0, p=2.3)
    z = base.z + 0.093
    before = set(kit.parts)
    outline = [(-0.076, z - 0.026, 0.014), (-0.026, z - 0.034, 0.012), (-0.010, z - 0.018, 0.008), (0.010, z - 0.018, 0.008), (0.026, z - 0.034, 0.012), (0.076, z - 0.026, 0.014), (0.080, z + 0.022, 0.014), (0.040, z + 0.032, 0.014), (-0.040, z + 0.032, 0.014), (-0.080, z + 0.022, 0.014)]
    lay_on(plate('frame', outline, 0.022, 'rubber', y=0.002, bevel=0.0040, segments=2), eye_ring, on_head, spacing=0.022)
    lay_on(plate('visor', [(x * 0.91, z + (h - z) * 0.80, r) for x, h, r in outline], 0.006, 'visor', y=-0.0100, bevel=0.0020), eye_ring, on_head, spacing=0.022)
    for s in (1, -1):
        lay_on(plate('goggleclip', [(s * 0.082 - 0.008, z - 0.014), (s * 0.082 + 0.008, z - 0.014), (s * 0.082 + 0.008, z + 0.016), (s * 0.082 - 0.008, z + 0.016)], 0.010, 'plastic', y=-0.004, radius=0.003, bevel=0.0020), eye_ring, on_head)
    for obj in [p for p in kit.parts if p not in before]:
        for v in obj.data.vertices:
            v.co.y += middle.y
    band = [dict(c=(0, middle.y + 0.002, z + o), u=(1, 0, 0), v=(0, -1, 0), a=0.0795 + g, b=0.0960 + g, b2=0.1010 + g, p=2.2, f=0) for o, g in ((-0.013, -0.004), (-0.012, 0.0022), (0.012, 0.0022), (0.013, -0.004))]
    sleeve('gogglestrap', band, 'webbing', on_head, sides=36, smooth=30)


def helmet(middle, base, on_head):
    # Helmet: a shell whose rim runs higher in front and over the ears.
    crown = Vector((0, middle.y + 0.004, base.z + 0.118))
    size = Vector((0.104, 0.126, 0.128))

    def shell(turn, up, out=0.0):
        """turn 0 is the front; up 1 is the top, 0 the rim."""
        rim = 0.012 + 0.012 * math.cos(turn) - 0.030 * step(-math.cos(turn), 0.15, 0.9) + 0.012 * math.exp(-((abs(math.sin(turn)) - 1) / 0.12) ** 2)
        angle = math.asin(max(-1, min(1, rim / size.z)))
        lift = angle + (math.pi / 2 - angle) * up
        c = math.cos(lift) ** 0.92 if lift < math.pi / 2 - 1e-6 else 0
        flat = 1 + 0.02 * math.cos(turn * 2)
        way = Vector((math.sin(turn) * c * flat, -math.cos(turn) * c, math.sin(lift)))
        n = Vector((way.x / size.x, way.y / size.y, way.z / size.z)).normalized()
        return crown + Vector((way.x * size.x, way.y * size.y, way.z * size.z)) + n * out

    bm = bmesh.new()
    sides, rows_up = 44, 15
    levels = [(-0.0, -0.010), (-0.0, -0.0035), (0.0, 0.0), (0.012, 0.0014), (0.03, 0.0)] + [(0.03 + 0.97 * (i / rows_up) ** 0.9, 0.0) for i in range(1, rows_up)]
    rings = [[bm.verts.new(shell(2 * math.pi * i / sides, u, o)) for i in range(sides)] for u, o in levels]
    top = bm.verts.new(shell(0, 1))
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            bm.faces.new((a[i], a[(i + 1) % sides], b[(i + 1) % sides], b[i]))
    for i in range(sides):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % sides], top))
    bm.faces.new(rings[0])
    bind(kit._finish(bm, 'helmet', 'helmet', smooth=50), on_head)

    def on_shell(obj, spacing=0.018):
        """Lay a flat part on the helmet. It was made with x = turn * 0.115, z = height on it from 0 to 0.16, -y = off it."""
        kit._cut_all(obj)
        kit._round_edges(obj)
        obj['bevel'] = 0.0
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        xs, zs = [v.co.x for v in mesh.verts], [v.co.z for v in mesh.verts]
        for low, high, normal in ((min(xs), max(xs), (1, 0, 0)), (min(zs), max(zs), (0, 0, 1))):
            n = int((high - low) / spacing)
            for i in range(1, n):
                bmesh.ops.bisect_plane(mesh, geom=[*mesh.verts, *mesh.edges, *mesh.faces], plane_co=Vector(normal) * (low + (high - low) * i / n), plane_no=normal, dist=1e-5)
        for v in mesh.verts:
            v.co = shell(v.co.x / 0.115, v.co.z / 0.16, -v.co.y)
        mesh.to_mesh(obj.data)
        mesh.free()
        obj['smooth'] = 40
        return bind(obj, on_head)
    if STYLE == 'breacher':
        on_shell(plate('browplate', [(-0.100, 0.020, 0.012), (0.100, 0.020, 0.012), (0.074, 0.062, 0.02), (-0.074, 0.062, 0.02)], 0.009, 'plastic', y=-0.0045, bevel=0.0025, segments=2))
        for s in (1, -1):
            c = s * math.pi / 2 * 0.115
            on_shell(plate('sideplate', [(c - 0.060, 0.010, 0.010), (c + 0.066, 0.010, 0.010), (c + 0.048, 0.080, 0.02), (c - 0.040, 0.080, 0.02)], 0.010, 'plastic', y=-0.0050, bevel=0.0030, segments=2))
        on_shell(plate('backpatch', [(0.3613 - 0.034, 0.040, 0.006), (0.3613 + 0.034, 0.040, 0.006), (0.3613 + 0.026, 0.080, 0.008), (0.3613 - 0.026, 0.080, 0.008)], 0.0030, 'badge', y=-0.0015, bevel=0.0010))
        return
    # Mount for night glasses in front, rails on the sides, soft patches, a light at the back.
    on_shell(plate('shroud', [(-0.019, 0.034, 0.004), (0.019, 0.034, 0.004), (0.016, 0.084, 0.008), (-0.016, 0.084, 0.008)], 0.009, 'plastic', y=-0.0045, bevel=0.0020, segments=2))
    on_shell(plate('shroudslot', [(-0.009, 0.042, 0.002), (0.009, 0.042, 0.002), (0.008, 0.070, 0.002), (-0.008, 0.070, 0.002)], 0.006, 'gunmetal', y=-0.0090, bevel=0.0012))
    for s in (1, -1):
        c = s * math.pi / 2 * 0.115
        on_shell(plate('siderail', [(c - 0.052, 0.020, 0.004), (c + 0.052, 0.020, 0.004), (c + 0.040, 0.044, 0.006), (c - 0.040, 0.044, 0.006)], 0.010, 'plastic', y=-0.0050, bevel=0.0022))
        for i in range(5):
            on_shell(box('railslot', (0.0085, 0.003, 0.0080), (c - 0.030 + i * 0.015, -0.0105, 0.031), 'rubber', bevel=0.0008))
        on_shell(plate('velcro', [(c - 0.036, 0.056, 0.008), (c + 0.036, 0.056, 0.008), (c + 0.026, 0.092, 0.010), (c - 0.026, 0.092, 0.010)], 0.0030, 'webbing', y=-0.0015, bevel=0.0010))
    on_shell(plate('backpatch', [(0.3613 - 0.034, 0.040, 0.006), (0.3613 + 0.034, 0.040, 0.006), (0.3613 + 0.026, 0.080, 0.008), (0.3613 - 0.026, 0.080, 0.008)], 0.0030, 'badge', y=-0.0015, bevel=0.0010))
    on_shell(plate('counterweight', [(0.3613 - 0.022, 0.010, 0.005), (0.3613 + 0.022, 0.010, 0.005), (0.3613 + 0.022, 0.034, 0.005), (0.3613 - 0.022, 0.034, 0.005)], 0.016, 'carrier', y=-0.0080, bevel=0.0040, segments=2))

    headset(middle, base, on_head)
    for s in (1, -1):
        bind(_ready(wire('chinstrap', curve([(s * 0.082, middle.y - 0.034, base.z + 0.110), (s * 0.077, middle.y - 0.042, base.z + 0.050), (s * 0.066, middle.y - 0.060, base.z + 0.006), (s * 0.034, middle.y - 0.090, base.z - 0.016), (0, middle.y - 0.100, base.z - 0.019)], 4), 0.0024, 'webbing', sides=6, flat=2.6)), on_head)


def headset(middle, base, on_head):
    """Ear cups and the microphone."""
    for s in (1, -1):
        ear = Vector((s * 0.076, middle.y + 0.010, base.z + 0.080))
        cup = bmesh.new()
        shape_rings = []
        for off, grow in ((0.0, 0.80), (0.006, 1.0), (0.020, 1.0), (0.028, 0.90), (0.032, 0.66), (0.0325, 0.30)):
            shape_rings.append([cup.verts.new(ear + Vector((s * off, math.cos(2 * math.pi * i / 20) * 0.029 * grow, math.sin(2 * math.pi * i / 20) * 0.037 * grow))) for i in range(20)])
        for a, b in zip(shape_rings, shape_rings[1:]):
            for i in range(20):
                cup.faces.new((a[i], a[(i + 1) % 20], b[(i + 1) % 20], b[i]))
        cup.faces.new(shape_rings[0])
        cup.faces.new(shape_rings[-1])
        bind(kit._finish(cup, 'earcup', 'plastic', smooth=45), on_head)
        bind(_ready(box('cuparm', (0.007, 0.012, 0.052), ear + Vector((s * 0.026, 0.004, 0.042)), 'gunmetal', bevel=0.0020, turn=(0, s * -0.10, 0))), on_head)
    bind(_ready(wire('microphone', curve([(0.104, middle.y - 0.010, base.z + 0.062), (0.100, middle.y - 0.050, base.z + 0.036), (0.070, middle.y - 0.094, base.z + 0.024), (0.036, middle.y - 0.116, base.z + 0.026)], 5), 0.0021, 'plastic', sides=8)), on_head)
    bind(_ready(rod('micfoam', (0.044, middle.y - 0.113, base.z + 0.0255), (0.020, middle.y - 0.118, base.z + 0.027), 0.0075, 'rubber', sides=12, chamfer=0.003)), on_head)


def face_shield(middle, base, on_head):
    """A thick curved window from the brow to the chin, in a frame."""
    def shield_ring(z):
        t = step(base.z + 0.05 - z, 0, 0.09)
        return dict(a=0.093 - 0.010 * t, b=0.128 - 0.006 * t, b2=0.100, y=0, p=2.35)
    z = base.z + 0.055
    before = set(kit.parts)
    outline = [(-0.104, z - 0.040, 0.03), (-0.066, z - 0.086, 0.03), (0.066, z - 0.086, 0.03), (0.104, z - 0.040, 0.03), (0.112, z + 0.072, 0.010), (-0.112, z + 0.072, 0.010)]
    lay_on(plate('visor', outline, 0.006, 'visor', y=0.0, bevel=0.0022, segments=2), shield_ring, on_head, spacing=0.018)
    low = [(-0.108, z - 0.036, 0.03), (-0.070, z - 0.092, 0.03), (0.070, z - 0.092, 0.03), (0.108, z - 0.036, 0.03), (0.100, z - 0.030, 0.02), (0.063, z - 0.074, 0.03), (-0.063, z - 0.074, 0.03), (-0.100, z - 0.030, 0.02)]
    lay_on(plate('shieldrim', low, 0.013, 'plastic', y=-0.001, bevel=0.0030, segments=2), shield_ring, on_head, spacing=0.018)
    lay_on(plate('shieldtop', [(-0.114, z + 0.058, 0.004), (0.114, z + 0.058, 0.004), (0.114, z + 0.080, 0.006), (-0.114, z + 0.080, 0.006)], 0.014, 'plastic', y=-0.001, bevel=0.0030, segments=2), shield_ring, on_head, spacing=0.018)
    for obj in [p for p in kit.parts if p not in before]:
        for v in obj.data.vertices:
            v.co.y += middle.y
    for s in (1, -1):
        hinge = Vector((s * 0.094, middle.y - 0.020, base.z + 0.128))
        bind(_ready(rod('hinge', hinge, hinge + Vector((s * 0.022, 0, 0)), 0.019, 'plastic', sides=20, chamfer=0.004)), on_head)
        bind(_ready(rod('hingebolt', hinge + Vector((s * 0.021, 0, 0)), hinge + Vector((s * 0.025, 0, 0)), 0.008, 'gunmetal', sides=6, chamfer=0.001)), on_head)


def cap_and_scarf(middle, base, mask_weights, on_head):
    # A scarf in thick folds, longer in front.
    rings = []
    for z, y, a, b, b2 in ((1.440, -0.010, 0.080, 0.086, 0.076), (1.446, -0.008, 0.108, 0.118, 0.098), (1.468, -0.002, 0.120, 0.120, 0.108), (1.486, 0.002, 0.110, 0.106, 0.102), (1.502, 0.004, 0.114, 0.110, 0.104), (1.526, 0.004, 0.108, 0.104, 0.100), (1.542, 0.004, 0.092, 0.092, 0.088), (1.536, 0.004, 0.076, 0.074, 0.074)):
        rings.append(dict(c=(0, y, z), u=(1, 0, 0), v=(0, -1, 0), a=a, b=b, b2=b2, p=2.1, f=1.0))
    sleeve('scarf', rings, 'scarf', mask_weights, sides=40, crease=0.011, seed=70, closed=(False, False))
    tail = [dict(c=(0.030 + dx, -0.122 - dy, z), u=(1, 0, 0.2), v=(0, -1, 0.2), a=a, b=0.011, p=2.6, f=0.9) for z, dx, dy, a in ((1.462, 0, -0.012, 0.030), (1.440, 0.004, 0.004, 0.040), (1.405, 0.010, 0.010, 0.046), (1.370, 0.014, 0.012, 0.050), (1.345, 0.016, 0.012, 0.048))]
    sleeve('scarftail', tail, 'scarf', torso_weights, sides=18, crease=0.006, seed=73)

    # Dark glasses.
    def eye_ring(z):
        return dict(a=0.080, b=0.104, b2=0.100, y=0, p=2.25)
    z = base.z + 0.090
    before = set(kit.parts)
    for s in (1, -1):
        lens = [(s * 0.007, z - 0.004, 0.004), (s * 0.018, z - 0.021, 0.008), (s * 0.052, z - 0.019, 0.012), (s * 0.066, z + 0.004, 0.008), (s * 0.064, z + 0.017, 0.004), (s * 0.008, z + 0.016, 0.004)]
        if s < 0:
            lens = lens[::-1]
        lay_on(plate('visor', lens, 0.004, 'visor', y=-0.004, bevel=0.0012), eye_ring, on_head, spacing=0.014)
    lay_on(plate('browbar', [(-0.072, z + 0.012, 0.003), (0.072, z + 0.012, 0.003), (0.072, z + 0.021, 0.003), (-0.072, z + 0.021, 0.003)], 0.008, 'plastic', y=-0.004, bevel=0.0018), eye_ring, on_head, spacing=0.016)
    for s in (1, -1):
        lay_on(plate('temple', [(s * 0.068, z + 0.010), (s * 0.150, z + 0.008), (s * 0.150, z + 0.016), (s * 0.068, z + 0.020)][::s], 0.005, 'plastic', y=-0.001, bevel=0.0014), eye_ring, on_head, spacing=0.016)
    for obj in [p for p in kit.parts if p not in before]:
        for v in obj.data.vertices:
            v.co.y += middle.y

    # The cap: a soft crown, a band, and a peak that curves down at its sides.
    crown = Vector((0, middle.y + 0.002, base.z + 0.122))
    size = Vector((0.0865, 0.1080, 0.1060))
    sides, rows = 40, 12

    def shell(turn, lift, out=0.0):
        c, h = math.cos(lift) ** 0.86, math.sin(lift)
        return crown + Vector((math.sin(turn) * c * (size.x + out), -math.cos(turn) * c * (size.y + out), h * (size.z + out)))
    bm = bmesh.new()
    rings = []
    for lift, out in [(-0.10, -0.006), (-0.10, 0.0022), (0.10, 0.0026), (0.11, 0.0004)] + [(0.11 + (math.pi / 2 - 0.13) * (i / rows), 0.0) for i in range(1, rows + 1)]:
        ring = []
        for i in range(sides):
            turn = 2 * math.pi * i / sides
            seam = 0.0016 * math.exp(-((math.sin(turn * 3) / 0.16) ** 2)) if lift > 0.12 else 0
            soft = 0.0035 * noise.noise(Vector((math.sin(turn) * 2.2, math.cos(turn) * 2.2, lift * 2.5))) if lift > 0.12 else 0
            ring.append(bm.verts.new(shell(turn, lift, out - seam + soft)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            bm.faces.new((a[i], a[(i + 1) % sides], b[(i + 1) % sides], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    bind(kit._finish(bm, 'cap', 'helmet', smooth=50), on_head)
    bind(_ready(rod('capbutton', crown + Vector((0, 0, size.z - 0.004)), crown + Vector((0, 0, size.z + 0.003)), 0.0075, 'helmet', sides=14, chamfer=0.002)), on_head)
    bm = bmesh.new()
    rows_out = []
    for k, (away, under) in enumerate(((-0.10, 0), (0.0, 0), (0.35, 0), (0.70, 0), (0.96, 0), (1.0, 0.0022), (0.96, 0.0044), (0.70, 0.0044), (0.35, 0.0044), (0.0, 0.0044), (-0.10, 0.0044))):
        row = []
        for i in range(19):
            turn = -1.12 + 2.24 * i / 18
            start = shell(turn, -0.02, 0.001)
            reach = 0.080 * (1 - (abs(turn) / 1.12) ** 2.6)
            row.append(bm.verts.new(start + Vector((math.sin(turn) * 0.25, -1, 0)) * reach * away + Vector((0, 0, -0.012 * max(0, away) ** 1.4 - 0.55 * start.x * start.x * 2.6 * max(0, away) - under))))
        rows_out.append(row)
    for a, b in zip(rows_out, rows_out[1:]):
        for i in range(18):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bind(kit._finish(bm, 'peak', 'helmet', smooth=50), on_head)
    patch = plate('cappatch', [(-0.024, 0, 0.003), (0.024, 0, 0.003), (0.024, 0.026, 0.003), (-0.024, 0.026, 0.003)], 0.0030, 'badge', bevel=0.0010)
    kit._cut_all(patch)
    kit._round_edges(patch)
    patch['bevel'] = 0.0
    split = bmesh.new()
    split.from_mesh(patch.data)
    for i in range(-3, 4):
        bmesh.ops.bisect_plane(split, geom=[*split.verts, *split.edges, *split.faces], plane_co=(i * 0.006, 0, 0), plane_no=(1, 0, 0), dist=1e-5)
        bmesh.ops.bisect_plane(split, geom=[*split.verts, *split.edges, *split.faces], plane_co=(0, 0, 0.013 + i * 0.004), plane_no=(0, 0, 1), dist=1e-5)
    split.to_mesh(patch.data)
    split.free()
    for v in patch.data.vertices:
        lift = 0.22 + v.co.z / size.z
        v.co = shell(v.co.x / size.y, lift, 0.0030 - v.co.y)
    bind(patch, on_head)

    headset(middle, base, on_head)
    arch = [shell(math.pi / 2, 0.20, 0.006), shell(math.pi / 2, 0.6, 0.007), shell(math.pi / 2, 1.1, 0.007), crown + Vector((0, 0, size.z + 0.008)), shell(-math.pi / 2, 1.1, 0.007), shell(-math.pi / 2, 0.6, 0.007), shell(-math.pi / 2, 0.20, 0.006)]
    bind(_ready(wire('headband', curve(arch, 5), 0.0036, 'plastic', sides=8, flat=2.8)), on_head)


# --- its own surfaces ---------------------------------------------------------

def cloth_surfaces():
    cloth = dict(metal=0.0, wear=0.0, under=(0.3, 0.3, 0.27), under_rough=0.9)
    kit.SURFACES.update({
        'shirt': dict(a=(0.118, 0.112, 0.074), b=(0.096, 0.092, 0.060), rough=0.86, bump=0.25, kind='cloth', **cloth),
        'trousers': dict(a=(0.118, 0.112, 0.074), b=(0.052, 0.058, 0.036), c=(0.215, 0.180, 0.120), d=(0.028, 0.027, 0.022), rough=0.86, bump=0.25, kind='camo', **cloth),
        'helmet': dict(a=(0.118, 0.112, 0.074), b=(0.052, 0.058, 0.036), c=(0.215, 0.180, 0.120), d=(0.028, 0.027, 0.022), rough=0.80, bump=0.25, kind='camo', **cloth),
        'mask': dict(a=(0.052, 0.054, 0.054), b=(0.040, 0.042, 0.042), rough=0.90, bump=0.25, kind='cloth', **cloth),
        'carrier': dict(a=(0.040, 0.039, 0.034), b=(0.031, 0.030, 0.027), rough=0.82, bump=0.5, kind='nylon', metal=0.0, wear=0.55, under=(0.13, 0.13, 0.11), under_rough=0.9),
        'webbing': dict(a=(0.030, 0.030, 0.028), b=(0.023, 0.023, 0.021), rough=0.80, bump=0.6, kind='nylon', metal=0.0, wear=0.55, under=(0.11, 0.11, 0.09), under_rough=0.9),
        'thread': dict(a=(0.030, 0.031, 0.028), b=(0.024, 0.025, 0.022), rough=0.85, bump=0.2, kind='grain', metal=0.0, wear=0.0, under=(0.1, 0.1, 0.1), under_rough=0.9),
        'badge': dict(a=(0.42, 0.125, 0.030), b=(0.35, 0.10, 0.025), rough=0.80, bump=0.4, kind='nylon', metal=0.0, wear=0.3, under=(0.5, 0.25, 0.12), under_rough=0.9),
        'glove': dict(a=(0.110, 0.080, 0.046), b=(0.080, 0.058, 0.034), rough=0.74, bump=0.35, kind='cloth', **cloth),
        'leather': dict(a=(0.085, 0.062, 0.042), b=(0.060, 0.044, 0.030), rough=0.62, bump=0.4, kind='grain', metal=0.0, wear=0.5, under=(0.19, 0.15, 0.11), under_rough=0.75),
        'plastic': dict(a=(0.032, 0.034, 0.033), b=(0.042, 0.044, 0.042), rough=0.55, bump=0.2, kind='grain', metal=0.0, wear=0.65, under=(0.14, 0.14, 0.13), under_rough=0.5),
        'visor': dict(a=(0.050, 0.026, 0.010), b=(0.030, 0.016, 0.008), rough=0.08, bump=0.0, metal=0.75, wear=0.0, under=(0.1, 0.1, 0.1), under_rough=0.1),
    })


    if STYLE == 'scout':
        sand, brown = dict(a=(0.300, 0.236, 0.152), b=(0.250, 0.195, 0.124)), dict(a=(0.120, 0.098, 0.068), b=(0.092, 0.074, 0.050))
        slate, green = dict(a=(0.066, 0.070, 0.072), b=(0.050, 0.053, 0.055), kind='cloth'), dict(a=(0.094, 0.098, 0.060), b=(0.072, 0.076, 0.046))
        looks = dict(shirt=sand, trousers=slate, helmet={**brown, 'kind': 'cloth'}, mask=dict(a=(0.066, 0.060, 0.050), b=(0.050, 0.045, 0.038)), carrier=green, webbing=dict(a=(0.070, 0.066, 0.044), b=(0.054, 0.050, 0.034)),
                     glove=dict(a=(0.048, 0.047, 0.045), b=(0.034, 0.033, 0.032)), leather=dict(a=(0.150, 0.096, 0.052), b=(0.110, 0.070, 0.038)), visor=dict(a=(0.020, 0.022, 0.026), b=(0.014, 0.015, 0.018)), badge=dict(a=(0.06, 0.20, 0.23), b=(0.05, 0.16, 0.19)))
        kit.SURFACES['scarf'] = {**kit.SURFACES['shirt'], 'a': (0.105, 0.150, 0.150), 'b': (0.074, 0.108, 0.110), 'rough': 0.92}
    elif STYLE == 'breacher':
        navy = dict(a=(0.044, 0.052, 0.068), b=(0.033, 0.039, 0.052), kind='cloth')
        looks = dict(shirt=navy, trousers=navy, helmet=dict(a=(0.050, 0.054, 0.060), b=(0.038, 0.041, 0.046), rough=0.62, kind='grain', wear=0.6, under=(0.17, 0.17, 0.17), under_rough=0.5), mask=dict(a=(0.030, 0.031, 0.033), b=(0.022, 0.023, 0.025)),
                     carrier=dict(a=(0.030, 0.032, 0.036), b=(0.022, 0.024, 0.027)), webbing=dict(a=(0.022, 0.023, 0.025), b=(0.016, 0.017, 0.019)), glove=dict(a=(0.044, 0.045, 0.048), b=(0.031, 0.032, 0.034)),
                     leather=dict(a=(0.038, 0.036, 0.034), b=(0.026, 0.025, 0.024)), plastic=dict(a=(0.046, 0.049, 0.054), b=(0.060, 0.063, 0.069)), visor=dict(a=(0.030, 0.036, 0.046), b=(0.022, 0.026, 0.034)), badge=dict(a=(0.46, 0.44, 0.38), b=(0.38, 0.36, 0.31)))
    else:
        return
    for name, look in looks.items():
        kit.SURFACES[name] = {**kit.SURFACES[name], **look}


def take_off(whole, name):
    """Move the points marked `name` to a mesh of their own."""
    top = whole.copy()
    top.data = whole.data.copy()
    top.name = top.data.name = name
    bpy.context.scene.collection.objects.link(top)
    for obj, keep in ((whole, 0), (top, 1)):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        mark = bm.verts.layers.float[name]
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if round(v[mark]) != keep], context='VERTS')
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.attributes.remove(obj.data.attributes[name])
    return top


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = args[args.index('--out') + 1] if '--out' in args else bpy.app.tempdir
    global STYLE
    STYLE = next((a for a in args if a in ('scout', 'breacher')), 'ranger')
    random.seed(3)
    kit.reset()
    kit.EDGE, kit.DIRT, kit.SHADE = 0.0016, 0.2, 0.5
    cloth_surfaces()
    body()
    armour()
    rest = set(kit.parts)
    head()
    for part in kit.parts:
        # Armour on the shoulders and neck would fill the corner of the screen in first person.
        if part not in rest or part.name.startswith(('shoulderp', 'neckguard')):
            mark = part.data.attributes.new('head', 'FLOAT', 'POINT')
            mark.data.foreach_set('value', [1.0] * len(part.data.vertices))
    counts = {}
    for part in kit.parts:
        kit._cut_all(part)
        kit._round_edges(part)
        part['bevel'] = 0.0
        name = part.name.split('.')[0]
        counts[name] = counts.get(name, 0) + sum(len(f.vertices) - 2 for f in part.data.polygons)
    print('MOUNT', sorted(counts.items(), key=lambda c: -c[1])[:26])
    whole = kit.join(STYLE)
    print('MOUNT triangles', len(whole.data.polygons), 'size', [round(v, 3) for v in whole.dimensions])
    if '--count' in args:
        return
    if '--draft' not in args:
        kit.unwrap(whole, margin=0.0015, angle=66, finer={'glove': 2.0, 'shirt': 1.15})
        kit.bake(whole, 2048, out)
        for name in ('limb', 'fold'):
            if name in whole.data.attributes:
                whole.data.attributes.remove(whole.data.attributes[name])
        # The game hides the mesh called "head" in first person.
        top = take_off(whole, 'head')
        rig = build_rig()
        for mesh in (whole, top):
            mesh.parent = rig
            mod = mesh.modifiers.new('rig', 'ARMATURE')
            mod.object = rig
        kit.export(os.path.join(CHARACTERS, STYLE + '.glb'), 84, export_influence_nb=4, export_animations=False, export_def_bones=False)
        rig.hide_render = True
    if '--face' in args:
        kit.picture(os.path.join(out, f'{STYLE}_face.png'), [o for o in bpy.context.scene.objects if o.type == 'MESH'], direction=(0.6, -1, 0.05), size=(700, 700), samples=10, look=(0, 0, 1.56), span=0.5, sky=0.9)
        return
    views = [('front', (0.25, -1, 0.12)), ('back', (-0.5, 1, 0.15))]
    for name, way in views:
        kit.picture(os.path.join(out, f'{STYLE}_{name}.png'), [o for o in bpy.context.scene.objects if o.type == 'MESH'], direction=way, size=(760, 860), samples=10, sky=0.9)
    kit.picture(os.path.join(out, f'{STYLE}_face.png'), [o for o in bpy.context.scene.objects if o.type == 'MESH'], direction=(0.45, -1, 0.08), size=(700, 700), samples=10, look=(0, 0, 1.52), span=0.56, sky=0.9)


if __name__ == '__main__':
    main()
