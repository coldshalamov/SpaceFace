"""Bake the two Swarm planet surfaces from SpaceFace's reviewed terrain tiles.

Requires Pillow and NumPy. The equirectangular bake samples on the unit sphere
so the material stays continuous over the antimeridian and around both poles.
"""

import argparse
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
TILES = ROOT / 'assets/ships/release/surfaces/planet-detail'
SIZE = (2048, 1024)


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


def equirectangular_directions(width, height, start, stop):
    longitude = ((np.arange(width) + 0.5) / width - 0.5) * np.pi * 2
    latitude = (0.5 - (np.arange(start, stop) + 0.5) / height) * np.pi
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


@lru_cache(maxsize=3)
def read_tile(name, size=384):
    with Image.open(TILES / name) as image:
        return np.asarray(image.convert('L').resize((size, size), Image.Resampling.LANCZOS)) / 255


def local_frame(xyz, center):
    """Tangent coordinates at a landmark and a falloff to its local hemisphere."""
    x, y, z = xyz
    cx, cy, cz = center / np.linalg.norm(center)
    side = np.hypot(cx, cy)
    u = (x * cy - y * cx) / side
    v = z * side - (x * cx + y * cy) * cz / side
    return u, v, smoothstep(0.46, 0.86, x * cx + y * cy + z * cz)


def tint(rgb, colour, amount):
    return rgb + (np.asarray(colour) - rgb) * np.clip(amount, 0, 1)[..., None]


def ice_surface(xyz):
    x, y, z = xyz
    tile = read_tile('ice.jpg', 1024)
    plates = triplanar(tile, xyz, 1.35)
    frost = triplanar(tile, xyz, 3.9)
    latitude_bands = 0.5 + 0.5 * np.sin(4.2 * y + 1.8 * np.sin(2.8 * z - 2.1 * x))
    snow = smoothstep(0.46, 0.72, plates * 0.70 + frost * 0.15 + latitude_bands * 0.21)
    ice = colour_ramp((9, 22, 27), (77, 117, 122), smoothstep(0.14, 0.74, plates))
    ice = tint(ice, (137, 171, 174), snow * 0.58)

    # Cryo's western break looks down on two sheets grinding past each other.
    # The deep lead narrows up-current. Pack fragments collect on its bright edge.
    u, v, falloff = local_frame(xyz, (0.60, 0.72, 0.29))
    grain = plates - 0.5
    fold = 0.052 * np.sin(10 * u + 0.4) + 0.015 * np.sin(36 * u + 0.6)
    shear = v - 0.43 * u - fold + 0.038 * grain + 0.005 * np.sin(118 * u)
    width = 0.021 + 0.063 * smoothstep(-0.34, 0.24, u) + 0.016 * np.sin(16 * u)
    seam = 0.014 * np.sin(41 * u + 0.7) + 0.011 * np.sin(23 * v - 55 * u)
    edge = np.abs(shear) - width + seam + 0.02 * grain
    coast = smoothstep(-0.08, 0.21, shear)
    ice = tint(ice, (29, 57, 69), (1 - coast) * falloff * 0.33)
    ice = tint(ice, (126, 158, 162), snow * coast * falloff * 0.44)
    deep = colour_ramp((6, 25, 40), (33, 91, 103), frost)
    ice = tint(ice, deep, (1 - smoothstep(-0.017, 0.009, edge)) * falloff * 0.91)
    toe = 1 - smoothstep(0.002, 0.013, np.abs(edge + 0.007))
    ice = tint(ice, (8, 29, 40), toe * falloff * (0.42 + 0.41 * coast))
    ridge = (1 - smoothstep(0.002, 0.014, np.abs(edge - 0.008))) * (0.16 + 0.91 * plates)
    floes = smoothstep(0.55, 0.68, plates + 0.071 * np.sin(57 * u + 62 * v))
    floes *= (1 - smoothstep(0.0, 0.095, np.abs(edge))) * (0.55 + 0.39 * frost)
    ice = tint(ice, (159, 196, 194), (ridge + floes) * falloff)

    # Offset cracks run onto the dry plate, fading under windblown frost.
    branch = shear + 0.77 * u + 0.022 * np.sin(21 * v) + 0.041 * grain
    crack = np.minimum(np.abs(branch + 0.02), np.abs(branch - 0.039) * 2)
    cracks = (1 - smoothstep(0.002, 0.014, crack)) * smoothstep(0.02, 0.09, edge)
    return tint(ice, (13, 45, 53), cracks * falloff * (1 - snow * 0.71))


