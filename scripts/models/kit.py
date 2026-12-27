"""Shapes, surfaces and baking for the game's own models. Runs inside Blender.

Metres everywhere. A weapon points along +X with +Z up and its right side at -Y;
the glTF export turns that into the game's axes (see src/weapon/weaponModel.ts).
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

parts = []


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts.clear()
    holes.clear()


# --- shapes -------------------------------------------------------------------

def _finish(bm, name, mat, bevel=0.0, segments=1, smooth=35, keep=True, limit=30):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        mesh.materials.append(material(mat))
    obj['bevel'], obj['segments'], obj['smooth'], obj['limit'] = bevel, segments, smooth, limit
    if keep:
        parts.append(obj)
    return obj


def fillet(points, radius, steps=3):
    """Round the corners of a flat outline. A point may carry its own radius: (x, z, r)."""
    out = []
    n = len(points)
    for i, p in enumerate(points):
        r = p[2] if len(p) > 2 else radius
        here = Vector(p[:2])
        a = Vector(points[i - 1][:2]) - here
        b = Vector(points[(i + 1) % n][:2]) - here
        if r <= 0 or a.length < 1e-6 or b.length < 1e-6:
            out.append(tuple(here))
            continue
        angle = a.angle(b)
        if angle > math.pi - 0.05:
            out.append(tuple(here))
            continue
        back = min(r / math.tan(angle / 2), a.length * 0.48, b.length * 0.48)
        start, end = here + a.normalized() * back, here + b.normalized() * back
        for s in range(steps + 1):
            t = s / steps
            out.append(tuple(start.lerp(here, t).lerp(here.lerp(end, t), t)))
    return out


def plate(name, points, width, mat, y=0.0, radius=0.0, bevel=0.0012, steps=3, axis='y', **kw):
    """A flat outline with thickness. The outline is in XZ for axis y, XY for z, YZ for x."""
    outline = fillet(points, radius, steps)
    bm = bmesh.new()
    rings = []
    for side in (-0.5, 0.5):
        off = y + side * width
        if axis == 'y':
            co = [(a, off, b) for a, b in outline]
        elif axis == 'z':
            co = [(a, b, off) for a, b in outline]
        else:
            co = [(off, a, b) for a, b in outline]
        rings.append([bm.verts.new(c) for c in co])
    n = len(outline)
    bm.faces.new(rings[0])
    bm.faces.new(reversed(rings[1]))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((rings[0][i], rings[1][i], rings[1][j], rings[0][j]))
    return _finish(bm, name, mat, bevel, **kw)


def box(name, size, at, mat, bevel=0.001, turn=(0, 0, 0), **kw):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    m = Matrix.Translation(at) @ Matrix.Rotation(turn[2], 4, 'Z') @ Matrix.Rotation(turn[1], 4, 'Y') @ Matrix.Rotation(turn[0], 4, 'X')
    bmesh.ops.transform(bm, matrix=m @ Matrix.Diagonal((*size, 1)), verts=bm.verts)
    return _finish(bm, name, mat, bevel, **kw)


def lathe(name, profile, mat, at=(0, 0, 0), axis='x', sides=20, bevel=0.0, **kw):
    """Spin (along, radius) pairs around an axis. A radius of 0 closes the end. A profile that ends where it began makes a ring with a hole."""
    bm = bmesh.new()
    rings = []
    is_ring = profile[0] == profile[-1]
    if is_ring:
        profile = profile[:-1]
    for along, r in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new((along, 0, 0))])
        else:
            rings.append([bm.verts.new((along, r * math.cos(2 * math.pi * i / sides), r * math.sin(2 * math.pi * i / sides))) for i in range(sides)])
    for a, b in zip(rings, rings[1:] + (rings[:1] if is_ring else [])):
        for i in range(sides):
            j = (i + 1) % sides
            quad = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            unique = list(dict.fromkeys(quad))
            if len(unique) > 2:
                bm.faces.new(unique)
    for ring in () if is_ring else (rings[0], rings[-1]):
        if len(ring) > 2:
            bm.faces.new(ring)
    turn = {'x': Matrix(), 'y': Matrix.Rotation(math.pi / 2, 4, 'Z'), 'z': Matrix.Rotation(-math.pi / 2, 4, 'Y')}[axis] if isinstance(axis, str) else Vector((1, 0, 0)).rotation_difference(Vector(axis)).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ turn, verts=bm.verts)
    return _finish(bm, name, mat, bevel, **kw)


def rod(name, a, b, r, mat, sides=16, chamfer=0.0008, **kw):
    a, b = Vector(a), Vector(b)
    length = (b - a).length
    c = min(chamfer, r * 0.4)
    return lathe(name, [(0, 0), (0, r - c), (c, r), (length - c, r), (length, r - c), (length, 0)], mat, a, (b - a).normalized(), sides, **kw)


def pipe(name, a, b, outer, inner, mat, sides=20, chamfer=0.0008, depth=None, **kw):
    """A tube you can look into from its `b` end."""
    a, b = Vector(a), Vector(b)
    n = (b - a).length
    c = chamfer
    d = n - (depth or min(n * 0.9, inner * 8))
    return lathe(name, [(0, 0), (0, outer - c), (c, outer), (n - c, outer), (n, outer - c), (n, inner + c * 0.5), (n - c, inner), (d, inner), (d, 0)], mat, a, (b - a).normalized(), sides, **kw)


def loft(name, sections, mat, sides=20, bevel=0.0, smooth=50, **kw):
    """Skin over sections {at: (x, y, z), w: width, h: height, p: squareness (2 = ellipse), turn: tilt}.

    Each section stands across the direction `turn` (radians up from +X) in the XZ plane.
    """
    bm = bmesh.new()
    rings = []
    for s in sections:
        x, y, z = s['at']
        turn = s.get('turn', 0)
        p = s.get('p', 2.6)
        up = Vector((-math.sin(turn), 0, math.cos(turn)))
        ring = []
        for i in range(sides):
            t = 2 * math.pi * (i + 0.5) / sides
            c, d = math.cos(t), math.sin(t)
            a = math.copysign(abs(c) ** (2 / p), c) * s['w'] / 2
            b = math.copysign(abs(d) ** (2 / p), d) * s['h'] / 2
            if 'taper' in s:
                a *= 1 + s['taper'] * b / (s['h'] / 2)
            ring.append(bm.verts.new(Vector((x, y + a, z)) + up * b))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return _finish(bm, name, mat, bevel, smooth=smooth, **kw)


def curve(points, steps=6):
    """A smooth line through points (Catmull-Rom)."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for s in range(steps):
            t = s / steps
            a, b, c, d = p[i - 1:i + 3]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [*out, p[-2]]


