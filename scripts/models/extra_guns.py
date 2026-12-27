"""The rest of the game's own weapons; see guns.py."""
import math

import bmesh

import kit
from kit import box, curve, cut, lathe, loft, pipe, plate, rail, rod, screw, slot, wire


def held(x, z, w, h, turn, p=2.7):
    """A slice through a grip that leans back by `turn`."""
    return dict(at=(x, 0, z), w=w, h=h, turn=-turn - math.pi / 2, p=p)


def across(x, z, w, h, p=4.0, turn=0.0):
    return dict(at=(x, 0, z), w=w, h=h, p=p, turn=turn)


def trigger(x, z, mat='gunmetal', size=1.0):
    wire('trigger', curve([(x + 0.004 * size, 0, z), (x + 0.0015 * size, 0, z - 0.010 * size), (x + 0.002 * size, 0, z - 0.018 * size), (x + 0.007 * size, 0, z - 0.025 * size)], 4), 0.0026 * size, mat, flat=1.5)


def backup_sight(x, z, rear):
    """A folding iron sight, standing up."""
    box('sightfoot', (0.026, 0.0215, 0.0085), (x, 0, z + 0.0125), 'gunmetal', bevel=0.0015)
    if rear:
        lathe('sightring', [(0, 0.0085), (0.0035, 0.0085), (0.0035, 0.0066), (0, 0.0066), (0, 0.0085)], 'gunmetal', (x - 0.003, 0, z + 0.0345), 'x', 32)
        box('stalk', (0.005, 0.0110, 0.0130), (x - 0.0015, 0, z + 0.0220), 'gunmetal', bevel=0.0010)
    else:
        plate('ears', [(-0.0100, z + 0.014), (0.0100, z + 0.014), (0.0105, z + 0.041, 0.003), (0.0072, z + 0.041, 0.001), (0.0060, z + 0.024, 0.004), (-0.0060, z + 0.024, 0.004), (-0.0072, z + 0.041, 0.001), (-0.0105, z + 0.041, 0.003)], 0.0055, 'gunmetal', y=x, axis='x', bevel=0.0007)
        rod('post', (x, 0, z + 0.020), (x, 0, z + 0.0355), 0.0011, 'gunmetal', sides=8, chamfer=0.0002)


