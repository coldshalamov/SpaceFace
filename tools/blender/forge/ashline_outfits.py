"""Hardware welded to the working chassis before its motion bank is bound."""
import forge as F


def false_gunwale(s):
    # On the public side of the truss the Quiet have hung a false wall.
    # Only the mouth beside the cab gives away the depth of the compartment.
    F.plate(s, 'DeadSpace', [(-4.04, 1.12), (1.72, 1.12), (1.72, 2.64),
                             (-1.86, 2.52), (-3.88, 1.91)], -.24, .84,
            material='dark', chamfer=.08, bevel=.02)
    F.plate(s, 'FoldedScabbard', [(-4.27, 1.02), (1.39, 1.02), (1.64, 2.84),
                                  (.24, 2.94), (-2.45, 2.58), (-4.23, 1.87)],
            .51, .46, material='paint', side_material='paint2', chamfer=.1, bevel=.02)
    # A curled tentacle painted along the crease. Its inner line narrows
    # into the lock escutcheon, with a separate eye of exposed metal.
    F.plate(s, 'Undertow', [(-4, 1.43), (-2.48, 1.89), (-.47, 2.17), (.27, 2.12),
                            (.58, 1.87), (.33, 1.58), (-.22, 1.72), (.08, 1.41),
                            (.62, 1.34), (.99, 1.73), (.86, 2.24), (.4, 2.51),
                            (-.97, 2.45), (-2.54, 2.1)], .969, .012, material='bare', bevel=0)
    F.cylinder(s, 'LockEye', (.07, 1.89, .96), (.07, 1.89, 1.01), .12,
               material='stripe', segments=12, bevel=0)
    F.box(s, 'InnerSeal', (1.49, 1.85, .607), (.09, .89, .025),
          material='stripe', bevel=0)


def broken_choir(s):
    # Two halves of a ceramic bell suspended from the guard. A broken
    # edge on one side exposes the hot backing. Keep both gun bores clear.
    for side, end in ((1, -5.44), (-1, -4.16)):
        def arc(name, points, z, height, material):
            F.plate(s, name + str(side), [(x, side*y) for x, y in points[::side]],
                    z, height, material=material, side_material='paint2', bevel=.012)
        arc('BellShoe', [(.93, 2.75), (1.48, 3.18), (.61, 3.75), (-1.73, 3.76),
                         (-3.73, 3.07), (end, 2.01), (-3.6, 2.55), (-1.49, 3),
                         (.14, 2.94)], -.16, .41, 'paint2')
        arc('BoneLip', [(1.31, 3.24), (.59, 3.74), (-1.73, 3.75), (-3.73, 3.06),
                        (end, 2.01), (-3.56, 2.76), (-1.6, 3.32), (.42, 3.37)],
            .23, .19, 'bare')
        if side < 0:
            arc('Hairline', [(-3.82, 2.82), (-4.16, 2.01), (-3.6, 2.57)],
                .245, .034, 'glow_cyan.sodium')


def warden(s):
    # The jade locking shoes hold a split keel of exposed stock. A deep
    # centre groove runs out into a V above the twin drives.
    F.plate(s, 'KeelHalf', [(-8.51, 1.46), (-7.54, .12), (-1.81, .12),
                            (-.69, .71), (-1.41, 1.19), (-6.73, 1.22)],
            1.42, 1.04, material='bare', side_material='paint2', mirror=True,
            chamfer=.13, bevel=.025)
    for i, x in enumerate((-6.24, -2.66)):
        F.plate(s, f'Keyway{i}', [(x-.65, 2.85), (x-.63, .84), (x-.26, .41),
                                  (x+.44, .41), (x+.44, 1.18), (x+.76, 1.47),
                                  (x+.76, 2.85)], 1.62, 1.14, material='stripe',
                mirror=True, side_material='dark', chamfer=.11, bevel=.025)
        F.box(s, f'JawSlot{i}', (x, 1.85, 2.76), (.29, 1.24, .035),
              material='paint2', mirror=True, bevel=0)