def wire(name, points, r, mat, sides=8, flat=1.0, **kw):
    """A bent bar through points; `flat` squeezes it along Y or widens it."""
    pts = [Vector(p) for p in points]
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        ahead = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = Vector((0, 1, 0)) if abs(ahead.y) < 0.9 else Vector((1, 0, 0))
        side = (side - ahead * side.dot(ahead)).normalized()
        up = ahead.cross(side)
        rings.append([bm.verts.new(p + side * r * flat * math.cos(2 * math.pi * k / sides) + up * r * math.sin(2 * math.pi * k / sides)) for k in range(sides)])
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return _finish(bm, name, mat, 0, smooth=60, **kw)


def screw(at, side, r=0.003, mat='steel', slot=True):
    """A screw head on the left (+1) or right (-1) side."""
    x, y, z = at
    rod('screw', (x, y - side * 0.001, z), (x, y + side * 0.0011, z), r, mat, sides=12, chamfer=0.0005)
    if slot:
        box('slot', (r * 1.5, 0.0004, r * 0.28), (x, y + side * 0.00115, z), 'hole', bevel=0, turn=(0, 0.6, 0))


holes = {}


def cut(obj, *cutters):
    """Take shapes out of a part; it happens all at once in `join`."""
    for cutter in cutters:
        if cutter in parts:
            parts.remove(cutter)
    holes.setdefault(obj.name, []).extend(cutters)
    return obj


def _cut_all(obj):
    cutters = holes.pop(obj.name, None)
    if not cutters:
        return
    together = bmesh.new()
    for cutter in cutters:
        together.from_mesh(cutter.data)
        bpy.data.objects.remove(cutter)
    mesh = bpy.data.meshes.new('cutter')
    together.to_mesh(mesh)
    together.free()
    tool = bpy.data.objects.new('cutter', mesh)
    bpy.context.scene.collection.objects.link(tool)
    mod = obj.modifiers.new('cut', 'BOOLEAN')
    mod.object, mod.operation, mod.solver = tool, 'DIFFERENCE', 'EXACT'
    mod.use_self = True
    result = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    obj.modifiers.clear()
    surface = obj.data.materials[0]
    obj.data = result
    # The cutters bring an empty material along.
    for polygon in result.polygons:
        polygon.material_index = 0
    result.materials.clear()
    result.materials.append(surface)
    bpy.data.objects.remove(tool)


def _round_edges(obj):
    """Bevel the sharp edges."""
    if obj['bevel'] <= 0:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.003, verts=bm.verts, edges=bm.edges)
    limit = math.radians(obj['limit'])
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > limit]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=obj['bevel'], segments=obj['segments'], profile=0.5, affect='EDGES', clamp_overlap=True)
    bm.to_mesh(obj.data)
    bm.free()


def slot(x0, x1, z0, z1, width=0.2, y=0.0, radius=0.004, axis='y'):
    """A rounded hole to `cut` with."""
    return plate('cutter', [(x0, z0), (x1, z0), (x1, z1), (x0, z1)], width, None, y=y, radius=radius, bevel=0, keep=False, axis=axis)