def vx9():
    """A short rifle with its magazine behind the grip. x = 0 is the top of the grip."""
    # Polymer shell, in two halves so that the seam shows.
    outline = [(-0.292, 0.026, 0.006), (-0.292, -0.092, 0.010), (-0.252, -0.092, 0.012), (-0.216, -0.056, 0.014), (-0.196, -0.050, 0.004), (-0.192, -0.066, 0.003), (-0.112, -0.066, 0.003), (-0.106, -0.044, 0.008), (-0.060, -0.040, 0.012), (0.020, -0.040, 0.004), (0.085, -0.036, 0.006), (0.135, -0.032, 0.010), (0.176, -0.026, 0.006), (0.184, 0.004, 0.004), (0.176, 0.022, 0.004), (-0.110, 0.022, 0.020), (-0.170, 0.034, 0.030)]
    shell = plate('shell', outline, 0.0440, 'ranger', bevel=0.0045, segments=3, steps=4)
    cut(shell, slot(-0.176, -0.092, 0.0, 0.0165, width=0.03, y=-0.022, radius=0.003))
    for side in (1, -1):
        y = side * 0.0222
        # Recessed panel over the back and vents over the hand.
        cut(shell, plate('cutter', [(-0.280, 0.012), (-0.280, -0.078), (-0.258, -0.078), (-0.222, -0.040), (-0.222, 0.012)], 0.0030, None, y=y, radius=0.006, bevel=0, keep=False))
        for i in range(4):
            x = 0.098 + i * 0.019
            cut(shell, plate('cutter', [(x, -0.014), (x + 0.010, -0.014), (x + 0.014, 0.008), (x + 0.004, 0.008)], 0.0080, None, y=y, radius=0.002, bevel=0, keep=False))
        # The line where the shell's halves meet the frame.
        cut(shell, box('cutter', (0.27, 0.0016, 0.0011), (-0.075, y, -0.0215), None, keep=False), box('cutter', (0.0011, 0.0016, 0.052), (0.0600, y, 0.003), None, keep=False))
        for x, z in ((-0.206, -0.034), (-0.070, -0.032), (0.026, -0.031), (0.074, -0.028), (-0.206, 0.014), (0.026, 0.011), (0.170, -0.012)):
            screw((x, side * 0.0215, z), side, 0.0034)
        plate('stripes', [(-0.272, -0.066), (-0.262, -0.066), (-0.236, -0.038), (-0.236, -0.024), (-0.272, -0.024)], 0.0012, 'polymer', y=side * 0.0207, radius=0.003, bevel=0.0004)
        for i in range(5):
            box('ridge', (0.030 - i * 0.002, 0.0016, 0.0018), (-0.2555, side * 0.0212, -0.030 - i * 0.0062), 'polymer', bevel=0.0005)
    loft('core', [across(0.030, 0.0, 0.0385, 0.038, 6), across(0.178, 0.0, 0.0385, 0.036, 6)], 'hole', sides=16)

    # Bolt behind the opening, and a deflector.
    box('bolt', (0.086, 0.012, 0.018), (-0.134, -0.0125, 0.008), 'steel', bevel=0.0025)
    for i in range(3):
        box('boltline', (0.0014, 0.0005, 0.012), (-0.156 + i * 0.006, -0.01865, 0.008), 'hole', bevel=0)
    plate('deflector', [(-0.186, -0.0195), (-0.177, -0.0195), (-0.177, -0.0275), (-0.180, -0.0275)], 0.021, 'polymer', y=0.0075, axis='z', radius=0.001, bevel=0.0012)

    # Metal back along the top with the rail, and the tube for the handle.
    plate('spine', [(-0.236, 0.0300), (-0.170, 0.0320), (-0.110, 0.0200), (0.232, 0.0200), (0.232, 0.0370, 0.002), (-0.106, 0.0370, 0.010), (-0.150, 0.0420, 0.012), (-0.236, 0.0385, 0.004)], 0.0250, 'gunmetal', bevel=0.0030, segments=2, steps=4)
    rail(-0.100, 0.226, 0.0370, 'gunmetal')
    for side in (1, -1):
        cut(guns_part('spine'), slot(0.030, 0.150, 0.0262, 0.0312, width=0.0060, y=side * 0.0125, radius=0.0024))
    rod('cocking', (0.128, 0.010, 0.0288), (0.128, 0.0320, 0.0288), 0.0042, 'gunmetal', sides=12)
    lathe('knob', [(0, 0.0048), (0.002, 0.0064), (0.012, 0.0064), (0.014, 0.0050), (0.014, 0)], 'polymer', (0.128, 0.0290, 0.0288), 'y', 14)

    # Handguard: eight sided, with slots.
    guard = loft('handguard', [dict(at=(0.172, 0, 0.0), w=0.0400, h=0.0440, p=5), dict(at=(0.176, 0, 0.0), w=0.0415, h=0.0455, p=5), dict(at=(0.336, 0, 0.0), w=0.0400, h=0.0430, p=5), dict(at=(0.340, 0, 0.0), w=0.0370, h=0.0400, p=5)], 'gunmetal', sides=24, smooth=30)
    cut(guard, rod('cutter', (0.16, 0, 0), (0.36, 0, 0), 0.0165, None, sides=16, keep=False))
    for side in (1, -1):
        for i in range(4):
            x = 0.192 + i * 0.034
            cut(guard, slot(x, x + 0.025, -0.0042, 0.0042, width=0.02, y=side * 0.022, radius=0.0040))
        for i in range(5):
            x = 0.190 + i * 0.027
            cut(guard, plate('cutter', [(x, 0.0115), (x + 0.012, 0.0115), (x + 0.015, 0.0170), (x + 0.003, 0.0170)], 0.03, None, y=side * 0.024, radius=0.001, bevel=0, keep=False))
    for i in range(4):
        x = 0.192 + i * 0.034
        cut(guard, plate('cutter', [(x, -0.004), (x + 0.025, -0.004), (x + 0.025, 0.004), (x, 0.004)], 0.02, None, y=-0.024, axis='z', radius=0.004, bevel=0, keep=False))
    plate('railend', [(0.226, 0.0370), (0.336, 0.0370), (0.336, 0.0200), (0.226, 0.0200)], 0.0230, 'gunmetal', bevel=0.0020)
    rail(0.226, 0.334, 0.0370, 'gunmetal')

    # Barrel and muzzle device.
    rod('barrel', (0.10, 0, 0), (0.408, 0, 0), 0.0088, 'blued', sides=20)
    lathe('nut', [(0.336, 0.0), (0.336, 0.0145), (0.338, 0.0160), (0.346, 0.0160), (0.348, 0.0145), (0.348, 0)], 'gunmetal', sides=16)
    muzzle = pipe('muzzle', (0.382, 0, 0), (0.444, 0, 0), 0.0122, 0.0058, 'gunmetal', sides=24, depth=0.058, chamfer=0.0014)
    for i in range(3):
        x = 0.396 + i * 0.014
        cut(muzzle, slot(x, x + 0.0072, -0.0048, 0.0048, width=0.06, radius=0.0032))
        cut(muzzle, plate('cutter', [(x, -0.003), (x + 0.0072, -0.003), (x + 0.0072, 0.003), (x, 0.003)], 0.02, None, y=0.012, axis='z', radius=0.0025, bevel=0, keep=False))
    lathe('muzzlering', [(0.376, 0), (0.376, 0.0100), (0.378, 0.0116), (0.383, 0.0116), (0.385, 0.0100), (0.385, 0)], 'gunmetal', sides=12)

    # Grip in one piece with a wide guard for the whole hand.
    loft('grip', [held(0.012, -0.0330, 0.0320, 0.0540, 0.10, 3.2), held(0.008, -0.0460, 0.0315, 0.0480, 0.20, 2.9), held(0.002, -0.0620, 0.0320, 0.0450, 0.28, 2.6), held(-0.0050, -0.0850, 0.0330, 0.0450, 0.30, 2.6), held(-0.0110, -0.1080, 0.0325, 0.0465, 0.28, 2.7), held(-0.0150, -0.1260, 0.0335, 0.0500, 0.24, 2.8), held(-0.0155, -0.1300, 0.0290, 0.0440, 0.24, 2.8)], 'ranger', sides=28)
    for side in (1, -1):
        for row in range(7):
            for col in range(4):
                t = row / 6
                x = -0.0010 - 0.0150 * t - 0.0130 + col * 0.0085
                z = -0.0660 - 0.0480 * t + (col % 2) * 0.0030
                box('stipple', (0.0052, 0.0030, 0.0038), (x, side * (0.0146 - abs(col - 1.5) * 0.0011), z), 'polymer', bevel=0.0008, turn=(0, 0.3, 0))
    wire('guard', curve([(0.026, 0, -0.0390), (0.030, 0, -0.0600), (0.042, 0, -0.0680), (0.064, 0, -0.0680), (0.082, 0, -0.0600), (0.092, 0, -0.0440), (0.096, 0, -0.0340)], 5), 0.0024, 'ranger', sides=10, flat=3.4)
    trigger(0.0530, -0.0360)
    for side in (1, -1):
        lathe('selector', [(0, 0.0066), (0.0020, 0.0062), (0.0026, 0)], 'polymer', (0.034, side * 0.0215, -0.0120), (0, side, 0), 16)
        plate('selectorarm', [(0.031, -0.0150), (0.037, -0.0150), (0.0525, -0.0085), (0.0510, -0.0045), (0.034, -0.0085)], 0.0036, 'polymer', y=side * 0.0240, radius=0.002, bevel=0.0008)
        box('mark', (0.0012, 0.0004, 0.0048), (0.0560, side * 0.0221, -0.0040), 'white', bevel=0, turn=(0, 0.4, 0))

    # Front grip that leans, for the other hand.
    loft('foregrip', [held(0.222, -0.0200, 0.0260, 0.0640, -0.10, 4), held(0.224, -0.0270, 0.0270, 0.0600, -0.16, 3.4), held(0.231, -0.0420, 0.0265, 0.0400, -0.30, 2.8), held(0.240, -0.0600, 0.0260, 0.0320, -0.34, 2.6), held(0.2465, -0.0760, 0.0265, 0.0330, -0.30, 2.6), held(0.2475, -0.0790, 0.0220, 0.0270, -0.30, 2.6)], 'polymer', sides=22)

    # Magazine: slightly curved, ribbed, with a window to see the rounds.
    def mag(t, w, h, p=6):
        lean = 0.10 + 0.20 * t
        return held(-0.1520 + 0.020 * t + 0.022 * t * t, -0.0600 - 0.140 * t, w, h, -lean, p)
    steps = [i / 8 for i in range(9)]
    loft('magazine', [mag(t, 0.0240, 0.0640) for t in steps], 'polymer', sides=28, smooth=40)
    for t in (0.18, 0.32, 0.46, 0.60, 0.74, 0.88):
        loft('magrib', [mag(t - 0.018, 0.0236, 0.0636), mag(t - 0.010, 0.0268, 0.0668), mag(t + 0.010, 0.0268, 0.0668), mag(t + 0.018, 0.0236, 0.0636)], 'polymer', sides=28, smooth=40)
    loft('magfoot', [mag(0.985, 0.0270, 0.0680), mag(1.0, 0.0300, 0.0730), mag(1.06, 0.0300, 0.0730), mag(1.075, 0.0260, 0.0680)], 'polymer', sides=28)
    loft('magwell', [held(-0.1515, -0.0560, 0.0350, 0.0800, -0.08, 6), held(-0.1520, -0.0690, 0.0350, 0.0800, -0.08, 6), held(-0.1518, -0.0730, 0.0325, 0.0760, -0.08, 6)], 'gunmetal', sides=28, bevel=0.0010)
    plate('release', [(-0.106, -0.050), (-0.096, -0.050), (-0.092, -0.066), (-0.100, -0.069)], 0.0200, 'polymer', radius=0.002, bevel=0.0012)

    # Rubber on the shoulder end.
    pad = plate('pad', [(-0.301, 0.0220, 0.006), (-0.304, -0.0900, 0.010), (-0.2905, -0.0930, 0.003), (-0.2905, 0.0270, 0.003)], 0.0400, 'rubber', bevel=0.0035, segments=2)
    for i in range(9):
        z = 0.010 - i * 0.0112
        cut(pad, box('cutter', (0.0070, 0.05, 0.0034), (-0.3035 - (0.010 - z) * 0.025, 0, z), None, keep=False))
    backup_sight(-0.082, 0.0370, True)
    backup_sight(0.316, 0.0370, False)
    return dict(length=0.748, grip=(0.004, -0.060, 0), muzzle=(0.444, 0, 0), eject=(-0.13, 0.008, 0.022), rail=-0.02, stamps=[('VX-9   5.56', -0.040, 0.010, 0.0075), ('VX-9   5.56', -0.040, 0.010, 0.0075, 'left')])


