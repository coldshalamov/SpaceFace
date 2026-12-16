"""Bake a shared, linear displacement field for the two 4x4 thermal atlases.
Run from the repo root with Python, numpy and opencv-python. No source pixels
are rewritten. RG carries fire flow and BA smoke flow in signed UV units.
"""
from pathlib import Path

import cv2
import numpy as np

cv2.setNumThreads(1)
ROOT = Path(__file__).resolve().parents[1] / 'assets/fx/sprites'
SIZE = 128
LIMIT = 0.16


def frames(name):
    atlas = cv2.imread(str(ROOT / (name + '_sheet.png')), cv2.IMREAD_UNCHANGED)
    assert atlas.shape[0] == atlas.shape[1] and atlas.shape[2] == 4
    for row in np.vsplit(atlas, 4):
        for tile in np.hsplit(row, 4):
            alpha = tile[:, :, 3].astype(np.float32) / 255
            lum = cv2.cvtColor(tile, cv2.COLOR_BGRA2GRAY)
            yield cv2.resize(((40 + 0.84 * lum) * alpha).astype(np.uint8),
                             (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def offsets(name):
    film = list(frames(name))
    result = np.zeros((SIZE * 4, SIZE * 4, 2), np.float32)
    solver = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    y, x = np.indices((SIZE, SIZE), dtype=np.float32)
    for i, (a, b) in enumerate(zip(film, film[1:])):
        forward = solver.calc(a, b, None)
        backward = solver.calc(b, a, None)
        # Put both estimates at the midpoint of the interval so the renderer
        # can backtrace the two colour samples with one lookup per fragment.
        def midpoint(v):
            return cv2.remap(v, x - v[:, :, 0] * .5, y - v[:, :, 1] * .5, cv2.INTER_LINEAR)
        velocity = (midpoint(forward) - midpoint(backward)) * .5
        velocity = cv2.GaussianBlur(velocity, (7, 7), 1.5)
        velocity[:, :, 1] *= -1
        r, c = divmod(i, 4)
        result[r*SIZE:(r+1)*SIZE, c*SIZE:(c+1)*SIZE] = velocity / SIZE
    return np.clip(np.rint(result * (127 / LIMIT)) + 128, 1, 255).astype(np.uint8)


if __name__ == '__main__':
    rgba = np.dstack((offsets('fire_burst'), offsets('smoke_billow')))
    target = ROOT / 'thermal_motion.png'
    if not cv2.imwrite(str(target), cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA)):
        raise RuntimeError(target)
    print(target, target.stat().st_size, 'bytes')