def rail(x0, x1, z, mat, width=0.021, pitch=0.01):
    """A sight rail with its teeth, standing on `z`."""
    plate('rail', [(-width * 0.36, z - 0.002), (width * 0.36, z - 0.002), (width * 0.36, z + 0.003), (-width * 0.36, z + 0.003)], x1 - x0, mat, y=(x0 + x1) / 2, axis='x', bevel=0.0004)
    n = int((x1 - x0) / pitch)
    step = (x1 - x0) / n
    w = width / 2
    for i in range(n):
        x = x0 + step * (i + 0.5)
        plate('tooth', [(-w * 0.72, z + 0.0028), (w * 0.72, z + 0.0028), (w, z + 0.0048), (w * 0.8, z + 0.0075), (-w * 0.8, z + 0.0075), (-w, z + 0.0048)], step * 0.56, mat, y=x, axis='x', bevel=0.0004)


# --- surfaces -----------------------------------------------------------------

# base colour, second colour, roughness, metal, how worn the edges are, colour under the wear, bump, kind
# a, b: the two colours it varies between. under: what shows where it is worn.
# stain: how much the shine changes from place to place. rust, dust, scratch: how much of each.
# Steel is all metal, and dark steel is a little lighter than in life, because the game's shade is deep.
SURFACES = {
    'gunmetal': dict(a=(0.250, 0.253, 0.262), b=(0.335, 0.335, 0.338), rough=0.50, metal=1.0, wear=1.0, under=(0.52, 0.50, 0.47), under_rough=0.30, bump=0.16, kind='steel', stain=0.17, rust=0.25, dust=0.8, scratch=0.7),
    'blued': dict(a=(0.185, 0.198, 0.232), b=(0.270, 0.276, 0.296), rough=0.36, metal=1.0, wear=0.95, under=(0.54, 0.52, 0.49), under_rough=0.26, bump=0.10, kind='steel', stain=0.20, rust=0.25, dust=0.7, scratch=0.7),
    'steel': dict(a=(0.46, 0.45, 0.44), b=(0.33, 0.325, 0.32), rough=0.32, metal=1.0, wear=0.5, under=(0.62, 0.61, 0.59), under_rough=0.20, bump=0.12, kind='steel', stain=0.16, rust=0.35, dust=0.7, scratch=0.5),
    'blade': dict(a=(0.270, 0.274, 0.286), b=(0.350, 0.351, 0.357), rough=0.46, metal=1.0, wear=1.0, under=(0.58, 0.57, 0.55), under_rough=0.24, bump=0.14, kind='steel', stain=0.17, rust=0.35, dust=0.5, scratch=1.0),
    'edge': dict(a=(0.62, 0.62, 0.61), b=(0.50, 0.50, 0.50), rough=0.24, metal=1.0, wear=0.3, under=(0.7, 0.7, 0.7), under_rough=0.18, bump=0.10, kind='steel', stain=0.10, rust=0.1, dust=0.2, scratch=0.6),
    'wood': dict(a=(0.190, 0.072, 0.026), b=(0.092, 0.031, 0.012), rough=0.38, metal=0.0, wear=0.8, under=(0.40, 0.235, 0.115), under_rough=0.72, bump=0.35, kind='wood', stain=0.16, dust=0.8, scratch=0.7),
    'polymer': dict(a=(0.044, 0.045, 0.047), b=(0.060, 0.060, 0.061), rough=0.60, metal=0.0, wear=0.6, under=(0.115, 0.113, 0.108), under_rough=0.38, bump=0.34, kind='grain', stain=0.14, dust=0.9, scratch=0.6),
    'bakelite': dict(a=(0.200, 0.052, 0.017), b=(0.075, 0.018, 0.009), rough=0.30, metal=0.0, wear=0.6, under=(0.34, 0.15, 0.07), under_rough=0.55, bump=0.08, kind='marble', stain=0.16, dust=0.8, scratch=0.8),
    'sand': dict(a=(0.35, 0.265, 0.17), b=(0.29, 0.215, 0.135), rough=0.62, metal=0.0, wear=0.6, under=(0.48, 0.40, 0.29), under_rough=0.42, bump=0.30, kind='grain', stain=0.14, dust=0.8, scratch=0.6),
    'ranger': dict(a=(0.118, 0.122, 0.084), b=(0.088, 0.093, 0.064), rough=0.60, metal=0.0, wear=0.65, under=(0.235, 0.235, 0.190), under_rough=0.40, bump=0.32, kind='grain', stain=0.14, dust=1.0, scratch=0.7),
    'olive': dict(a=(0.098, 0.105, 0.046), b=(0.066, 0.071, 0.031), rough=0.56, metal=0.0, wear=1.0, under=(0.46, 0.44, 0.41), under_rough=0.34, under_metal=1.0, bump=0.14, kind='paint', stain=0.16, rust=0.5, dust=1.0, scratch=0.9),
    'rubber': dict(a=(0.034, 0.034, 0.035), b=(0.050, 0.049, 0.048), rough=0.86, metal=0.0, wear=0.35, under=(0.095, 0.093, 0.088), under_rough=0.7, bump=0.40, kind='grain', stain=0.10, dust=1.0, scratch=0.2),
    'stripe': dict(a=(0.62, 0.36, 0.05), b=(0.48, 0.27, 0.04), rough=0.55, metal=0.0, wear=1.0, under=(0.14, 0.14, 0.09), under_rough=0.5, bump=0.06, stain=0.12, dust=0.9, scratch=0.9),
    'white': dict(a=(0.72, 0.72, 0.66), b=(0.55, 0.55, 0.50), rough=0.55, metal=0.0, wear=0.6, under=(0.12, 0.125, 0.07), under_rough=0.5, bump=0.0, stain=0.1, dust=0.8, scratch=1.0),
    'glass': dict(a=(0.030, 0.055, 0.075), b=(0.02, 0.04, 0.06), rough=0.06, metal=0.6, wear=0.0, under=(0.1, 0.1, 0.1), under_rough=0.1, bump=0.0),
    'stamp': dict(a=(0.42, 0.40, 0.35), b=(0.20, 0.19, 0.17), rough=0.8, metal=0.0, wear=0.0, under=(0, 0, 0), under_rough=1, bump=0.0, dust=0.6),
    'hole': dict(a=(0.004, 0.004, 0.004), b=(0.006, 0.006, 0.006), rough=0.9, metal=0.0, wear=0.0, under=(0, 0, 0), under_rough=1, bump=0.0),
}
DUST = (0.150, 0.122, 0.086)
RUST = (0.150, 0.052, 0.020)