def guns_part(name):
    return next(p for p in kit.parts if p.name.split('.')[0] == name)


def pistol():
    """A polymer pistol with a steel slide. x = 0 is the middle of the grip, z = 0 the bore."""
    # Slide.
    slide = plate('slide', [(-0.0145, -0.0105), (0.0145, -0.0105), (0.0145, 0.0085, 0.003), (0.0100, 0.0150, 0.002), (-0.0100, 0.0150, 0.002), (-0.0145, 0.0085, 0.003)], 0.187, 'blued', y=0.0195, axis='x', bevel=0.0012, segments=2)
    cut(slide, slot(0.0220, 0.0560, 0.0035, 0.03, width=0.022, y=-0.0070, radius=0.002))
    for side in (1, -1):
        for start, count in ((-0.0660, 7), (0.0800, 5)):
            for i in range(count):
                x = start + i * 0.0050
                cut(slide, plate('cutter', [(x, -0.0085), (x + 0.0024, -0.0085), (x + 0.0050, 0.0100), (x + 0.0026, 0.0100)], 0.0030, None, y=side * 0.0148, bevel=0, keep=False))
        plate('sideline', [(-0.030, -0.0102), (0.0740, -0.0102), (0.0740, -0.0092), (-0.030, -0.0092)], 0.0004, 'steel', y=side * 0.0145, bevel=0)
    cut(slide, rod('cutter', (0.06, 0, 0), (0.13, 0, 0), 0.0078, None, sides=20, keep=False), rod('cutter', (0.09, 0, -0.0078), (0.13, 0, -0.0078), 0.0034, None, sides=12, keep=False))
    pipe('barrel', (0.0, 0, 0), (0.1155, 0, 0), 0.0070, 0.0046, 'steel', sides=22, depth=0.05)
    rod('spring', (0.05, 0, -0.0078), (0.1110, 0, -0.0078), 0.0031, 'gunmetal', sides=12)
    box('chamber', (0.0330, 0.0200, 0.0150), (0.0390, -0.0014, 0.0068), 'steel', bevel=0.0014)
    box('extractor', (0.0200, 0.0010, 0.0032), (0.0100, -0.0146, 0.0052), 'steel', bevel=0.0004)
    # Sights with three white dots.
    rear = plate('rear', [(-0.0660, 0.0145), (-0.0490, 0.0145), (-0.0530, 0.0205), (-0.0650, 0.0215)], 0.0200, 'gunmetal', bevel=0.0010)
    cut(rear, slot(-0.08, -0.04, 0.0172, 0.03, width=0.0038, radius=0))
    plate('front', [(0.0920, 0.0145), (0.1060, 0.0145), (0.1040, 0.0165), (0.0960, 0.0208)], 0.0036, 'gunmetal', bevel=0.0005)
    for y in (-0.0063, 0.0063):
        rod('dot', (-0.0660, y, 0.0183), (-0.0652, y, 0.0183), 0.0011, 'white', sides=10, chamfer=0)
    rod('dot', (0.0950, 0, 0.0188), (0.0964, 0, 0.0188), 0.0012, 'white', sides=10, chamfer=0)

    # Frame, with a rail for a light, and the grip.
    frame = plate('frame', [(-0.0700, -0.0100, 0.002), (0.1080, -0.0100, 0.002), (0.1080, -0.0220, 0.004), (0.0520, -0.0250, 0.004), (0.0280, -0.0270, 0.004), (-0.0480, -0.0310, 0.010), (-0.0640, -0.0215, 0.006), (-0.0760, -0.0170, 0.003), (-0.0770, -0.0125, 0.002)], 0.0265, 'polymer', bevel=0.0022, segments=2)
    for side in (1, -1):
        cut(frame, box('cutter', (0.050, 0.0030, 0.0026), (0.0890, side * 0.0132, -0.0185), None, keep=False))
        box('stop', (0.0260, 0.0022, 0.0040), (0.0100, side * 0.0138, -0.0140), 'gunmetal', bevel=0.0008)
        rod('pin', (0.0330, side * 0.0125, -0.0195), (0.0330, side * 0.0138, -0.0195), 0.0020, 'gunmetal', sides=10)
        rod('pin', (-0.0400, side * 0.0125, -0.0190), (-0.0400, side * 0.0138, -0.0190), 0.0016, 'gunmetal', sides=10)
    for x in (0.0760, 0.0880):
        cut(frame, box('cutter', (0.0042, 0.05, 0.0034), (x, 0, -0.0238), None, keep=False))
    loft('grip', [held(-0.0190, -0.0230, 0.0270, 0.0560, 0.10, 3.4), held(-0.0230, -0.0360, 0.0275, 0.0510, 0.26, 3.1), held(-0.0270, -0.0520, 0.0290, 0.0480, 0.30, 2.9), held(-0.0330, -0.0720, 0.0300, 0.0490, 0.31, 2.9), held(-0.0390, -0.0920, 0.0295, 0.0490, 0.31, 3.0), held(-0.0440, -0.1090, 0.0300, 0.0500, 0.31, 3.2)], 'polymer', sides=28)
    for side in (1, -1):
        for row in range(10):
            for col in range(6):
                t = row / 9
                x = -0.0275 - 0.0165 * t - 0.0125 + col * 0.0048 + (row % 2) * 0.0010
                z = -0.0480 - 0.0540 * t + (col - 2.5) * 0.0016
                box('stipple', (0.0030, 0.0024, 0.0030), (x, side * (0.0138 - abs(col - 2.5) ** 2 * 0.00018), z), 'rubber', bevel=0.0007, turn=(0, 0.31 + math.pi / 4, 0))
    for i in range(9):
        t = i / 8
        box('strap', (0.0030, 0.0170, 0.0024), (-0.0035 - 0.0185 * t, 0, -0.0430 - 0.0560 * t), 'rubber', bevel=0.0007, turn=(0, 0.31, 0))
    loft('magfoot', [held(-0.0447, -0.1095, 0.0290, 0.0520, 0.31, 4), held(-0.0452, -0.1110, 0.0305, 0.0560, 0.31, 4), held(-0.0470, -0.1180, 0.0305, 0.0560, 0.31, 4), held(-0.0475, -0.1195, 0.0280, 0.0530, 0.31, 4)], 'polymer', sides=24)
    wire('guard', curve([(0.0020, 0, -0.0300), (0.0060, 0, -0.0460), (0.0160, 0, -0.0545), (0.0360, 0, -0.0560), (0.0500, 0, -0.0500), (0.0540, 0, -0.0360), (0.0560, 0, -0.0230)], 5), 0.0022, 'polymer', sides=10, flat=2.8)
    trigger(0.0220, -0.0250, 'polymer', 0.88)
    box('catch', (0.0070, 0.0305, 0.0070), (-0.0060, 0, -0.0380), 'gunmetal', bevel=0.0014)
    return dict(length=0.2, grip=(-0.0290, -0.0480, 0), muzzle=(0.1155, 0, 0), eject=(0.039, 0.012, 0.012), rail=0.012, texture=1024, stamps=[('KP-9   9x19', 0.030, 0.003, 0.0055, 'left')])


