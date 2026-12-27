"""Draw the guns' pictures for the menu, from the side with nothing behind them.

    blender -b -noaudio -P scripts/models/menu_pictures.py -- [ak47 vx9 launcher]
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets', 'weapons')
WIDTH, HEIGHT = 320, 160


def draw(gun):
    kit.reset()
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=os.path.join(FOLDER, f'{gun}.glb'))
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = 90
    path = os.path.abspath(os.path.join(FOLDER, 'pictures', f'{gun}.webp'))
    kit.picture(path, direction=(0, -1, 0.0), size=(WIDTH, HEIGHT), samples=48, zoom=1.12, sky=1.6)
    print('MOUNT drew', path)


args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for name in args or ['ak47', 'vx9', 'launcher']:
    draw(name)