def scorched_surface(xyz):
    x, y, z = xyz
    ash = triplanar(read_tile('rock.jpg', 1024), xyz, 1.8)
    channels = triplanar(read_tile('lava.jpg', 1024), xyz, 1.14)
    active_belt = smoothstep(0.12, 0.94, np.sin(3.9 * x - 2.2 * y + 1.6 * np.sin(2.3 * z)))
    flares = smoothstep(0.55, 0.83, channels) * (0.22 + 0.78 * active_belt)
    crust = colour_ramp((37, 27, 31), (110, 65, 46), smoothstep(0.14, 0.84, ash))
    crust = tint(crust, (230, 112, 35), flares)

    # Lagrange's east lane crosses an oblique, collapsed eruption basin. Break
    # the rim where the cooling flow heads downslope, towards the reentry shelf.
    u, v, falloff = local_frame(xyz, (-0.68, 0.73, 0.08))
    grain = ash - 0.5
    normal = v - 0.17 * u - 0.019 * np.sin(25 * u) + 0.017 * grain
    fault = normal - 0.027 * np.sin(12 * u + 0.3) + 0.009 * np.sin(60 * u)
    ru = u + 0.013 * np.sin(31 * v + 0.4) + 0.018 * grain
    rv = v - 0.15 * u + 0.012 * np.sin(43 * u + 0.7)
    distance = np.hypot(ru * 0.86, rv * 1.2)
    rim = distance - 0.135 + 0.022 * grain + 0.013 * (channels - 0.5)
    breach = smoothstep(0.015, 0.149, u) * (1 - smoothstep(0.0, 0.069, np.abs(fault)))
    relief = (1 - breach) * falloff
    light = smoothstep(-0.14, 0.12, ru + rv * 0.59)
    floor = (1 - smoothstep(-0.047, 0.004, rim)) * falloff
    talus = (1 - smoothstep(0.0, 0.12, np.abs(rim))) * relief
    crust = tint(crust, (111, 63, 45), talus * (0.31 + grain))
    crust = tint(crust, (33, 25, 32), floor * 0.8)
    cliff = (1 - smoothstep(0.004, 0.028, np.abs(rim + 0.016))) * relief
    crust = tint(crust, (22, 16, 23), cliff * (0.36 + light * 0.57))
    ridge = (1 - smoothstep(0.002, 0.014, np.abs(rim - 0.006))) * relief
    crust = tint(crust, (168, 97, 57), ridge * (0.31 + light * 0.46 + grain * 0.78))
    # Stepped collapse scars, interrupted by radial slides in the ash.
    slump = 0.026 + 0.013 * np.sin(43 * rv + 15 * ru) + grain * 0.017
    terrace = 1 - smoothstep(0.001, 0.009, np.abs(rim + slump + 0.009))
    crust = tint(crust, (132, 64, 39), terrace * relief * (0.22 + light * 0.38))

    flow = smoothstep(-0.03, 0.10, u) * (1 - smoothstep(0.27, 0.63, u)) * falloff
    spill = (1 - smoothstep(0.003, 0.06, np.abs(fault))) * flow
    crust = tint(crust, (37, 25, 32), spill * 0.87)
    throat = (1 - smoothstep(0.002, 0.014, np.abs(fault))) * flow
    vents = smoothstep(0.35, 0.72, channels + grain * 0.3)
    pool = (1 - smoothstep(0.015, 0.092, distance + grain * 0.025)) * floor
    fissures = smoothstep(0.39, 0.78, channels) * (floor + spill)
    # Rafts of cooled basalt split the hot surface. Small vents stay bright
    # while the broad pool remains below the weapons and hazard colours.
    buckle = np.sin(82 * ru - 41 * rv + 3 * grain) + 0.64 * np.sin(148 * rv + 1.8 * channels)
    scoria = smoothstep(0.06, 0.63, buckle) * (1 - smoothstep(0.52, 0.91, channels))
    heat = (0.48 + vents * 0.40) * (pool + throat) + fissures * 0.43
    return tint(crust, (238, 119, 42), heat * (1 - 0.82 * scoria))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=TILES)
    output = parser.parse_args().output
    width, height = SIZE
    for name, surface in [('ice', ice_surface), ('scorched', scorched_surface)]:
        # Bake latitude strips to keep temporary triplanar buffers small.
        rgb = np.empty((height, width, 3), dtype=np.uint8)
        for row in range(0, height, 32):
            xyz = equirectangular_directions(width, height, row, row + 32)
            rgb[row:row + 32] = np.rint(np.clip(surface(xyz), 0, 255))
        path = output / f'arena-{name}.webp'
        Image.fromarray(rgb).save(path, quality=82, method=6)
        print(f'{path.name} {path.stat().st_size} bytes')


if __name__ == '__main__':
    main()