def knife():
    """A field knife: blade along +X, sharp side down."""
    guard_x, tip_x = 0.0, 0.176
    thick = 0.0046

    def outline(x):
        """Top of the blade, where the grind begins, and the edge."""
        t = x / tip_x
        top = 0.0145 if t < 0.62 else 0.0145 - 0.0125 * ((t - 0.62) / 0.38) ** 1.5
        edge = -0.0145 if t < 0.55 else -0.0145 + 0.0165 * ((t - 0.55) / 0.45) ** 2.0
        grind = top + (edge - top) * (0.46 if t < 0.55 else 0.46 - 0.10 * (t - 0.55) / 0.45)
        return top, grind, edge
    xs = [guard_x - 0.004, 0.010, 0.020] + [0.020 + (tip_x - 0.020) * i / 18 for i in range(1, 19)]
    flat, sharp = bmesh.new(), bmesh.new()
    flats, sharps = [], []
    for x in xs:
        top, grind, edge = outline(max(x, 0))
        last = x >= tip_x - 1e-6
        half = thick / 2 * (1 if x < 0.11 else max(0.12, 1 - (x - 0.11) / (tip_x - 0.11) * 0.88))
        blunt = x <= 0.010
        flats.append([flat.verts.new((x, y, z)) for y, z in ((-half * 0.75, top), (half * 0.75, top), (half, top - 0.0016 if not last else top - 0.0002), (half, grind), (-half, grind), (-half, top - 0.0016 if not last else top - 0.0002))])
        low = half if blunt else 0.00022
        sharps.append([sharp.verts.new((x, y, z)) for y, z in ((-half, grind), (half, grind), (low, edge), (-low, edge))])
    for bm, rings in ((flat, flats), (sharp, sharps)):
        n = len(rings[0])
        for a, b in zip(rings, rings[1:]):
            for i in range(n):
                bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    blade = kit._finish(flat, 'blade', 'blade', smooth=18)
    kit._finish(sharp, 'edge', 'edge', smooth=18)
    for side in (1, -1):
        cut(blade, slot(0.022, 0.108, 0.0042, 0.0092, width=0.0018, y=side * thick / 2, radius=0.0024))
    for i in range(7):
        x = 0.030 + i * 0.0068
        cut(blade, plate('cutter', [(x, 0.0125), (x + 0.0040, 0.0165), (x - 0.0010, 0.0165)], 0.02, None, bevel=0, keep=False))
    # Guard, handle with finger grooves, pommel.
    hilt = plate('hilt', [(-0.0075, 0.0205, 0.002), (0.0, 0.0205, 0.002), (0.0012, 0.0100), (0.0012, -0.0150), (0.0035, -0.0270, 0.003), (-0.0040, -0.0275, 0.003), (-0.0075, -0.0150)], 0.0150, 'gunmetal', radius=0.001, bevel=0.0018, segments=2)
    cut(hilt, rod('cutter', (-0.0022, -0.02, -0.0215), (-0.0022, 0.02, -0.0215), 0.0020, None, sides=10, keep=False))
    loft('handle', [across(-0.0070, 0, 0.0195, 0.0270, 2.8), across(-0.0120, 0, 0.0215, 0.0290, 2.7), across(-0.0230, 0.0008, 0.0225, 0.0268, 2.6), across(-0.0340, 0, 0.0235, 0.0300, 2.6), across(-0.0450, 0.0008, 0.0232, 0.0272, 2.6), across(-0.0560, 0, 0.0238, 0.0302, 2.6), across(-0.0670, 0.0008, 0.0230, 0.0272, 2.6), across(-0.0790, 0, 0.0228, 0.0296, 2.7), across(-0.0920, 0, 0.0220, 0.0300, 2.7), across(-0.1040, 0, 0.0205, 0.0290, 2.8)], 'rubber', sides=24)
    for i in range(15):
        x = -0.0165 - i * 0.0056
        loft('wrap', [across(x - 0.0012, 0.0004, 0.0215, 0.0272, 2.7), across(x - 0.0006, 0.0004, 0.0246, 0.0304, 2.7), across(x + 0.0006, 0.0004, 0.0246, 0.0304, 2.7), across(x + 0.0012, 0.0004, 0.0215, 0.0272, 2.7)], 'rubber', sides=24)
    pommel = loft('pommel', [across(-0.1030, 0, 0.0200, 0.0290, 3), across(-0.1050, 0, 0.0225, 0.0315, 3), across(-0.1170, 0, 0.0215, 0.0310, 3), across(-0.1215, 0, 0.0150, 0.0230, 3)], 'gunmetal', sides=24, smooth=35)
    cut(pommel, rod('cutter', (-0.1120, -0.02, 0), (-0.1120, 0.02, 0), 0.0036, None, sides=14, keep=False))
    return dict(length=0.3, grip=(-0.055, 0.0, 0), muzzle=(tip_x, 0, 0), eject=(0, 0, 0), texture=1024)


