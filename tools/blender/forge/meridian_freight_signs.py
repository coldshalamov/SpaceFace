"""Offline authoring input. Map the Meridian atlas after the place LOD meshes are joined."""

import math

import bpy
from mathutils import Vector


def load_sign_material(ship, atlas_path):
    material = ship.mat("glow_amber.mts")
    tree = material.node_tree
    shader = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
    emission = shader.inputs["Emission Color"]
    tint = tuple(emission.default_value)

    sample = tree.nodes.new("ShaderNodeTexImage")
    sample.label = "Meridian freight emissive atlas"
    sample.image = bpy.data.images.load(str(atlas_path), check_existing=True)
    sample.image.colorspace_settings.name = "sRGB"
    texcoord = tree.nodes.new("ShaderNodeUVMap")
    texcoord.uv_map = "UVMap"
    tree.links.new(texcoord.outputs["UV"], sample.inputs["Vector"])

    # The established Forge multiply convention keeps the amber color and strength in glTF.
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    mix.inputs["A"].default_value = tint
    tree.links.new(sample.outputs["Color"], mix.inputs["B"])
    tree.links.new(mix.outputs["Result"], emission)


def freight_panels():
    yield (
        "GateBoard", Vector((56.4, 0, 39)), Vector((1, 0, 0)),
        26, 2, .4, (12, 190, 244, 208),
    )
    for index, degrees in enumerate((38, 142, 218, 322)):
        angle = math.radians(degrees)
        outward = Vector((math.cos(angle), math.sin(angle), 0))
        for side in (-1, 1):
            center = Vector((3, 0, 42.4)) + (40 + side * .62) * outward
            yield (f"Ad{index}Face{side:+d}", center, outward * side,
                   11.6, 8, .2, (12, 12, 244, 172))


UP = Vector((0, 0, 1))


def project(point, panel):
    _, center, outward, width, height, _, _ = panel
    offset = point - center
    return (.5 + offset.dot(UP.cross(outward)) / width,
            .5 - offset.z / height, offset.dot(outward))


def atlas_address(address, panel):
    u, v, _ = address
    left, top, right, bottom = panel[-1]
    u = min(1, max(0, u))
    v = min(1, max(0, v))
    return ((left + (right - left) * u) / 256,
            1 - (top + (bottom - top) * v) / 256)


def finish_lod_signs(meshes, level):
    """Dress the existing amber primitive without changing its material slot or topology."""
    bpy.context.view_layer.update()
    mesh_name = f"LOD{level}_Beacon_Amber_mts"
    obj, = (mesh for mesh in meshes if mesh.name == mesh_name)
    mesh = obj.data
    assert len(mesh.materials) == 1 and mesh.materials[0].get("forgeKey") == "glow_amber.mts", mesh_name
    layer = mesh.uv_layers.get("UVMap")
    assert layer is not None, mesh_name
    uv = layer.data
    position = [obj.matrix_world @ vert.co for vert in mesh.vertices]
    normal_transform = obj.matrix_world.to_3x3().inverted().transposed()
    panels = tuple(freight_panels())
    marks = {}
    panel_counts = {panel[0]: 0 for panel in panels}
    for polygon in mesh.polygons:
        normal = (normal_transform @ polygon.normal).normalized()
        for panel in panels:
            name, _, outward, _, _, depth, _ = panel
            if normal.dot(outward) < .98:
                continue
            # LOD2 collapses the old pylon's thin side walls toward its median plane.
            tolerance = .34 if level == 2 and name != "GateBoard" else .07
            addresses = [project(position[index], panel) for index in polygon.vertices]
            if all(-.015 <= u <= 1.015 and -.015 <= v <= 1.015
                   and abs(plane - depth) < tolerance for u, v, plane in addresses):
                panel_counts[name] += len(polygon.vertices) - 2
                for loop, address in zip(polygon.loop_indices, addresses):
                    marks[loop] = atlas_address(address, panel)
                break
    assert all(count == 2 for count in panel_counts.values()), (mesh_name, panel_counts)
    # The ordinary amber fixtures sample the mip-zero white patch.
    constant = (240.5 / 256, 1 - 240.5 / 256)
    for index in range(len(uv)):
        uv[index].uv = marks.get(index, constant)
    return panel_counts