def material(name):
    found = bpy.data.materials.get(name)
    return found or _build_surface(name, SURFACES[name])


class Nodes:
    """Short names for building a node tree."""

    def __init__(self, tree):
        self.tree = tree

    def add(self, kind, out=0, **inputs):
        node = self.tree.nodes.new(kind)
        for key, value in inputs.items():
            if hasattr(node, key) and key not in node.inputs:
                setattr(node, key, value)
                continue
            socket = node.inputs[int(key[1:])] if key[0] == 'i' and key[1:].isdigit() else node.inputs[key]
            self.put(value, socket)
        return node.outputs[out]

    def put(self, value, socket):
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        elif isinstance(value, tuple) and len(value) == 3 and socket.type == 'RGBA':
            socket.default_value = (*value, 1)
        else:
            socket.default_value = value

    def math(self, op, a, b=0.0, clamp=False):
        return self.add('ShaderNodeMath', operation=op, use_clamp=clamp, i0=a, i1=b)

    def mix(self, t, a, b):
        node = self.tree.nodes.new('ShaderNodeMix')
        node.data_type = 'RGBA'
        self.put(t, node.inputs[0])
        self.put(a, node.inputs[6])
        self.put(b, node.inputs[7])
        return node.outputs[2]

    def blend(self, t, a, b):
        node = self.tree.nodes.new('ShaderNodeMix')
        self.put(t, node.inputs[0])
        self.put(a, node.inputs[2])
        self.put(b, node.inputs[3])
        return node.outputs[0]

    def noise(self, at, scale, detail=4.0, rough=0.6):
        return self.add('ShaderNodeTexNoise', Vector=at, Scale=scale, Detail=detail, Roughness=rough)

    def ramp(self, value, low, high):
        node = self.tree.nodes.new('ShaderNodeMapRange')
        node.interpolation_type = 'SMOOTHSTEP'
        self.put(value, node.inputs[0])
        node.inputs[1].default_value, node.inputs[2].default_value = low, high
        return node.outputs[0]


def _creases(n):
    """Fine creases that run round a sleeve; soldier.py gives each point its place on the limb."""
    limb = n.add('ShaderNodeAttribute', out=1, attribute_name='limb')
    fold = n.add('ShaderNodeAttribute', out=2, attribute_name='fold')
    place = n.add('ShaderNodeMapping', Vector=limb, Scale=(1.1, 1.1, 24))
    warp = n.add('ShaderNodeTexNoise', out=1, Vector=place, Scale=0.7, Detail=2.0)
    bent = n.add('ShaderNodeVectorMath', operation='ADD', i0=place, i1=n.add('ShaderNodeVectorMath', operation='MULTIPLY', i0=warp, i1=(1.2, 1.2, 4.0)))
    lines = n.math('ABSOLUTE', n.math('SUBTRACT', n.noise(bent, 1.0, 3, 0.45), 0.5))
    ridge = n.math('SUBTRACT', 1.0, n.math('MULTIPLY', lines, 5.0), True)
    return n.blend(n.math('MINIMUM', fold, 1.0), 0.5, ridge)