def launcher():
    """A shoulder tube for rockets. x = 0 is the middle, z = 0 the tube's axis."""
    pipe('tube', (-0.36, 0, 0), (0.470, 0, 0), 0.0425, 0.0365, 'olive', sides=40, depth=0.24)
    lathe('rocket', [(0.24, 0.0355), (0.300, 0.0355), (0.345, 0.0300), (0.385, 0.0200), (0.410, 0.0090), (0.413, 0.0)], 'gunmetal', sides=28)
    lathe('rocketband', [(0.292, 0.0345), (0.293, 0.0361), (0.300, 0.0361), (0.301, 0.0345)], 'stripe', sides=28)
    # Front ring with a rubber lip, and the flared back.
    lathe('lip', [(0.4500, 0.0420), (0.4520, 0.0510), (0.4560, 0.0535), (0.4900, 0.0535), (0.4960, 0.0500), (0.4960, 0.0400), (0.4930, 0.0370), (0.4600, 0.0366)], 'rubber', sides=40)
    for i in range(12):
        a = math.pi * 2 * i / 12
        box('knurl', (0.0240, 0.0130, 0.0040), (0.4730, 0.0540 * math.sin(a), 0.0540 * math.cos(a)), 'rubber', bevel=0.0014, turn=(-a, 0, 0))
    lathe('collar', [(-0.3780, 0.0400), (-0.3760, 0.0490), (-0.3730, 0.0505), (-0.3380, 0.0505), (-0.3350, 0.0490), (-0.3330, 0.0420)], 'gunmetal', sides=40)
    lathe('cone', [(-0.3700, 0.0440), (-0.3900, 0.0450), (-0.4700, 0.0700), (-0.4940, 0.0730), (-0.5000, 0.0705), (-0.5000, 0.0665), (-0.4950, 0.0650), (-0.3900, 0.0360), (-0.3300, 0.0340), (-0.3300, 0.0)], 'gunmetal', sides=40)
    for i in range(10):
        _fin(math.pi * 2 * i / 10, 0.0468, 0.0660)
    # Raised bands and long ribs on the tube.
    for x0, x1, mat in ((-0.300, -0.286, 'gunmetal'), (-0.060, -0.044, 'gunmetal'), (0.128, 0.144, 'gunmetal'), (0.400, 0.416, 'gunmetal')):
        lathe('band', [(x0, 0.0415), (x0 + 0.0008, 0.0458), (x0 + 0.0022, 0.0470), (x1 - 0.0022, 0.0470), (x1 - 0.0008, 0.0458), (x1, 0.0415)], mat, sides=40)
        box('buckle', ((x1 - x0) * 1.5, 0.0110, 0.0200), ((x0 + x1) / 2, 0.0480, 0.012), mat, bevel=0.0016)
        rod('bolt', ((x0 + x1) / 2, 0.052, 0.012), ((x0 + x1) / 2, 0.0555, 0.012), 0.0045, 'steel', sides=6)
    lathe('stripe', [(0.4240, 0.0424), (0.4242, 0.0429), (0.4358, 0.0429), (0.4360, 0.0424)], 'stripe', sides=40)
    for i in range(5):
        a = math.radians(-58 + i * 29)
        box('rib', (0.2060, 0.0060, 0.0040), (-0.1730, 0.0432 * math.sin(a), 0.0432 * math.cos(a)), 'olive', bevel=0.0014, turn=(-a, 0, 0))
    # Label plates, in white lines.
    for i, wide in enumerate((0.052, 0.040, 0.046, 0.026)):
        a = math.radians(-62 - i * 7.5)
        box('label', (wide, 0.0024, 0.0005), (0.2200 + wide / 2, 0.0426 * math.sin(a), 0.0426 * math.cos(a)), 'white', bevel=0, turn=(-a, 0, 0))

    # Fire unit under the tube, with the grip and the trigger.
    unit = plate('unit', [(-0.082, -0.0350), (0.126, -0.0350), (0.126, -0.0560, 0.006), (0.100, -0.0720, 0.006), (-0.030, -0.0720, 0.006), (-0.082, -0.0560, 0.010)], 0.0360, 'polymer', radius=0.002, bevel=0.0032, segments=2)
    for side in (1, -1):
        cut(unit, slot(0.040, 0.088, -0.0640, -0.0520, width=0.0030, y=side * 0.018, radius=0.003))
        for x, z in ((-0.062, -0.050), (0.026, -0.060), (0.112, -0.050)):
            screw((x, side * 0.0178, z), side, 0.0040)
        lathe('safety', [(0, 0.0072), (0.0024, 0.0066), (0.0030, 0)], 'steel', (-0.012, side * 0.0178, -0.0585), (0, side, 0), 16)
    box('safetytab', (0.0200, 0.0040, 0.0050), (-0.0050, 0.0215, -0.0560), 'stripe', bevel=0.0012, turn=(0, -0.3, 0))
    loft('grip', [held(-0.0060, -0.0680, 0.0320, 0.0500, 0.12, 3), held(-0.0100, -0.0800, 0.0310, 0.0460, 0.22, 2.7), held(-0.0160, -0.0980, 0.0325, 0.0450, 0.28, 2.6), held(-0.0230, -0.1220, 0.0325, 0.0455, 0.28, 2.6), held(-0.0295, -0.1450, 0.0335, 0.0490, 0.26, 2.7), held(-0.0300, -0.1490, 0.0290, 0.0430, 0.26, 2.7)], 'polymer', sides=28)
    for side in (1, -1):
        for i in range(8):
            t = i / 7
            box('groove', (0.0260, 0.0024, 0.0026), (-0.0130 - 0.0140 * t, side * 0.0152, -0.0890 - 0.0480 * t), 'rubber', bevel=0.0008, turn=(0, 0.28, 0))
    wire('guard', curve([(0.0100, 0, -0.0710), (0.0140, 0, -0.0900), (0.0260, 0, -0.1010), (0.0480, 0, -0.1010), (0.0620, 0, -0.0900), (0.0680, 0, -0.0700)], 5), 0.0024, 'polymer', sides=10, flat=3.0)
    trigger(0.0340, -0.0700, 'gunmetal', 1.05)
    # Front handle.
    plate('mount', [(0.196, -0.0360), (0.256, -0.0360), (0.248, -0.0580, 0.004), (0.204, -0.0580, 0.004)], 0.0300, 'polymer', radius=0.002, bevel=0.0026)
    loft('foregrip', [held(0.2260, -0.0560, 0.0290, 0.0360, 0, 2.6), held(0.2260, -0.0640, 0.0270, 0.0320, 0, 2.4), held(0.2250, -0.0860, 0.0300, 0.0350, 0.05, 2.3), held(0.2240, -0.1080, 0.0290, 0.0340, 0.05, 2.3), held(0.2230, -0.1280, 0.0310, 0.0370, 0.03, 2.4), held(0.2230, -0.1320, 0.0260, 0.0310, 0.03, 2.4)], 'polymer', sides=24)
    for i in range(6):
        z = -0.0760 - i * 0.0082
        loft('foreridge', [held(0.2252, z, 0.0285, 0.0335, 0.05, 2.3), held(0.2252, z - 0.0010, 0.0314, 0.0364, 0.05, 2.3), held(0.2251, z - 0.0030, 0.0314, 0.0364, 0.05, 2.3), held(0.2250, z - 0.0040, 0.0285, 0.0335, 0.05, 2.3)], 'rubber', sides=24)
    # Pad where it lies on the shoulder.
    plate('shoulder', [(-0.262, -0.0380), (-0.120, -0.0380), (-0.128, -0.0560, 0.008), (-0.160, -0.0640, 0.030), (-0.222, -0.0640, 0.030), (-0.254, -0.0560, 0.008)], 0.0460, 'rubber', radius=0.003, bevel=0.0050, segments=3)
    # The sight on the left: a box with a lens, standing on an arm.
    plate('arm', [(0.030, 0.0360), (0.100, 0.0360), (0.092, 0.0560), (0.038, 0.0560)], 0.0340, 'gunmetal', y=0.018, radius=0.003, bevel=0.0020)
    sight = plate('sightbox', [(0.012, 0.0540, 0.006), (0.108, 0.0540, 0.004), (0.112, 0.0980, 0.006), (0.096, 0.1040, 0.008), (0.020, 0.1000, 0.010)], 0.0420, 'olive', y=0.022, radius=0.004, bevel=0.0034, segments=2)
    cut(sight, box('cutter', (0.0160, 0.0310, 0.0310), (0.1110, 0.022, 0.0770), None, keep=False), rod('cutter', (-0.01, 0.022, 0.0780), (0.0200, 0.022, 0.0780), 0.0115, None, sides=20, keep=False))
    box('lens', (0.0020, 0.0310, 0.0310), (0.1040, 0.022, 0.0770), 'glass', bevel=0)
    lathe('eyecup', [(0.0200, 0.0115), (-0.0060, 0.0145), (-0.0100, 0.0160), (-0.0120, 0.0155), (-0.0120, 0.0125), (0.0120, 0.0105), (0.0120, 0)], 'rubber', (0, 0.022, 0.0780), sides=22)
    lathe('eyeglass', [(0.0040, 0.0112), (0.0045, 0)], 'glass', (0, 0.022, 0.0780), sides=22)
    for x in (0.040, 0.066):
        lathe('dial', [(0, 0.0090), (0.0050, 0.0090), (0.0062, 0.0078), (0.0062, 0)], 'polymer', (x, 0.0425, 0.0790), 'y', 18)
    box('battery', (0.0420, 0.0200, 0.0070), (0.0560, 0.022, 0.1035), 'gunmetal', bevel=0.0016, turn=(0, -0.05, 0))
    # Handle for carrying it.
    wire('carry', curve([(-0.262, 0, 0.0440), (-0.258, 0, 0.0660), (-0.240, 0, 0.0780), (-0.180, 0, 0.0800), (-0.120, 0, 0.0780), (-0.102, 0, 0.0660), (-0.098, 0, 0.0440)], 5), 0.0050, 'gunmetal', sides=12, flat=1.4)
    loft('carrygrip', [across(-0.232, 0.0790, 0.0180, 0.0160, 2.5), across(-0.228, 0.0795, 0.0220, 0.0200, 2.5), across(-0.132, 0.0795, 0.0220, 0.0200, 2.5), across(-0.128, 0.0790, 0.0180, 0.0160, 2.5)], 'rubber', sides=20)
    return dict(length=1.0, grip=(-0.013, -0.100, 0), muzzle=(0.4960, 0, 0), eject=(-0.500, 0, 0))


def _fin(a, r0, r1):
    """A rib that follows the cone at the back."""
    bm = bmesh.new()
    half = 0.0024
    ring = []
    for x, r, tall in ((-0.3930, r0 - 0.003, 0.004), (-0.4680, r1 + 0.0015, 0.004)):
        for y, extra in ((-half, -0.004), (half, -0.004), (half * 0.7, tall), (-half * 0.7, tall)):
            rr = r + extra
            ring.append(bm.verts.new((x, rr * math.sin(a) + y * math.cos(a), rr * math.cos(a) - y * math.sin(a))))
    b, f = ring[:4], ring[4:]
    bm.faces.new(b)
    bm.faces.new(f)
    for i in range(4):
        bm.faces.new((b[i], b[(i + 1) % 4], f[(i + 1) % 4], f[i]))
    return kit._finish(bm, 'fin', 'gunmetal', 0.0008)


GUNS = {'vx9': vx9, 'pistol': pistol, 'knife': knife, 'launcher': launcher}
