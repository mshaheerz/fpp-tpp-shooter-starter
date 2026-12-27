"""The game's own weapons, made from code.

    blender -b -P scripts/models/guns.py -- <ak47|vx9|pistol|knife|launcher> [--draft] [--out folder]

Writes public/assets/weapons/<id>.glb and prints the numbers for its mount in
src/weapon/WeaponData.ts. --draft skips the baking and only draws a picture.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import box, curve, cut, lathe, loft, pipe, plate, rail, rod, screw, slot, wire

HERE = os.path.dirname(os.path.abspath(__file__))
WEAPONS = os.path.join(HERE, '..', '..', 'public', 'assets', 'weapons')


def trigger(x, z, mat='steel', size=1.0):
    pts = curve([(x + 0.004 * size, 0, z), (x + 0.0015 * size, 0, z - 0.010 * size), (x + 0.002 * size, 0, z - 0.018 * size), (x + 0.007 * size, 0, z - 0.025 * size)], 4)
    wire('trigger', pts, 0.0026 * size, mat, flat=1.35)


def guard(points, r, mat, flat=2.6):
    wire('guard', curve(points, 5), r, mat, sides=8, flat=flat)


def ak47():
    """A stamped rifle with wooden furniture and a curved magazine. x = 0 is the back of the receiver."""
    # Receiver: a folded steel box, open on the right where the bolt runs.
    receiver = plate('receiver', [(0, -0.040, 0.006), (0.252, -0.040, 0.002), (0.262, -0.030), (0.262, 0.010, 0.002), (0, 0.010, 0.002)], 0.0320, 'gunmetal', bevel=0.0012, segments=2)
    cut(receiver, slot(0.122, 0.206, -0.003, 0.02, width=0.02, y=-0.018, radius=0.003))
    for side in (1, -1):
        # Pressed dimples above the magazine, and the rivets.
        cut(receiver, slot(0.142, 0.200, -0.026, -0.012, width=0.0032, y=side * 0.0163, radius=0.0045))
        for x, z in ((0.012, -0.030), (0.014, -0.008), (0.056, -0.034), (0.092, -0.034), (0.226, -0.031), (0.246, -0.031), (0.246, -0.012), (0.226, -0.010)):
            lathe('rivet', [(0, 0.0027), (0.0008, 0.0025), (0.0015, 0.0012), (0.0016, 0)], 'gunmetal', (x, side * 0.0158, z), (0, side, 0), 10)
        plate('lip', [(0.002, 0.0072), (0.258, 0.0072), (0.258, 0.0108), (0.002, 0.0108)], 0.0022, 'gunmetal', y=side * 0.0164, bevel=0.0005)
        for x in (0.081, 0.104):
            lathe('pin', [(0, 0.0032), (0.0009, 0.0030), (0.0010, 0)], 'steel', (x, side * 0.0158, -0.019), (0, side, 0), 12)
    # Bolt in the opening, with its handle.
    box('bolt', (0.092, 0.016, 0.017), (0.164, -0.0062, 0.0085), 'steel', bevel=0.002)
    lathe('handle', [(0, 0.0048), (0.014, 0.0042), (0.022, 0.0058), (0.030, 0.0062), (0.034, 0.004), (0.035, 0)], 'steel', (0.196, -0.010, 0.007), (0.10, -1, 0.12), 12)
    # Safety lever along the right side.
    plate('safety', [(0.060, -0.022, 0.005), (0.072, -0.026, 0.004), (0.150, -0.0085, 0.002), (0.188, -0.0065, 0.002), (0.188, -0.0005, 0.002), (0.146, -0.0005, 0.003), (0.068, -0.012, 0.004), (0.060, -0.012, 0.005)], 0.0016, 'gunmetal', y=-0.0172, radius=0.002, bevel=0.0004)
    box('tab', (0.010, 0.005, 0.0022), (0.158, -0.0198, -0.0072), 'gunmetal', bevel=0.0006)
    lathe('pivot', [(0, 0.0072), (0.0016, 0.0068), (0.0024, 0.004), (0.0024, 0)], 'gunmetal', (0.066, -0.0168, -0.0165), (0, -1, 0), 16)

    # Dust cover, arched, with pressed ribs.
    def arch(x, grow=0.0, lift=0.0):
        return dict(at=(x, 0, 0.0095 + lift), w=0.0325 + grow, h=0.046 + grow, p=2.9)
    cover = loft('cover', [arch(-0.001, -0.007, -0.002), arch(0.0005, -0.002), arch(0.004), arch(0.206), arch(0.208, -0.001)], 'gunmetal', sides=28, smooth=40)
    cut(cover, slot(-0.05, 0.4, -0.05, 0.0095, radius=0), slot(0.126, 0.215, 0.0, 0.0215, width=0.02, y=-0.018, radius=0.003))
    for x in (0.030, 0.058, 0.086, 0.114, 0.150, 0.178):
        rib = loft('rib', [arch(x - 0.0042, -0.0002), arch(x - 0.0020, 0.0024), arch(x + 0.0020, 0.0024), arch(x + 0.0042, -0.0002)], 'gunmetal', sides=28, smooth=60)
        cut(rib, slot(-0.05, 0.4, -0.05, 0.0135 if x < 0.12 else 0.0225, radius=0))
    box('button', (0.006, 0.010, 0.010), (-0.002, 0, 0.0165), 'steel', bevel=0.0015)

    # Rear sight block and leaf.
    plate('block', [(0.207, 0.004), (0.262, 0.004), (0.284, 0.010), (0.284, 0.030, 0.004), (0.270, 0.037), (0.232, 0.0335), (0.207, 0.0335)], 0.0245, 'gunmetal', radius=0.0015, bevel=0.0012, segments=2)
    plate('leaf', [(0.212, 0.0338), (0.268, 0.0385), (0.268, 0.041), (0.212, 0.0378)], 0.0130, 'blued', bevel=0.0005)
    notch = box('notch', (0.0030, 0.0155, 0.0085), (0.2130, 0, 0.0395), 'blued', bevel=0.0005)
    cut(notch, slot(0.2, 0.22, 0.0405, 0.06, width=0.0022, radius=0))
    box('slider', (0.009, 0.0185, 0.0066), (0.236, 0, 0.0380), 'blued', bevel=0.0010)

    # Barrel, gas tube, gas block, front sight, cleaning rod, muzzle.
    rod('barrel', (0.25, 0, 0), (0.624, 0, 0), 0.0076, 'blued', sides=20)
    rod('swell', (0.262, 0, 0), (0.300, 0, 0), 0.0105, 'blued', sides=20)
    rod('gastube', (0.280, 0, 0.0245), (0.470, 0, 0.0245), 0.0082, 'blued', sides=20)
    plate('gasblock', [(0.446, -0.0105, 0.004), (0.470, -0.0105, 0.004), (0.478, 0.008), (0.486, 0.0165, 0.003), (0.486, 0.0330, 0.004), (0.458, 0.0330, 0.003), (0.452, 0.012, 0.006)], 0.0190, 'gunmetal', radius=0.002, bevel=0.0022, segments=2)
    rod('collar', (0.443, 0, 0), (0.482, 0, 0), 0.0112, 'gunmetal', sides=20)
    for x in (0.4535, 0.466):
        rod('hole', (x, -0.0100, 0.0245), (x, 0.0100, 0.0245), 0.0019, 'hole', sides=10, chamfer=0)
    rod('sightbase', (0.560, 0, 0), (0.596, 0, 0), 0.0112, 'gunmetal', sides=20)
    post = plate('sight', [(0.561, 0.004), (0.595, 0.004), (0.5915, 0.030, 0.004), (0.5885, 0.052, 0.002), (0.5715, 0.052, 0.002), (0.5690, 0.030, 0.004)], 0.0150, 'gunmetal', radius=0.002, bevel=0.0012)
    cut(post, slot(0.5, 0.65, 0.0335, 0.0475, width=0.0092, radius=0), slot(0.5, 0.65, 0.0465, 0.07, width=0.0062, radius=0))
    rod('post', (0.580, 0, 0.030), (0.580, 0, 0.0470), 0.0011, 'blued', sides=8, chamfer=0.0002)
    rod('rod', (0.300, 0, -0.0125), (0.618, 0, -0.0125), 0.0027, 'steel', sides=10)
    lathe('rodtip', [(0, 0.0027), (0.002, 0.0040), (0.007, 0.0040), (0.0085, 0.0028), (0.0085, 0)], 'steel', (0.617, 0, -0.0125), 'x', 10)
    rod('rodguide', (0.566, 0, -0.0125), (0.590, 0, -0.0125), 0.0052, 'gunmetal', sides=12)
    # The slanted muzzle.
    muzzle = pipe('muzzle', (0.596, 0, 0), (0.640, 0, 0), 0.0116, 0.0062, 'gunmetal', sides=24, depth=0.036)
    cut(muzzle, plate('cutter', [(0.612, 0.02), (0.70, 0.02), (0.70, -0.020), (0.6385, -0.020)], 0.1, None, bevel=0, keep=False))
    rod('thread', (0.594, 0, 0), (0.601, 0, 0), 0.0126, 'gunmetal', sides=24)
    pipe('bore', (0.600, 0, 0), (0.626, 0, 0), 0.0062, 0.0040, 'blued', sides=16, depth=0.02)

    # Wood: lower handguard, upper handguard, stock.
    def fore(x, w, h, z, p=3.2):
        return dict(at=(x, 0, z), w=w, h=h, p=p)
    loft('lower', [fore(0.276, 0.0360, 0.0300, -0.0120), fore(0.279, 0.0400, 0.0335, -0.0123), fore(0.295, 0.0420, 0.0360, -0.0135), fore(0.325, 0.0470, 0.0390, -0.0155, 2.9), fore(0.360, 0.0480, 0.0400, -0.0160, 2.8), fore(0.395, 0.0440, 0.0370, -0.0142, 2.9), fore(0.420, 0.0400, 0.0335, -0.0125), fore(0.4245, 0.0385, 0.0320, -0.0122)], 'wood', sides=28)
    upper = loft('upper', [fore(0.288, 0.0290, 0.0290, 0.0215, 2.4), fore(0.291, 0.0320, 0.0320, 0.0215, 2.5), fore(0.350, 0.0335, 0.0335, 0.0215, 2.5), fore(0.418, 0.0320, 0.0320, 0.0215, 2.5), fore(0.4225, 0.0300, 0.0300, 0.0215, 2.4)], 'wood', sides=28)
    for side in (1, -1):
        cut(upper, slot(0.316, 0.340, 0.0225, 0.0290, width=0.012, y=side * 0.0175, radius=0.003), slot(0.366, 0.390, 0.0225, 0.0290, width=0.012, y=side * 0.0175, radius=0.003))
        cut(parts_named('lower'), slot(0.300, 0.402, -0.0150, -0.0125, width=0.004, y=side * 0.0238, radius=0.001))
    for x in (0.273, 0.4265):
        loft('band', [fore(x - 0.0035, 0.0400, 0.0340, -0.0122), fore(x + 0.0035, 0.0400, 0.0340, -0.0122)], 'gunmetal', sides=28, bevel=0.0012)
    loft('bandtop', [fore(0.4235, 0.0335, 0.0330, 0.0215, 2.5), fore(0.4300, 0.0335, 0.0330, 0.0215, 2.5)], 'gunmetal', sides=28, bevel=0.0012)
    box('latch', (0.006, 0.005, 0.012), (0.4275, -0.0205, -0.004), 'gunmetal', bevel=0.0012, turn=(0, 0.3, 0))

    def butt(x, w, h, z, turn=0.0, p=3.0):
        return dict(at=(x, 0, z), w=w, h=h, turn=turn, p=p)
    loft('stock', [butt(0.004, 0.0290, 0.0385, -0.0150), butt(-0.012, 0.0300, 0.0400, -0.0160), butt(-0.034, 0.0330, 0.0430, -0.0190, 0, 2.6), butt(-0.060, 0.0350, 0.0490, -0.0250, 0, 2.4), butt(-0.100, 0.0365, 0.0640, -0.0370, 0, 2.5), butt(-0.150, 0.0380, 0.0850, -0.0510, 0, 2.7), butt(-0.200, 0.0390, 0.1050, -0.0640, -0.04, 2.9), butt(-0.232, 0.0385, 0.1150, -0.0710, -0.07, 3.0)], 'wood', sides=32)
    loft('plate', [butt(-0.2315, 0.0385, 0.1160, -0.0710, -0.07, 3.2), butt(-0.2365, 0.0380, 0.1160, -0.0715, -0.07, 3.2), butt(-0.2385, 0.0330, 0.1100, -0.0715, -0.07, 3.2)], 'gunmetal', sides=32, bevel=0.0006)
    plate('tang', [(-0.040, 0.0035), (0.004, 0.0090), (0.004, 0.0040), (-0.040, 0.0005)], 0.0130, 'gunmetal', bevel=0.0010)
    for x, z in ((-0.012, 0.0074), (-0.031, 0.0050)):
        lathe('woodscrew', [(0, 0.0036), (0.0008, 0.0034), (0.0012, 0)], 'steel', (x, 0, z), (0, 0, 1), 12)
    sling = plate('sling', [(-0.176, -0.103), (-0.150, -0.092), (-0.146, -0.098), (-0.151, -0.112), (-0.171, -0.119), (-0.177, -0.113)], 0.0220, 'gunmetal', radius=0.003, bevel=0.0008)
    cut(sling, plate('cutter', [(-0.1735, -0.1050), (-0.1505, -0.0955), (-0.1525, -0.1090), (-0.1695, -0.1155)], 0.0165, None, radius=0.002, bevel=0, keep=False))

    # Grip, trigger, guard, magazine catch.
    def held(x, z, w, h, turn=0.36, p=2.7):
        # Its long way runs down, so it is lofted along -Z with the depth across.
        return dict(at=(x, 0, z), w=w, h=h, turn=-turn - math.pi / 2, p=p)
    loft('grip', [held(0.0470, -0.0390, 0.0270, 0.0430, 0.10), held(0.0420, -0.0500, 0.0275, 0.0420, 0.2, 2.6), held(0.0365, -0.0640, 0.0300, 0.0420, 0.3, 2.5), held(0.0290, -0.0850, 0.0310, 0.0430, 0.36, 2.5), held(0.0205, -0.1080, 0.0305, 0.0445, 0.38, 2.6), held(0.0130, -0.1290, 0.0310, 0.0470, 0.38, 2.7), held(0.0118, -0.1325, 0.0270, 0.0420, 0.38, 2.7)], 'bakelite', sides=28)
    for side in (1, -1):
        for i in range(9):
            t = i / 8
            x, z = 0.0335 - 0.0165 * t, -0.0720 - 0.0440 * t
            box('groove', (0.0250, 0.0014, 0.0016), (x, side * (0.0143 + 0.0004 * math.sin(t * 3)), z), 'bakelite', bevel=0.0005, turn=(0, 0.38, 0))
    trigger(0.0880, -0.0385)
    guard([(0.0610, 0, -0.0410), (0.0640, 0, -0.0560), (0.0740, 0, -0.0655), (0.0950, 0, -0.0665), (0.1120, 0, -0.0600), (0.1180, 0, -0.0480), (0.1190, 0, -0.0400)], 0.0014, 'gunmetal', 4.2)
    plate('catch', [(0.121, -0.040), (0.130, -0.040), (0.1295, -0.058), (0.126, -0.066, 0.002), (0.121, -0.064, 0.002)], 0.0120, 'gunmetal', radius=0.001, bevel=0.0010)

    # The curved magazine.
    centre, radius = Vector((0.505, -0.075)), 0.333

    def mag(angle, w=0.0250, h=0.0610, p=6.0):
        return dict(at=(centre.x - radius * math.cos(angle), 0, centre.y - radius * math.sin(angle)), w=w, h=h, turn=angle - math.pi / 2, p=p)
    angles = [-0.125 + 0.605 * i / 12 for i in range(13)]
    loft('magazine', [mag(a) for a in angles], 'blued', sides=32, smooth=40)
    for i in range(4):
        spread = [-0.022, -0.0075, 0.0075, 0.022][i]
        pts = []
        for a in [0.03 + 0.42 * k / 10 for k in range(11)]:
            r = radius - spread
            pts.append((centre.x - r * math.cos(a), centre.y - r * math.sin(a)))
        for side in (1, -1):
            wire('magrib', [(x, side * 0.0122, z) for x, z in pts], 0.0017, 'blued', sides=8, flat=0.9)
    loft('floor', [mag(0.474, 0.0270, 0.0650), mag(0.490, 0.0270, 0.0650)], 'blued', sides=32, bevel=0.0008)
    plate('well', [(0.130, -0.0365), (0.212, -0.0365), (0.212, -0.0425), (0.130, -0.0425)], 0.0300, 'gunmetal', bevel=0.0008)
    return dict(length=0.875, grip=(0.036, -0.062, 0), muzzle=(0.640, 0.0, 0), eject=(0.165, 0.010, 0.016), rail=0.12, stamps=[('KP 40172', 0.030, -0.016, 0.0062), ('S  A  R', 0.060, -0.010, 0.0050, 'left'), ('KP 40172', 0.140, -0.030, 0.0062, 'left')])


def parts_named(name):
    return next(p for p in kit.parts if p.name.split('.')[0] == name)


GUNS = {'ak47': ak47}


def main():
    args = sys.argv[sys.argv.index('--') + 1:]
    which = args[0]
    out = args[args.index('--out') + 1] if '--out' in args else bpy.app.tempdir
    kit.reset()
    import extra_guns
    GUNS.update(extra_guns.GUNS)
    marks = GUNS[which]()
    if '--check' in args:
        for part in kit.parts:
            kit._cut_all(part)
            if None in list(part.data.materials) or not len(part.data.materials):
                print('MOUNT empty', part.name, list(part.data.materials))
        return
    body = kit.join(which)
    corners = [Vector(c) for c in body.bound_box]
    low, high = Vector(map(min, zip(*corners))), Vector(map(max, zip(*corners)))
    size = max(high - low)
    for words in marks.pop('stamps', []):
        kit.stamp(body, *words)
    middle = (low + high) / 2
    print('MOUNT', which, 'triangles', len(body.data.polygons), 'size', [round(v, 3) for v in high - low])
    for key, value in marks.items():
        if isinstance(value, tuple):
            x, up, right = value
            print('MOUNT  ', key, [round((x - middle.x) / size, 4), round((up - middle.z) / size, 4), round((right + middle.y) / size, 4)])
        elif key == 'rail':
            print('MOUNT   rail', round((value - middle.x) / size, 4))
        else:
            print('MOUNT  ', key, value)
    if '--draft' not in args:
        import time
        began = time.time()
        kit.unwrap(body)
        kit.bake(body, marks.get('texture', 2048), out)
        print('MOUNT   baked in', round(time.time() - began), 's')
        kit.export(os.path.join(WEAPONS, f'{which}.glb'))
    if '--close' not in args:
        kit.picture(os.path.join(out, f'{which}_right.png'), samples=10)
    if '--close' in args:
        kit.picture(os.path.join(out, f'{which}_close.png'), samples=20, look=(low.x + size * 0.42, 0, middle.z + size * 0.04), span=size * 0.42)
    if '--more' in args:
        kit.picture(os.path.join(out, f'{which}_left.png'), direction=(-0.5, 1, 0.35), samples=10)


main()