def _camo(n, place, s):
    """Broken shapes in four colours, longer sideways than high."""
    wide = n.add('ShaderNodeMapping', Vector=place, Scale=(0.75, 0.75, 1.35))

    def shapes(scale, shift, low, high):
        moved = n.add('ShaderNodeMapping', Vector=wide, Location=shift)
        ragged = n.add('ShaderNodeTexNoise', Vector=moved, Scale=scale, Detail=5.0, Roughness=0.62, Distortion=0.7)
        return n.ramp(ragged, low, high)
    color = n.mix(shapes(11, (0, 0, 0), 0.515, 0.535), s['a'], s['b'])
    color = n.mix(shapes(15, (4, 2, 7), 0.575, 0.595), color, s['c'])
    return n.mix(shapes(19, (9, 5, 1), 0.610, 0.630), color, s['d'])


# How wide the rounded, worn edges are; set per model.
EDGE = 0.0012
# How dark corners get. Less on things that bend, where a corner may open up.
DIRT = 0.55
SHADE = 0.85


def _build_surface(name, s):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    n = Nodes(tree)
    place = n.add('ShaderNodeTexCoord', out=3)
    kind = s.get('kind')

    big = n.noise(place, 28)
    fine = n.noise(place, 260, 5)
    spots = n.ramp(big, 0.38, 0.64)
    height = fine
    color = n.mix(spots, s['a'], s['b'])
    if kind == 'wood':
        # Long flame-shaped rings, dark pores along the grain, and darker streaks of old oil.
        along = n.add('ShaderNodeMapping', Vector=place, Scale=(1.5, 34, 34))
        warp = n.noise(along, 2.2, 5, 0.55)
        lines = n.add('ShaderNodeMapping', Vector=place, Scale=(11, 520, 520))
        pores = n.noise(lines, 1.0, 3, 0.7)
        rings = n.math('FRACT', n.math('MULTIPLY', warp, 7.0))
        color = n.mix(n.ramp(rings, 0.05, 0.95), s['a'], s['b'])
        color = n.mix(n.math('MULTIPLY', n.ramp(n.noise(place, 16, 4), 0.42, 0.68), 0.55), color, tuple(v * 0.6 for v in s['b']))
        color = n.mix(n.math('MULTIPLY', n.ramp(pores, 0.50, 0.66), 0.75), color, tuple(v * 0.3 for v in s['b']))
        height = n.math('SUBTRACT', 1.0, n.ramp(pores, 0.50, 0.70))
    elif kind == 'marble':
        swirl = n.noise(place, 42, 6, 0.7)
        color = n.mix(n.ramp(swirl, 0.42, 0.6), s['a'], s['b'])
    elif kind == 'grain':
        # Moulded texture: small bumps side by side.
        height = n.math('SUBTRACT', 1.0, n.add('ShaderNodeTexVoronoi', Vector=place, Scale=560))
        color = n.mix(n.math('MULTIPLY', n.ramp(height, 0.75, 0.40), 0.35), color, tuple(v * 0.5 for v in s['b']))
    elif kind == 'steel':
        # Fine lines from the grinding wheel.
        ground = n.add('ShaderNodeMapping', Vector=place, Scale=(14, 520, 520))
        height = n.math('ADD', n.math('MULTIPLY', n.noise(ground, 1.0, 3, 0.6), 0.7), n.math('MULTIPLY', fine, 0.5))
    elif kind in ('cloth', 'camo', 'nylon'):
        # Threads that cross; coarser on nylon gear.
        threads = 1900 if kind == 'nylon' else 2600
        one = n.add('ShaderNodeTexWave', out=1, Vector=place, Scale=threads / 11, Distortion=0.4, bands_direction='DIAGONAL')
        turned = n.add('ShaderNodeMapping', Vector=place, Rotation=(1.57, 1.57, 0.4))
        two = n.add('ShaderNodeTexWave', out=1, Vector=turned, Scale=threads / 11, Distortion=0.4, bands_direction='DIAGONAL')
        if kind == 'nylon':
            height = n.math('ADD', n.math('MULTIPLY', one, two), n.math('MULTIPLY', fine, 0.6))
        if kind == 'camo':
            color = _camo(n, place, s)
        color = n.mix(n.math('MULTIPLY', n.ramp(n.noise(place, 420, 3), 0.35, 0.7), 0.22), color, tuple(v * 0.55 for v in s['b']))

    # Worn where a rounded edge would point elsewhere than the flat face does.
    geometry = tree.nodes.new('ShaderNodeNewGeometry')
    wide = tree.nodes.new('ShaderNodeBevel')
    wide.samples = 6
    wide.inputs['Radius'].default_value = EDGE * 1.5
    dot = n.add('ShaderNodeVectorMath', out=1, operation='DOT_PRODUCT', i0=wide.outputs[0], i1=geometry.outputs['Normal'])
    bend = n.math('SUBTRACT', 1.0, dot)
    open_air = n.add('ShaderNodeAmbientOcclusion', out=1, samples=6, Distance=0.012)
    edge = n.math('MULTIPLY', n.ramp(bend, 0.015, 0.13), n.ramp(open_air, 0.45, 0.8))
    patchy = n.ramp(n.math('ADD', n.noise(place, 65, 5, 0.75), n.math('MULTIPLY', big, 0.35)), 0.50, 0.74)
    worn = n.math('MULTIPLY', n.math('MULTIPLY', edge, n.math('ADD', 0.30, patchy), True), s['wear'], True)
    # Scratches in three directions, in groups, and small chips.
    scratches = 0.0
    if s.get('scratch', 0.3):
        for turn, shift, size in (((0.3, 0.45, 0.2), 0, 760), ((0.1, -0.8, -0.3), 3, 620), ((0.5, 1.3, 0.4), 8, 900)):
            turned = n.add('ShaderNodeMapping', Vector=place, Location=(shift, shift, shift), Rotation=turn)
            streaks = n.add('ShaderNodeMapping', Vector=turned, Scale=(26, size, size))
            group = n.ramp(n.noise(n.add('ShaderNodeMapping', Vector=place, Location=(shift, 1, shift)), 24, 3), 0.50, 0.62)
            scratches = n.math('MAXIMUM', scratches, n.math('MULTIPLY', n.ramp(n.noise(streaks, 1.0, 2, 0.5), 0.665, 0.715), group))
        chips = n.math('MULTIPLY', n.ramp(n.noise(place, 330, 3, 0.6), 0.70, 0.74), n.ramp(big, 0.5, 0.62))
        scratches = n.math('MULTIPLY', n.math('MAXIMUM', scratches, chips), s.get('scratch', 0.3), True)
        worn = n.math('MAXIMUM', worn, n.math('MULTIPLY', scratches, 0.75), True)

    ao = n.add('ShaderNodeAmbientOcclusion', out=1, samples=10, Distance=0.035)
    dirt = n.math('MULTIPLY', n.ramp(ao, 0.75, 0.25), DIRT)
    creases = None
    if kind in ('cloth', 'camo'):
        creases = _creases(n)
        # Faded on top of the creases, dark in them.
        color = n.mix(n.math('MULTIPLY', n.ramp(creases, 0.55, 1.0), 0.22), color, tuple(min(1, v * 1.7 + 0.02) for v in s['a']))
        color = n.mix(n.math('MULTIPLY', n.ramp(creases, 0.35, 0.0), 0.38), color, tuple(v * 0.45 for v in s['b']))
    color = n.mix(worn, color, s['under'])
    color = n.mix(dirt, color, tuple(v * 0.35 + 0.006 for v in s['a']))
    rough = n.blend(n.ramp(fine, 0.3, 0.7), s['rough'] - 0.07, s['rough'] + 0.09)
    metal = n.blend(worn, s['metal'], s.get('under_metal', s['metal']))
    stain = s.get('stain')
    if stain:
        # Hands leave oil in some places and a dry film in others, with a rim where a drop dried.
        smear = n.add('ShaderNodeTexNoise', Vector=place, Scale=34, Detail=6.0, Roughness=0.62, Distortion=1.1)
        rim = n.math('SUBTRACT', 1.0, n.math('MULTIPLY', n.math('ABSOLUTE', n.math('SUBTRACT', smear, 0.56)), 45.0), True)
        rough = n.math('ADD', rough, n.math('MULTIPLY', n.math('SUBTRACT', n.ramp(smear, 0.32, 0.68), 0.5), stain * 2))
        rough = n.math('ADD', rough, n.math('MULTIPLY', rim, stain * 0.55), True)
        color = n.mix(n.math('MULTIPLY', n.ramp(smear, 0.46, 0.70), 0.20), color, tuple(v * (0.85 if kind == 'steel' else 0.55) for v in s['b']))
    rough = n.blend(worn, rough, s['under_rough'])
    if s.get('rust'):
        # Rust starts where the coat is gone or water stays.
        spread = n.math('ADD', n.noise(place, 85, 6, 0.72), n.math('MULTIPLY', n.math('MAXIMUM', worn, n.ramp(ao, 0.85, 0.4)), 0.13))
        rust = n.math('MULTIPLY', n.math('MULTIPLY', n.ramp(spread, 0.615, 0.70), n.ramp(big, 0.40, 0.58)), s['rust'], True)
        color = n.mix(rust, color, n.mix(n.ramp(fine, 0.35, 0.65), RUST, tuple(v * 0.45 for v in RUST)))
        rough = n.blend(rust, rough, 0.88)
        metal = n.math('MULTIPLY', metal, n.math('SUBTRACT', 1.0, rust))
    if s.get('dust'):
        # Dust gathers in corners; a thin film lies on the rest.
        film = n.math('MULTIPLY', n.ramp(n.noise(place, 20, 6, 0.7), 0.48, 0.74), 0.13)
        corner = n.math('MULTIPLY', n.ramp(ao, 0.82, 0.38), n.ramp(n.noise(place, 120, 4, 0.7), 0.30, 0.62))
        dust = n.math('MULTIPLY', n.math('MAXIMUM', film, n.math('MULTIPLY', corner, 0.62)), s['dust'], True)
        color = n.mix(dust, color, DUST)
        rough = n.blend(dust, rough, 0.95)
        metal = n.math('MULTIPLY', metal, n.math('SUBTRACT', 1.0, dust))
    else:
        rough = n.math('ADD', rough, n.math('MULTIPLY', dirt, 0.3), True)

    orm = tree.nodes.new('ShaderNodeCombineColor')
    n.put(n.blend(SHADE, 1.0, ao), orm.inputs[0])
    n.put(rough, orm.inputs[1])
    n.put(metal, orm.inputs[2])

    round_edge = tree.nodes.new('ShaderNodeBevel')
    round_edge.samples = 8
    round_edge.inputs['Radius'].default_value = EDGE
    bump = tree.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = s['bump']
    bump.inputs['Distance'].default_value = 0.0006
    if s.get('scratch') and s['bump']:
        height = n.math('SUBTRACT', height, n.math('MULTIPLY', scratches, 0.9))
    n.put(height, bump.inputs['Height'])
    n.put(round_edge.outputs[0], bump.inputs['Normal'])
    if creases:
        bend = tree.nodes.new('ShaderNodeBump')
        bend.inputs['Strength'].default_value = 0.8
        bend.inputs['Distance'].default_value = 0.0045
        n.put(creases, bend.inputs['Height'])
        n.put(round_edge.outputs[0], bend.inputs['Normal'])
        n.put(bend.outputs[0], bump.inputs['Normal'])

    shade = tree.nodes.new('ShaderNodeBsdfPrincipled')
    shade.name = 'shade'
    n.put(color, shade.inputs['Base Color'])
    n.put(rough, shade.inputs['Roughness'])
    n.put(metal, shade.inputs['Metallic'])
    n.put(bump.outputs[0], shade.inputs['Normal'])
    for key, value in (('color', color), ('orm', orm.outputs[0])):
        glow = tree.nodes.new('ShaderNodeEmission')
        glow.name = key
        n.put(value, glow.inputs[0])
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    out.name = 'out'
    tree.links.new(shade.outputs[0], out.inputs[0])
    return mat


