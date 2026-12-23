"""Bake the two Swarm planet surfaces from SpaceFace's reviewed terrain tiles.

Requires Pillow and NumPy. The equirectangular bake samples on the unit sphere
so the material stays continuous over the antimeridian and around both poles.
"""

from pathlib import Path

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
TILES = ROOT / 'assets/ships/release/surfaces/planet-detail'
# Lagrange's scorched shelf fills half the picture from close by, so it carries more.
SIZES = {'ice': (512, 256), 'scorched': (2048, 1024)}


def tile_at(tile, u, v):
    height, width = tile.shape
    x, y = u * width, v * height
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    dx, dy = x - xi, y - yi
    high = tile[yi % height, xi % width] * (1 - dx) + tile[yi % height, (xi + 1) % width] * dx
    low = tile[(yi + 1) % height, xi % width] * (1 - dx) + tile[(yi + 1) % height, (xi + 1) % width] * dx
    return high * (1 - dy) + low * dy


def smoothstep(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def equirectangular_directions(width, height):
    longitude = ((np.arange(width) + 0.5) / width - 0.5) * np.pi * 2
    latitude = (0.5 - (np.arange(height) + 0.5) / height) * np.pi
    lon, lat = np.meshgrid(longitude, latitude)
    return np.stack((-np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)))


def triplanar(tile, xyz, scale):
    x, y, z = xyz
    weights = np.abs(xyz) ** 6
    weights /= weights.sum(axis=0)
    return (weights[0] * tile_at(tile, z * scale + 0.23, y * scale + 0.38)
            + weights[1] * tile_at(tile, x * scale + 0.63, z * scale + 0.11)
            + weights[2] * tile_at(tile, x * scale + 0.34, y * scale + 0.53))


def colour_ramp(low, high, amount):
    low, high = np.array(low), np.array(high)
    return low + (high - low) * amount[..., None]


def read_tile(name, size=384):
    with Image.open(TILES / name) as image:
        return np.asarray(image.convert('L').resize((size, size), Image.Resampling.LANCZOS)) / 255


def ice_surface(xyz):
    x, y, z = xyz
    tile = read_tile('ice.jpg')
    plates = triplanar(tile, xyz, 1.35)
    frost = triplanar(tile, xyz, 3.9)
    latitude_bands = 0.5 + 0.5 * np.sin(4.2 * y + 1.8 * np.sin(2.8 * z - 2.1 * x))
    snow = smoothstep(0.46, 0.72, plates * 0.70 + frost * 0.15 + latitude_bands * 0.21)
    ice = colour_ramp((35, 64, 90), (133, 179, 200), smoothstep(0.14, 0.74, plates))
    return ice * (1 - snow[..., None] * 0.58) + np.array((188, 211, 219)) * snow[..., None] * 0.58


def scorched_surface(xyz):
    x, y, z = xyz
    ash = triplanar(read_tile('rock.jpg', 1024), xyz, 1.8)
    channels = triplanar(read_tile('lava.jpg', 1024), xyz, 1.14)
    active_belt = smoothstep(0.12, 0.94, np.sin(3.9 * x - 2.2 * y + 1.6 * np.sin(2.3 * z)))
    flares = smoothstep(0.55, 0.83, channels) * (0.22 + 0.78 * active_belt)
    crust = colour_ramp((37, 27, 31), (110, 65, 46), smoothstep(0.14, 0.84, ash))
    return crust * (1 - flares[..., None]) + np.array((230, 112, 35)) * flares[..., None]


def main():
    for name, surface in [('ice', ice_surface), ('scorched', scorched_surface)]:
        lossless = name == 'ice'
        rgb = np.rint(np.clip(surface(equirectangular_directions(*SIZES[name])), 0, 255)).astype(np.uint8)
        path = TILES / f'arena-{name}.webp'
        Image.fromarray(rgb).save(path, lossless=lossless, quality=100 if lossless else 82, method=6)
        print(f'{path.relative_to(ROOT)} {path.stat().st_size} bytes')


if __name__ == '__main__':
    main()
