"""Operator conversions of the interceptor. All fixed fittings stay clear
of the articulated tails, stinger bores and front of the canopy."""
import forge as F


def free(s):
    # A port-only replacement hydrofoil with a missing second tip. The two
    # tin splints came from the same municipal green barricade.
    F.plate(s, 'PatchSail', [(-4.7, 4.65), (1.96, 4.65), (-1.8, 6.32), (-4.83, 7.7),
                             (-5.16, 6.88), (-3.9, 6.11)], -.05, .35,
            material='paint.patch', side_material='dark', chamfer=.08, bevel=.015)
    for i,x in enumerate((-3.90, -2.95)):
        F.box(s, f'FieldSplint{i}', (x, 5.3, .47), (.37, 2.07, .18),
              material='stripe', rot=(-.30, 0, .23), bevel=.018)
    F.plate(s, 'DockRash', [(-4.89,6.85),(-3.13,6.24),(-3.84,6.72),(-4.77,7.17)],
            .296,.019,material='hazard',bevel=0)


def meridian(s):
    # A single weighbridge sweeps back from the lamp, then turns down
    # into the two saddles. Keep the beacon ahead of its leading edge.
    F.sweep(s,'WeighBridge',[(-4.58,-4.41,.76),(-4.14,-4.11,1.21),(-2.44,-1.6,1.48),
                              (-2.44,1.6,1.48),(-4.14,4.11,1.21),(-4.58,4.41,.76)],
            .65,.32,material='stripe',bevel=.024)
    F.box(s,'TollShade',(-2.42,0,1.56),(.85,2.7,.29),material='dark',bevel=.032)
    F.box(s,'TollMeter',(-2.12,0,1.71),(.14,2.22,.038),material='glow_cyan',bevel=0)
    F.plate(s,'BondWing',[(-6.33,4.5),(-3.22,4.5),(-2.60,5.19),(-3.13,6.17),
                           (-5.0,6.17)], .15,.50,material='paint2',mirror=True,
            side_material='dark',chamfer=.08,bevel=.018)
    F.box(s,'Saddle',(-4.46,4.44,.84),(1.56,.97,.47),material='paint2',mirror=True,bevel=.04)
    F.box(s,'Lock',(-4.08,5.71,.67),(1.76,.42,.10),material='stripe',mirror=True,bevel=.012)


def concord(s):
    # A pair of ceramic boarding shields. Two rectangular bites make a
    # short, blunt leading edge, with a single stripe across both shields.
    F.plate(s, 'Guard', [(-3.62,4.48),(3.56,4.48),(3.12,5.78),(1.79,5.78),
                         (1.79,6.39),(-1.26,6.39)], .01,.64,material='paint.guard',
            chamfer=.16,mirror=True,side_material='paint2',bevel=.02)
    F.box(s,'Warrant',(1.0,5.72,.656),(.58,1.02,.035),material='paint',mirror=True,bevel=0)
    F.box(s,'WarrantLight',(.99,6.21,.686),(.42,.09,.052),material='glow_cyan',mirror=True,bevel=0)


def quiet(s):
    # A crescent, hollow underneath. The curl deliberately crosses the
    # shoulder joint. Three cut tips never meet at the aft wing.
    F.plate(s, 'NightWing', [(-4.93,4.69),(3.46,4.69),(1.38,5.89),(-1.64,6.96),
                             (-5.31,7.33),(-3.00,6.23),(-2.22,5.52)],
            .12,.33,material='dark',mirror=True,bevel=.015)
    F.plate(s, 'Wave', [(-4.42,7.09),(-1.67,6.22),(-.92,5.69),(-1.37,5.41),
                        (-1.81,5.57),(-1.55,5.27),(-.95,5.23),(-.39,5.64),
                        (-.93,6.13),(-1.81,6.49)],
            .446,.015,material='paint.ink',mirror=True,bevel=0)
    F.plate(s,'Undertow',[(-2.19,6.74),(-.40,6.08),(.62,5.29),(.05,6.02),(-1.17,6.49)],
            .446,.018,material='stripe',mirror=True,bevel=0)


OUTFITS = {'wasp_free_militia': free, 'wasp_mts_escort': meridian,
           'wasp_scn_patrol': concord, 'wasp_quiet_ghost': quiet}
