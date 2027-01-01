"""The prison's steel. Python with Pillow and numpy; writes mill, relief, orm, scale and grime.webp.

A tile is four metres by two and it repeats, so nothing in it may be recognisable: no single stain, no spot.
What makes one place different from the next (soot, water, rust, dust) is in grime.webp, which the shader lays
over whole objects in metres (rackSteel in src/render/opening/cabinet/rackParts.js). All noise wraps."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

out = Path('assets/opening/cabinet')
rng = np.random.default_rng(613)
w, h = 2048, 1024                                   # for 4 m by 2 m: two pixels a millimetre and a bit over a half


def sat(t):
    return np.clip(t, 0, 1)


def noise(lo, hi, a=1., b=1., fall=1., size=(w, h)):
    """Wrapping noise with waves from lo to hi to the metre. a, b stretch it along and across. Mean 0, deviation 1."""
    W, H = size
    metres = (4, 2) if size == (w, h) else (1, 1)
    fx, fy = np.fft.fftfreq(W, metres[0]/W)[None, :]*a, np.fft.fftfreq(H, metres[1]/H)[:, None]*b
    f = np.hypot(fx, fy)
    keep = np.where(f > 0, np.maximum(f, 1e-6)**-fall, 0)*np.exp(-(f/hi)**4)*(1-np.exp(-(f/lo)**4))
    t = np.fft.ifft2(np.fft.fft2(rng.standard_normal((H, W)))*keep).real
    return ((t-t.mean())/t.std()).astype('f')


def strokes(n, long, slope, wide=(1, 3), size=(w, h)):
    """Scratches that run over the edge and come back on the other side."""
    W, H = size
    im = Image.new('L', (W*3, H*3))
    pen = ImageDraw.Draw(im)
    for _ in range(n):
        a, b = rng.integers([W, H])
        dx, dy, k, t = rng.integers(*long), rng.normal(0, slope), int(rng.integers(40, 255)), int(rng.integers(*wide))
        for i in range(2):
            for j in range(2):
                pen.line((a+W*(i+.5), b+H*(j+.5), a+W*(i+.5)+dx, b+H*(j+.5)+dy*dx), k, t)
    whole = np.asarray(im).astype('f')/255
    return np.maximum.reduce([whole[H*j:H*(j+1), W*i:W*(i+1)] for i in range(3) for j in range(3)])


def normals(height):
    dx = (np.roll(height, -1, 1)-np.roll(height, 1, 1))/2
    dy = (np.roll(height, -1, 0)-np.roll(height, 1, 0))/2
    n = np.stack([-dx, dy, np.ones_like(dx)], 2)
    return n/np.linalg.norm(n, axis=2, keepdims=True)


maps = [Image.new("RGB", (2048, 2048)) for _ in range(3)]
y, x = np.mgrid[0:h, 0:w].astype('f')
# colour, roughness, metal; paint lies on top of the first
KINDS = [
    ((66, 64, 63), .56, .78, None),                 # mill scale: blue-black skin from the rolls
    ((132, 129, 124), .34, .96, None),              # rubbed bare
    ((150, 103, 44), .62, .0, (78, 74, 70)),        # old ochre: the company's yellow, three coats, under soot
    ((22, 21, 20), .50, .0, None),                  # rubber
    ((52, 49, 44), .92, .0, None),                  # basalt
    ((176, 132, 66), .33, .95, None),               # brass
    ((112, 42, 22), .70, .0, (82, 76, 70)),         # red lead
    ((146, 138, 118), .46, .0, (80, 76, 72)),       # enamel
]
for i, (base, rough0, metal0, under) in enumerate(KINDS):
    cloud, mottle, grain = noise(.3, 3, fall=1.4), noise(3, 30, fall=1.2), noise(30, 220, fall=.4)
    roll = noise(.2, 200, a=12, b=.5, fall=.8)      # along the plate, as it came out of the mill
    dent = noise(1.2, 5, fall=2)
    rgb = np.array(base, 'f')[None, None]*(1+.045*cloud+.05*mottle+.03*grain+(.04*roll if metal0 else 0))[..., None]
    height = .9*dent+.10*grain+.10*mottle
    rough, metal, ao = rough0+.05*cloud+.05*mottle+.03*grain, np.full_like(x, metal0), np.ones_like(x)
    if metal0:
        fine, deep = strokes(700, (20, 420), .03, (1, 2)), strokes(26, (60, 500), .12, (2, 4))
        height += .12*roll-.5*fine-1.5*deep
        rough += .05*roll-.10*fine-.16*deep
        rgb += (np.array([150, 146, 140])-rgb)*(.16*fine+.35*deep)[..., None]
    if i == 0:                                      # the skin has come off in flakes no bigger than a thumb
        flake = sat((mottle+.6*grain-1.75)*3)
        height -= .7*flake
        rgb += (np.array([92, 78, 66])-rgb)*.7*flake[..., None]
        rough += .2*flake
    if under:
        # Brush marks, a few runs, and nicks down to the primer and to steel.
        brush = noise(1, 160, a=9, b=.6, fall=.7)
        nick = sat((noise(6, 90, fall=.9)-2.35)*5)
        bare = sat((nick-.45)*3)
        hair = strokes(90, (30, 300), .25, (1, 3))
        height += .16*brush-.9*nick-.5*hair
        rgb *= (1+.035*brush)[..., None]
        rgb += (np.array([92, 52, 34])-rgb)*nick[..., None]*.8
        rgb += (np.array(under, 'f')-rgb)*np.maximum(bare, .55*hair)[..., None]
        metal = np.maximum(bare, .5*hair)*.8
        rough += .05*brush-.14*bare+.1*nick
    if i == 4:
        face = noise(.4, 14, fall=1.5)
        height += 9*np.abs(face)+1.2*mottle
        rgb *= (1+.10*face)[..., None]
        ao -= .25*sat(-face)
    if i == 7:
        # A row of rivets along each lap. Every two metres of wall has one, and that is how it was built.
        a, b = (x+128) % 256-128, np.minimum(y, h-y)-78
        r = np.hypot(a, b)
        ring, stud = sat((25-r)*.5)-sat((19-r)*.5), sat((16-r)*.3)
        height += 7*stud-3*ring-4*sat(1-abs(b+37)/6)
        ao -= .5*ring+.3*sat(1-abs(b+37)/7)
        rough += .1*ring
    for dst, data in zip(maps, [rgb*ao[..., None]**.5, 127.5*(1+normals(height)),
                                255*np.stack([ao, np.clip(rough, .16, .96), sat(metal)], 2)]):
        tile = Image.fromarray(np.clip(data, 0, 255).astype('uint8')).resize((1024, 512), Image.Resampling.LANCZOS)
        dst.paste(tile, (i % 2*1024, i//2*512))


def save(im, name, lossless=True):
    part = out/(name+'.part')
    im.save(part, format='WEBP', quality=93, method=4, lossless=lossless)
    part.replace(out/(name+'.webp'))


# What is seen from more than five metres is in grime. Relief keeps the most, since light lives on it: 45 MB in all with the drone.
for name, im, n in zip(['mill', 'relief', 'orm'], maps, [1024, 1536, 512]):
    save(im.resize((n, n), Image.Resampling.LANCZOS), name, False)

# One repeat is 25 cm: tooth you can only see with your nose on it. X, Y of the normal, and roughness.
s = (256, 256)
tooth = .055*noise(6, 110, fall=.6, size=s)-.10*strokes(46, (16, 130), .02, (1, 2), s)
n = normals(tooth*3)
save(Image.fromarray((sat(np.stack([.5+.5*n[..., 0], .5+.5*n[..., 1], .5+.9*(tooth-tooth.mean())], 2))*255).astype('uint8')), 'scale')

# One repeat is sixteen metres (the shader turns it for the second look, so that is never seen).
# Red: soot, large and soft. Green: what ran down, fine across and long down. Blue: where rust takes hold.
s = (512, 512)


def even(t):
    """The same amount of every value, so that a threshold in the shader means a share of the surface."""
    rank = np.empty(t.size, 'f')
    rank[np.argsort(t, axis=None)] = np.linspace(0, 1, t.size)
    return rank.reshape(t.shape)


soot = even(noise(1, 60, fall=1.7, size=s))
run = even(noise(4, 250, a=1, b=9, fall=.8, size=s)+.5*noise(1, 9, fall=1, size=s))
rust = even(noise(3, 200, fall=1.25, size=s)+.35*noise(1, 4, fall=1, size=s))
save(Image.fromarray((np.stack([soot, run, rust], 2)*255).astype('uint8')), 'grime')