# --- putting it together ------------------------------------------------------

def join(name):
    """Bevel, smooth and join all parts into one object."""
    view = bpy.context.view_layer
    for obj in parts:
        _cut_all(obj)
        _round_edges(obj)
        obj.data.shade_smooth()
        obj.data.set_sharp_from_angle(angle=math.radians(obj['smooth']))
    bpy.ops.object.select_all(action='DESELECT')
    for obj in parts:
        obj.select_set(True)
    view.objects.active = parts[0]
    bpy.ops.object.join()
    body = view.objects.active
    body.name = body.data.name = name
    parts.clear()
    tri = body.modifiers.new('tri', 'TRIANGULATE')
    tri.keep_custom_normals = True
    bpy.ops.object.modifier_apply(modifier=tri.name)
    return body


def stamp(body, words, x, z, size, side='right', mat='stamp'):
    """Numbers and letters on a flat side of a finished model; (x, z) is their middle."""
    way = -1 if side == 'right' else 1
    hit, at, normal, _ = body.ray_cast(Vector((x, way, z)), Vector((0, -way, 0)))
    if not hit:
        raise ValueError(f'nothing to stamp at {x}, {z}')
    curve = bpy.data.curves.new('stamp', 'FONT')
    curve.body, curve.size, curve.resolution_u = words, size, 1
    curve.align_x, curve.align_y, curve.space_character = 'CENTER', 'CENTER', 1.12
    text = bpy.data.objects.new('stamp', curve)
    bpy.context.scene.collection.objects.link(text)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(text.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(text)
    for v in mesh.vertices:
        v.co = Vector((x - v.co.x * way, at.y + way * 0.00012, z + v.co.y))
    mesh.materials.clear()
    mesh.materials.append(material(mat))
    obj = bpy.data.objects.new('stamp', mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    tri = body.modifiers.new('tri', 'TRIANGULATE')
    bpy.ops.object.modifier_apply(modifier=tri.name)


def unwrap(body, margin=0.003, angle=60, finer=None):
    """Lay the faces out on the texture. `finer` maps a surface to how much sharper it gets, for what is close to the eye."""
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    if not body.data.uv_layers:
        body.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.3, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    if not finer:
        return
    names = [slot.material.name for slot in body.material_slots]
    uv = body.data.uv_layers.active.data
    for face in body.data.polygons:
        grow = finer.get(names[face.material_index], 1)
        if grow != 1:
            for i in face.loop_indices:
                uv[i].uv = uv[i].uv * grow
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(body, size, folder, samples=None):
    """Bake every surface into three pictures and leave one plain material."""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    # A bigger picture gets as much light per centimetre with fewer rays per dot.
    scene.cycles.samples = samples or (4 if size > 1024 else 8)
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 6
    images = {}
    slots = [slot.material for slot in body.material_slots]
    for key, bake_type in (('color', 'EMIT'), ('orm', 'EMIT'), ('normal', 'NORMAL')):
        image = bpy.data.images.new(f'{body.name}_{key}', size, size)
        if key != 'color':
            image.colorspace_settings.name = 'Non-Color'
        images[key] = image
        for mat in slots:
            tree = mat.node_tree
            target = tree.nodes.get('target') or tree.nodes.new('ShaderNodeTexImage')
            target.name = 'target'
            target.image = image
            tree.nodes.active = target
            source = tree.nodes['shade' if key == 'normal' else key]
            tree.links.new(source.outputs[0], tree.nodes['out'].inputs[0])
        bpy.ops.object.bake(type=bake_type)
        image.filepath_raw = os.path.join(folder, f'{body.name}_{key}.png')
        image.file_format = 'PNG'
        image.save()

    done = bpy.data.materials.new(body.name)
    done.use_nodes = True
    tree = done.node_tree
    shade = tree.nodes['Principled BSDF']

    def picture(key):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = images[key]
        return node.outputs[0]

    tree.links.new(picture('color'), shade.inputs['Base Color'])
    split = tree.nodes.new('ShaderNodeSeparateColor')
    orm = picture('orm')
    tree.links.new(orm, split.inputs[0])
    tree.links.new(split.outputs[1], shade.inputs['Roughness'])
    tree.links.new(split.outputs[2], shade.inputs['Metallic'])
    group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    group.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    settings = tree.nodes.new('ShaderNodeGroup')
    settings.node_tree = group
    tree.links.new(split.outputs[0], settings.inputs[0])
    bend = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(picture('normal'), bend.inputs['Color'])
    tree.links.new(bend.outputs[0], shade.inputs['Normal'])
    body.data.materials.clear()
    body.data.materials.append(done)
    for polygon in body.data.polygons:
        polygon.material_index = 0


def export(path, quality=82, **options):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='WEBP', export_image_quality=quality, export_yup=True, **options)


def picture(path, objects=None, direction=(0.2, -1, 0.22), size=(1100, 520), samples=24, zoom=1.08, look=None, span=None, sky=0.6):
    """Render what is there, for checking."""
    scene = bpy.context.scene
    objects = objects or [o for o in scene.objects if o.type == 'MESH']
    points = [o.matrix_world @ Vector(c) for o in objects for c in o.bound_box]
    low, high = Vector(map(min, zip(*points))), Vector(map(max, zip(*points)))
    centre = Vector(look) if look else (low + high) / 2
    reach = max(high - low)
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = 'ORTHO'
    away = Vector(direction).normalized()
    camera.location = centre + away * reach * 3
    turn = away.to_track_quat('Z', 'Y')
    camera.rotation_euler = turn.to_euler()
    if span:
        camera.data.ortho_scale = span
    else:
        flat = [turn.inverted() @ (p - centre) for p in points]
        wide = 2 * max(abs(p.x) for p in flat)
        tall = 2 * max(abs(p.y) for p in flat)
        camera.data.ortho_scale = zoom * max(wide, tall * size[0] / size[1], (tall if size[1] > size[0] else 0), 0.01) if size[0] >= size[1] else zoom * max(tall, wide * size[1] / size[0])
    camera.data.clip_start, camera.data.clip_end = reach * 0.01, reach * 10
    world = scene.world or bpy.data.worlds.new('world')
    scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    if not tree.nodes.get('sky'):
        # Bright above, dim below, so that metal has something to reflect.
        n = Nodes(tree)
        place = n.add('ShaderNodeTexCoord', out=0)
        height = n.add('ShaderNodeSeparateXYZ', out=2, Vector=place)
        color = n.mix(n.ramp(height, -0.25, 0.5), (0.16, 0.15, 0.14), (0.75, 0.85, 1.0))
        node = tree.nodes['Background']
        node.name = 'sky'
        n.put(color, node.inputs[0])
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy, sun.data.angle = 4.0, 0.05
        sun.rotation_euler = (0.75, 0.25, 0.4)
        scene.collection.objects.link(sun)
    tree.nodes['sky'].inputs[1].default_value = sky
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(camera)
