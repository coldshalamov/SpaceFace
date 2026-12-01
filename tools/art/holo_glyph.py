# Turn a top-down hull render into an instrument-light glyph: the render's own panel detail tinted
# phosphor, alpha from its luminance inside the hull mask, plus a crisp outline. Nose up.
import sys
from PIL import Image, ImageFilter, ImageChops, ImageOps
src, out, rot = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 90
im = Image.open(src).convert('RGBA').rotate(rot, expand=True, resample=Image.BICUBIC)
bbox = im.getchannel('A').getbbox()
pad = 24
im = im.crop((max(0, bbox[0]-pad), max(0, bbox[1]-pad), min(im.width, bbox[2]+pad), min(im.height, bbox[3]+pad)))
side = max(im.size)
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.alpha_composite(im, ((side-im.width)//2, (side-im.height)//2))
im = sq.resize((512, 512), Image.LANCZOS)
a = im.getchannel('A')
mask = a.point(lambda v: 255 if v > 90 else 0)

def _stretches(line):
    """The lit stretches of one line of a mask, as [start, end)."""
    out = []
    i = 0
    n = len(line)
    while i < n:
        if line[i]:
            j = line.index(0, i) if 0 in line[i:] else n
            out.append((i, j))
            i = j
        else:
            i += 1
    return out

def along(mask, vertical, k, what):
    """Erode, dilate, open or close a mask along its columns (`vertical`) or its rows by k px at a time.
    Over a line of 0/255 bytes only, so it needs no array library."""
    if vertical:
        w, h = mask.size
        lines = [mask.tobytes()[x::w] for x in range(w)]
    else:
        w, h = mask.size
        lines = [mask.tobytes()[y*w:(y+1)*w] for y in range(h)]
    n = len(lines[0])
    out = [None] * len(lines)
    for li, line in enumerate(lines):
        res = bytearray(n)
        for a, b in _stretches(line):
            if what == 'erode':
                a, b = a + k, b - k
            elif what == 'dilate':
                a, b = max(0, a - k), min(n, b + k)
            elif what == 'open':
                if b - a < 2 * k + 1: continue
            if a < b: res[a:b] = b'\xff' * (b - a)
        if what == 'close':
            dil = bytearray(n)
            for a, b in _stretches(line):
                dil[max(0, a - k):min(n, b + k)] = b'\xff' * (min(n, b + k) - max(0, a - k))
            res = bytearray(n)
            for a, b in _stretches(dil):
                a, b = a + k, b - k
                if a < b: res[a:b] = b'\xff' * (b - a)
        out[li] = res
    flat = bytearray(len(lines) * n)
    for li, res in enumerate(out):
        if vertical: flat[li::len(lines)] = res
        else: flat[li*n:(li+1)*n] = res
    return Image.frombytes('L', mask.size, bytes(flat))

# The outline follows the hull's form, not its fittings. A plan render's upright edges carry the
# model's ribs and latches (the Kestrel's pod locks stand 4 px out every 21 px here): drawn round
# each one, the outline was a sawtooth that read as a stair-stepped edge at the cluster's 164 px.
# So the silhouette is closed down its columns, which fills the recess between two ribs -- and only
# where the fill lands in a body's own band: within 10 px, along the row, of the body with its
# fittings taken off (opened: anything thinner than 17 px along the column is gone). Height alone
# could not tell a rib's recess from the gap between two parts: the Colossus hangs its pods 30 px
# off the hull on rods, and a plain closing welded each rod to the pods above and below it.
RIB = 8
body = along(mask, True, RIB, 'open')
band = along(body, False, 10, 'dilate')
recess = ImageChops.subtract(along(mask, True, RIB, 'close'), mask)
solid = ImageChops.lighter(mask, ImageChops.multiply(recess, band))
lum = ImageOps.autocontrast(im.convert('L'), cutoff=2)
# alpha inside: 0.16 .. 0.72 by luminance
inner = Image.eval(lum, lambda v: int(26 + (v / 255) ** 0.9 * 118))
inner = ImageChops.multiply(inner, solid)
edge = ImageChops.subtract(solid.filter(ImageFilter.MaxFilter(5)), solid.filter(ImageFilter.MinFilter(3)))
edge = edge.filter(ImageFilter.GaussianBlur(0.6))
alpha = ImageChops.lighter(inner, edge)
tint = Image.new('RGB', im.size, (223, 238, 255))
outim = Image.merge('RGBA', (*tint.split(), alpha))
outim.save(out, 'WEBP', quality=90, method=6)
prev = Image.new('RGBA', outim.size, (8, 10, 14, 255)); prev.alpha_composite(outim); prev.convert('RGB').save(out.rsplit('.', 1)[0] + '_prev.jpg', quality=88)
print('ok', out)
