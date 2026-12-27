"""Procedural tooling marks for foundry_stencil_atlas, in a 256 x 224 spare cell.
The RGB channels are the local material. Lighting and tint still come from the
hall's existing stencil draw. All dimensions here are final atlas pixels.
"""
from math import sin, cos, pi
from random import Random
from PIL import Image, ImageDraw, ImageFont

S = 3
OIL = (20, 17, 17, 180)
OXIDE = (130, 75, 40, 195)
CUT = (191, 183, 156, 204)
COLD = (115, 130, 137, 230)


class Plate:
    def __init__(self, w, h):
        self.image = Image.new('RGBA', (w * S, h * S))
        self.d = ImageDraw.Draw(self.image)
        self.r = Random(w * 307 + h)

    def line(self, points, colour, width=1):
        self.d.line([(x * S, y * S) for x, y in points], colour, max(1, round(width * S)), joint='curve')

    def fill(self, points, colour):
        self.d.polygon([(x * S, y * S) for x, y in points], colour)

    def arc(self, x, y, radius, start, stop, colour, width=1):
        self.d.arc(tuple(i * S for i in (x-radius, y-radius, x+radius, y+radius)),
                   start, stop, colour, max(1, round(width * S)))

    def ribbon(self, x, y, size, slope):
        # A curling strip of sheared tin, with a thin bright sheared edge.
        path = []
        for k in range(43):
            a = k * 0.35
            u, v = (a * 0.75 + sin(a) * 2) * size, cos(a) * size * 1.65
            path.append((x + u*cos(slope) - v*sin(slope), y + u*sin(slope) + v*cos(slope)))
        self.line([(u+1, v+1) for u, v in path], OIL, 2.1)
        self.line(path, COLD, 1.4)
        for i in range(3, 40, 9):
            self.line(path[i:i+5], CUT, 0.65)

    def alloy(self):
        return self.image.resize((self.image.width // S, self.image.height // S), Image.Resampling.LANCZOS)


def bearing():
    p = Plate(120, 120)
    r = p.r
    # The wheel's 60 WU tooth tips run on a 46-pixel radius. The outside
    # flange is broken at the feed end, with no continuous glowing outline.
    p.arc(60, 60, 51, 0, 360, OIL, 15)
    p.arc(60, 60, 49, 0, 360, (39, 36, 33, 210), 5)
    for _ in range(170):
        start = r.randrange(360)
        p.arc(60, 60, r.gauss(46, 1.7), start, start+r.randrange(6, 65),
              r.choice((OIL, OXIDE, COLD, (167, 145, 128, 145))), r.uniform(.3, .8))
    for i in range(12):
        a = i * 30
        p.arc(60, 60, 53, a+3, a+26, (68, 62, 55, 200), 3)
        p.arc(60, 60, 53.25, a+4, a+25, COLD, .6)
        p.arc(60, 60, 52, a+25, a+28, OIL, 4)
        p.arc(60, 60, 52, a+6, a+8, OIL, 2)
    # Swarf gathers at the side the wheel throws it towards.
    for _ in range(130):
        a = r.gauss(2.55, .38)
        d = r.uniform(50, 58)
        x, y = 60 + d*cos(a), 60 + d*sin(a)
        p.line([(x, y), (x+r.uniform(-3, 1), y+r.uniform(-2, 1))], r.choice((OIL, OXIDE, CUT, COLD)), .85)
    p.ribbon(19, 96, .9, .8)
    p.ribbon(27, 104, .75, .45)
    return p.alloy()


def flattened():
    p = Plate(120, 120)
    r = p.r
    # The crushed red shipping pan still has its pressed ribs, a torn edge,
    # the remains of a yellow corner strap and two strips of curled binding.
    for _ in range(350):
        x, y = r.gauss(55, 21), r.gauss(71, 15)
        if not (7 < x < 113 and 9 < y < 110):
            continue
        d = r.uniform(.3, 4.5)
        p.line([(x, y), (x+d, y+r.uniform(-1.5, 1.5))], r.choice((OIL, OIL, OXIDE, COLD)), r.uniform(.4, 2.0))
    outline = [(18, 39), (37, 34), (52, 41), (72, 30), (89, 34), (83, 49),
               (94, 61), (78, 61), (82, 70), (66, 80), (33, 77), (21, 64)]
    p.fill([(x+1, y+4) for x, y in outline], (13, 12, 14, 215))
    p.fill(outline, (102, 48, 35, 246))
    p.line(outline + [outline[0]], COLD, 1.4)
    p.fill([(52, 41), (72, 30), (65, 48), (71, 74), (56, 69)], (44, 29, 25, 225))
    p.fill([(30, 51), (37, 36), (54, 44), (48, 68), (38, 71)], (146, 63, 36, 221))
    for j in range(4):
        y = 43 + j * 7
        run = [(23+j, y), (38+j, y-3), (55, y+3), (65, y-1), (82-j, y-7)]
        p.line(run, OIL, 3)
        p.line([(x, v-.8) for x, v in run], (166, 116, 83, 211), 1.25)
    for a, b, c in [(21, 50, 69), (75, 56, 31)]:
        strap = [(a, 36), (a+7, 52), (c, 76), (b, 84), (b+2, 94), (b+13, 91)]
        p.line(strap, OIL, 6)
        p.line(strap, (160, 107, 39, 254), 3.5)
        p.line([(x-1, y-1) for x, y in strap], CUT, .65)
    for x, y in [(26, 42), (79, 38), (30, 65), (70, 71)]:
        p.arc(x, y, 2.1, 0, 360, OIL, 2)
        p.arc(x, y, 1.7, 130, 270, CUT, .9)
    p.ribbon(80, 76, 2, -.48)
    p.ribbon(42, 85, 1.65, 2.35)
    p.ribbon(29, 36, 1.4, -1.0)
    return p.alloy()


def scored_run():
    p = Plate(248, 48)
    r = p.r
    # Runners cut in parallel. The inner shoe chatters as the load gathers,
    # and the outer edge takes a string of burrs from the last few metres.
    for y in [12, 35]:
        for _ in range(135):
            a = r.uniform(4, 207)
            b = min(245, a + r.uniform(6, 154))
            v = r.gauss(y, 2.5)
            if not (3 < v < 45):
                continue
            p.line([(a, v), (b, v+r.uniform(-.8, .8))], (19, 16, 15, r.randrange(35, 145)), r.uniform(.65, 2.5))
        for _ in range(52):
            a = r.gauss(171, 72)
            if not (4 < a < 239):
                continue
            b = min(242, a+r.uniform(4, 85))
            v = r.gauss(y, 1.8)
            p.line([(a, v), (b, v-.35)], r.choice((COLD, OXIDE, OIL, CUT)), r.uniform(.3, .8))
        for i in range(14):
            a = 165 + 5*i
            p.line([(a, y-2), (a+1.2, y+2)], (27, 21, 20, 143), 1.45)
    for i in range(6):
        p.ribbon(r.randrange(202, 233), r.choice((6, 39)), r.uniform(.36, .66), r.uniform(-.35, .35))
    return p.alloy()


def tally(font):
    p = Plate(248, 32)
    p.fill([(2, 3), (242, 3), (246, 7), (246, 30), (5, 30), (2, 27)], OIL)
    p.fill([(3, 2), (241, 2), (245, 6), (245, 28), (6, 28), (3, 25)], (54, 57, 56, 245))
    p.line([(4, 23), (4, 2), (241, 2)], COLD, 1)
    p.fill([(11, 5), (144, 5), (144, 25), (11, 25)], (185, 134, 60, 240))
    face = ImageFont.truetype(font, 20*S)
    p.d.text((78*S, 14*S), 'FINGERS LOST', font=face, fill=(23, 25, 24, 255), anchor='mm')
    for x in (7, 239):
        p.arc(x, 15, 2.5, 0, 360, OIL, 2.5)
        p.line([(x-1, 14), (x+1, 16)], CUT, .65)
    for i in range(8):
        x = 155 + i * 9 + (9 if i >= 4 else 0)
        p.line([(x+p.r.random()*3, p.r.randint(5, 8)), (x, p.r.randint(21, 25))], CUT, 1.7)
    p.line([(151, 22), (189, 7)], CUT, 1.85)
    for _ in range(90):
        x, y = p.r.randrange(7, 238), p.r.randrange(4, 27)
        p.line([(x, y), (x+p.r.uniform(.3, 3), y+.7)], OIL, .7)
    return p.alloy()


def machine_wear(font):
    sheet = Image.new('RGBA', (256, 224))
    sheet.paste(bearing(), (4, 4))
    sheet.paste(flattened(), (132, 4))
    sheet.paste(scored_run(), (4, 132))
    sheet.paste(tally(font), (4, 188))
    return sheet
