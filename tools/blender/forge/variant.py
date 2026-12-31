"""Faction variants share a chassis. Operator fittings can change its silhouette.

A variant file sets SHIP_ID and a colour override and calls build_variant(base_module, ...). The base
ship's own build() runs with the overridden palette, so the variant can never drift from its hull.
"""
import importlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, 'ships'))
sys.path.insert(0, os.path.join(HERE, 'animations'))


def pin_collision(ship, chassis):
    """Use the existing flight envelope even when the visible outfit changes."""
    import json
    import bpy
    path = os.path.join(HERE, 'source_assets', chassis, 'npc_collision.json')
    with open(path, encoding='utf8') as source:
        hull = json.load(source)
    mesh = bpy.data.meshes.new('Chassis')
    ids = hull['indices']
    mesh.from_pydata(hull['vertices'], [], list(zip(*[iter(ids)] * 3)))
    mesh.update()
    ship.set_collision_mesh(bpy.data.objects.new('Chassis', mesh))


def build_variant(base_name, ship_id, colors, extra=None):
    base = importlib.import_module(base_name)
    base.SHIP_ID = ship_id
    base.COLORS = {**base.COLORS, **colors}
    ship = base.build()
    if extra:
        chassis = tuple(ship.objects)
        extra(ship)
        # A retrofit belongs to its carrier. Without this the welds sit
        # still in world space relative to a pitching or rolling chassis.
        for group in ship.motion_groups:
            if group['id'] == 'hull_core':
                for obj in ship.objects[len(chassis):]:
                    if 'forge_motion' not in obj:
                        obj['forge_motion'] = group['id']
                        group['objects'].append(obj)
    return ship


def main(base_name, ship_id, colors, extra=None, *, lod_ratios=None):
    import forge_export as E
    ship = build_variant(base_name, ship_id, colors, extra).finish()
    # Outfit mass and small parts omitted at distance differ between
    # operators. Keep the chassis defaults unless a variant needs its own cut.
    if lod_ratios is not None:
        ship.lod_ratios = lod_ratios
    live = '--live' in sys.argv
    written = E.export_ship(ship, E.fleet_spec(ship_id), preview=not live)
    if live:
        # Variants rebuild the banked hull under their own fleet spec, so the bank's
        # bindings/rest poses are already theirs — bake it under the variant's key. Any
        # bank attribute counts (ships name them ani01_bank, ani38_bank, …); a hull that
        # authors no bank is a no-op inside bake_ship_banks.
        import ANI_38
        ANI_38.bake_ship_banks(ship, written,
                               bank_key=E.fleet_spec(ship_id)['file'].replace('_', '-'))
