extends Node3D

# Bounded SpaceFace engine-comparison presenter. It consumes complete authoritative
# draw frames; it does not integrate combat, infer hits, or fabricate missing lives.

const SCHEMA := "spaceface.engineComparison.v1"
const DEFAULT_TAPE := "res://tape/foundry-round6-seed73311.tape.json"
const DEFAULT_REPORT := "user://spaceface-comparison-report.json"
const FRAME_DT := 1.0 / 60.0

var tape: Dictionary = {}
var assets: Dictionary = {}
var frames: Array = []
var mode := "replay"
var tape_path := DEFAULT_TAPE
var report_path := DEFAULT_REPORT
var live_url := "ws://127.0.0.1:8791/ws"
var quit_at_end := false
var playback_time := 0.0
var frame_index := 0
var accumulator := 0.0
var started_msec := 0
var end_written := false

var camera: Camera3D
var world_root: Node3D
var scenery_root: Node3D
var entity_root: Node3D
var line_root: Node3D
var cue_root: Node3D
var key_light: DirectionalLight3D
var rim_light: DirectionalLight3D
var fill_light: DirectionalLight3D

var glb_cache: Dictionary = {}
var lives: Dictionary = {}
var line_nodes: Dictionary = {}
var active_cues: Array = []
var asset_errors: Array = []
var unsupported_passes: Array = []
var frame_samples: Array = []
var input_events: Array = []
var presented_frame_rows: Array = []
var websocket: WebSocketPeer
var live_connected := false
var live_frame_queue: Array = []
var last_frame_msec := 0

func _ready() -> void:
	started_msec = Time.get_ticks_msec()
	last_frame_msec = started_msec
	_parse_args()
	_make_scene()
	_load_tape()
	_build_scene_from_tape()
	if mode == "live":
		_connect_live()
	else:
		_apply_frame(0)
	set_process(true)

func _parse_args() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--tape="):
			tape_path = arg.trim_prefix("--tape=")
		elif arg.begins_with("--mode="):
			mode = arg.trim_prefix("--mode=")
		elif arg.begins_with("--report="):
			report_path = arg.trim_prefix("--report=")
		elif arg.begins_with("--live-url="):
			live_url = arg.trim_prefix("--live-url=")
		elif arg == "--quit-at-end":
			quit_at_end = true

func _make_scene() -> void:
	world_root = Node3D.new()
	world_root.name = "CapturedWorld"
	add_child(world_root)
	scenery_root = Node3D.new()
	scenery_root.name = "FoundryScenery"
	world_root.add_child(scenery_root)
	entity_root = Node3D.new()
	entity_root.name = "RetainedLifeInstances"
	world_root.add_child(entity_root)
	line_root = Node3D.new()
	line_root.name = "AttachmentLines"
	world_root.add_child(line_root)
	cue_root = Node3D.new()
	cue_root.name = "OrderedCues"
	world_root.add_child(cue_root)

	camera = Camera3D.new()
	camera.name = "TapeCamera"
	camera.current = true
	camera.fov = 50.0
	camera.near = 1.0
	camera.far = 14000.0
	add_child(camera)

	key_light = DirectionalLight3D.new()
	key_light.name = "FoundryKey"
	key_light.light_energy = 1.55
	key_light.rotation_degrees = Vector3(-52, -28, 0)
	add_child(key_light)
	rim_light = DirectionalLight3D.new()
	rim_light.name = "FoundryRim"
	rim_light.light_energy = 0.66
	rim_light.light_color = Color(1.0, 0.70, 0.35)
	rim_light.rotation_degrees = Vector3(-25, 145, 0)
	add_child(rim_light)
	fill_light = DirectionalLight3D.new()
	fill_light.name = "FoundryFill"
	fill_light.light_energy = 0.52
	fill_light.light_color = Color(0.42, 0.52, 1.0)
	fill_light.rotation_degrees = Vector3(-12, 35, 0)
	add_child(fill_light)

func _load_tape() -> void:
	var text := FileAccess.get_file_as_string(tape_path)
	if text.is_empty():
		_fail("tape missing or unreadable: " + tape_path)
		return
	var parsed = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		_fail("tape is not a JSON object: " + tape_path)
		return
	tape = parsed
	if String(tape.get("schema", "")) != SCHEMA:
		_fail("unsupported tape schema: " + String(tape.get("schema", "")))
		return
	assets = tape.get("assets", {})
	frames = tape.get("frames", [])
	unsupported_passes = tape.get("capture", {}).get("parityMismatches", [])
	if frames.is_empty():
		_fail("tape has no frames")

func _fail(message: String) -> void:
	asset_errors.append(message)
	push_error("spaceface comparison: " + message)

func _build_scene_from_tape() -> void:
	var scene: Dictionary = tape.get("scene", {})
	_build_blocks(scene.get("blocks", []))
	_build_scenery(scene.get("scenery", []))
	_build_practical_lights(scene.get("lights", []))

func _build_blocks(blocks: Array) -> void:
	for block in blocks:
		var rows: Array = block.get("rows", [])
		if rows.is_empty():
			continue
		var kind := String(block.get("kind", "blocks"))
		var box := BoxMesh.new()
		box.size = Vector3.ONE
		var material := StandardMaterial3D.new()
		material.roughness = 0.76
		material.metalness = 0.22 if kind in ["steel-plates", "machinery", "trim"] else 0.0
		if kind in ["furnace-hot", "lamp-lenses"]:
			material.emission_enabled = true
			material.emission_energy_multiplier = 3.4 if kind == "furnace-hot" else 1.4
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		mm.mesh = box
		mm.instance_count = rows.size()
		var inst := MultiMeshInstance3D.new()
		inst.name = "Foundry_" + kind
		inst.multimesh = mm
		inst.material_override = material
		for i in range(rows.size()):
			var row: Array = rows[i]
			var yaw := float(row[7]) if row.size() > 7 else 0.0
			var basis := Basis(Vector3.UP, yaw).scaled(Vector3(float(row[3]), float(row[4]), float(row[5])))
			mm.set_instance_transform(i, Transform3D(basis, Vector3(float(row[0]), float(row[1]), float(row[2]))))
			var color_value := int(row[6]) if row.size() > 6 else 0xffffff
			mm.set_instance_color(i, Color.hex(color_value))
		scenery_root.add_child(inst)

func _build_scenery(rows: Array) -> void:
	for row in rows:
		var visual_key := String(row.get("visualKey", ""))
		var node := _instantiate_visual(visual_key, {})
		if node == null:
			continue
		node.name = "Scenery_" + visual_key.replace(":", "_").replace("/", "_")
		var entry: Dictionary = assets.get(visual_key, {})
		var dims := _entry_dims(entry)
		var longest := maxf(0.001, maxf(dims.x, maxf(dims.y, dims.z)))
		var fit := float(row.get("fit", longest))
		var scale_uniform := fit / longest
		var scale_y := scale_uniform
		if row.has("height") and dims.y > 0.001:
			scale_y = float(row["height"]) / dims.y
		node.scale = Vector3(scale_uniform, scale_y, scale_uniform)
		var yaw := float(row.get("rot", 0.0))
		node.rotation.y = yaw
		var center := _entry_center_bottom(entry)
		var offset := Basis(Vector3.UP, yaw) * Vector3(center.x * scale_uniform, center.y * scale_y, center.z * scale_uniform)
		node.position = Vector3(float(row.get("x", 0.0)), float(row.get("y", 0.0)), float(row.get("z", 0.0))) - offset
		if row.has("motion"):
			node.set_meta("motion", row["motion"])
			node.set_meta("base_position", node.position)
			node.set_meta("slot", int(row.get("slot", 0)))
		scenery_root.add_child(node)

func _build_practical_lights(rows: Array) -> void:
	for row in rows:
		var light := OmniLight3D.new()
		light.name = "FoundryPractical"
		light.position = Vector3(float(row.get("x", 0.0)), float(row.get("y", 0.0)), float(row.get("z", 0.0)))
		light.light_color = Color.html(String(row.get("color", "#ffbc87")))
		light.light_energy = float(row.get("intensity", 1000.0)) / 1200.0
		light.omni_range = float(row.get("range", 100.0))
		scenery_root.add_child(light)

func _entry_dims(entry: Dictionary) -> Vector3:
	var bounds: Dictionary = entry.get("bounds", {})
	var dims: Array = bounds.get("dimensionsM", [1, 1, 1])
	return Vector3(float(dims[0]), float(dims[1]), float(dims[2]))

func _entry_center_bottom(entry: Dictionary) -> Vector3:
	var bounds: Dictionary = entry.get("bounds", {})
	var mn: Array = bounds.get("min", [0, 0, 0])
	var mx: Array = bounds.get("max", [0, 0, 0])
	return Vector3((float(mn[0]) + float(mx[0])) * 0.5, float(mn[1]), (float(mn[2]) + float(mx[2])) * 0.5)

func _load_glb(visual_key: String) -> PackedScene:
	if glb_cache.has(visual_key):
		return glb_cache[visual_key]
	var entry: Dictionary = assets.get(visual_key, {})
	var path := String(entry.get("stagedPath", ""))
	if path.is_empty() or not ResourceLoader.exists(path):
		_fail("missing staged GLB for " + visual_key + " at " + path)
		glb_cache[visual_key] = null
		return null
	var packed := load(path) as PackedScene
	if packed == null:
		_fail("GLB did not import as a scene for " + visual_key + ": " + path)
	glb_cache[visual_key] = packed
	return packed

func _instantiate_visual(visual_key: String, row: Dictionary) -> Node3D:
	var entry: Dictionary = assets.get(visual_key, {})
	var kind := String(entry.get("kind", ""))
	if kind == "glb":
		var packed := _load_glb(visual_key)
		if packed == null:
			return null
		var node := packed.instantiate() as Node3D
		if node == null:
			_fail("staged GLB root is not Node3D for " + visual_key)
			return null
		_apply_palette(node, entry.get("palette", {}))
		var holder := Node3D.new()
		holder.name = "Visual_" + visual_key
		holder.add_child(node)
		holder.set_meta("recipe", entry)
		return holder
	if kind == "procedural-bolt":
		return _make_bolt(entry)
	if kind == "procedural-mesh":
		return _make_captured_mesh(entry)
	if kind == "procedural-foundry-plate":
		return _make_foundry_plate(entry)
	if kind == "procedural-foundry-furniture":
		return _make_foundry_furniture(entry)
	if kind == "procedural-pickup":
		return _make_pickup(entry)
	if kind == "procedural-beacon":
		return _make_beacon(entry)
	_fail("unsupported visual recipe kind for " + visual_key + ": " + kind)
	return null

func _apply_palette(node: Node, palette: Dictionary) -> void:
	if palette.is_empty():
		return
	var map := {
		"Material_Hull": String(palette.get("hull", "")),
		"Material_Armor": String(palette.get("dark", "")),
		"Material_Mechanical": String(palette.get("mechanical", palette.get("dark", ""))),
		"Material_Accent": String(palette.get("accent", "")),
		"Material_Canopy": String(palette.get("canopy", palette.get("dark", ""))),
		"Material_Thruster": String(palette.get("thruster", palette.get("accent", ""))),
	}
	if node is MeshInstance3D and node.mesh != null:
		for surface in range(node.mesh.get_surface_count()):
			var source: Material = node.mesh.surface_get_material(surface)
			if source == null:
				continue
			var replacement: Material = null
			for material_name in map.keys():
				if source.resource_name == material_name or source.resource_name.begins_with(material_name):
					var hex := String(map[material_name])
					if not hex.is_empty():
						var copy := source.duplicate() as StandardMaterial3D
						if copy != null:
							copy.resource_name = source.resource_name + "_palette"
							copy.albedo_color = Color.html(hex)
							if material_name in ["Material_Accent", "Material_Thruster"]:
								copy.emission_enabled = true
								copy.emission = Color.html(hex)
								copy.emission_energy_multiplier = 1.2
							replacement = copy
					break
			if replacement != null:
				node.set_surface_override_material(surface, replacement)
	for child in node.get_children():
		_apply_palette(child, palette)

func _decode_f32(encoded: String) -> PackedFloat32Array:
	var bytes := Marshalls.base64_to_raw(encoded)
	var out := PackedFloat32Array()
	if bytes.size() % 4 != 0:
		return out
	out.resize(bytes.size() / 4)
	for i in range(out.size()):
		out[i] = bytes.decode_float(i * 4)
	return out

func _decode_u32(encoded: String) -> PackedInt32Array:
	var bytes := Marshalls.base64_to_raw(encoded)
	var out := PackedInt32Array()
	if bytes.size() % 4 != 0:
		return out
	out.resize(bytes.size() / 4)
	for i in range(out.size()):
		out[i] = bytes.decode_u32(i * 4)
	return out

func _vector3_array(values: PackedFloat32Array) -> PackedVector3Array:
	var out := PackedVector3Array()
	out.resize(values.size() / 3)
	for i in range(out.size()):
		out[i] = Vector3(values[i * 3], values[i * 3 + 1], values[i * 3 + 2])
	return out

func _color_array(values: PackedFloat32Array) -> PackedColorArray:
	var out := PackedColorArray()
	out.resize(values.size() / 3)
	for i in range(out.size()):
		out[i] = Color(values[i * 3], values[i * 3 + 1], values[i * 3 + 2], 1.0)
	return out

func _capture_text(value: Variant) -> String:
	return str(value) if value != null else ""

func _make_captured_mesh(entry: Dictionary) -> Node3D:
	var holder := Node3D.new()
	holder.name = "CapturedProceduralMesh"
	var source: Dictionary = entry.get("mesh", {})
	var positions := _vector3_array(_decode_f32(_capture_text(source.get("positions"))))
	if positions.is_empty():
		_fail("captured procedural mesh has no positions")
		return null
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = positions
	var normal_text := _capture_text(source.get("normals"))
	if not normal_text.is_empty():
		arrays[Mesh.ARRAY_NORMAL] = _vector3_array(_decode_f32(normal_text))
	var color_text := _capture_text(source.get("colors"))
	if not color_text.is_empty():
		arrays[Mesh.ARRAY_COLOR] = _color_array(_decode_f32(color_text))
	var index_text := _capture_text(source.get("indices"))
	if not index_text.is_empty():
		arrays[Mesh.ARRAY_INDEX] = _decode_u32(index_text)
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	var material := StandardMaterial3D.new()
	var spec: Dictionary = entry.get("material", {})
	material.albedo_color = Color.html(String(spec.get("color", "#a7a094")))
	material.roughness = float(spec.get("roughness", 0.88))
	material.metalness = float(spec.get("metalness", 0.02))
	if bool(spec.get("vertexColors", false)):
		material.vertex_color_use_as_albedo = true
	if bool(spec.get("transparent", false)):
		material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		material.albedo_color.a = float(spec.get("opacity", 0.75))
		material.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	if spec.has("emissive"):
		material.emission_enabled = true
		material.emission = Color.html(String(spec.get("emissive")))
		material.emission_energy_multiplier = float(spec.get("emissiveIntensity", 0.2)) + 0.2
	var inst := MeshInstance3D.new()
	inst.mesh = mesh
	inst.material_override = material
	holder.add_child(inst)
	var detail: Variant = entry.get("detail")
	if detail is Dictionary and String(detail.get("kind", "")) == "optic-inclusions":
		var inclusion_mat := StandardMaterial3D.new()
		inclusion_mat.albedo_color = Color(0.85, 0.95, 1.0) if bool(detail.get("live", true)) else Color(0.11, 0.14, 0.17)
		inclusion_mat.emission_enabled = bool(detail.get("live", true))
		inclusion_mat.emission = Color(0.62, 0.88, 1.0)
		inclusion_mat.emission_energy_multiplier = 0.85
		for row in detail.get("rows", []):
			var shard_mesh := SphereMesh.new()
			shard_mesh.radius = 0.16
			shard_mesh.height = 0.32
			shard_mesh.radial_segments = 4
			shard_mesh.rings = 2
			var shard := MeshInstance3D.new()
			shard.mesh = shard_mesh
			shard.material_override = inclusion_mat
			shard.position = Vector3(float(row.get("x", 0.0)), float(row.get("y", 0.0)), float(row.get("z", 0.0)))
			shard.scale = Vector3.ONE * float(row.get("scale", 1.0))
			shard.rotation = Vector3(float(row.get("rx", 0.0)), float(row.get("ry", 0.0)), float(row.get("rz", 0.0)))
			inst.add_child(shard)
	holder.set_meta("recipe", entry)
	return holder

func _make_foundry_furniture(entry: Dictionary) -> Node3D:
	var holder := Node3D.new()
	holder.name = "FoundryFurniture"
	var shape: Dictionary = entry.get("shape", {})
	var kind := String(shape.get("kind", "gate"))
	var scale := float(shape.get("scale", 16.0))
	var body: Dictionary = shape.get("body", {})
	var material := StandardMaterial3D.new()
	material.albedo_color = Color(0.20, 0.18, 0.16)
	material.roughness = 0.94
	material.metalness = 0.06
	if kind == "gate":
		var cyl := CylinderMesh.new()
		cyl.top_radius = float(body.get("radiusTop", 0.16)) * scale
		cyl.bottom_radius = float(body.get("radiusBottom", 0.2)) * scale
		cyl.height = float(body.get("height", 1.5)) * scale
		cyl.radial_segments = int(body.get("radialSegments", 6))
		var inst := MeshInstance3D.new()
		inst.mesh = cyl
		inst.material_override = material
		holder.add_child(inst)
		var lamp_mesh := BoxMesh.new()
		lamp_mesh.size = Vector3(1.6, 0.4, 0.9)
		var lamp := MeshInstance3D.new()
		lamp.mesh = lamp_mesh
		var lamp_mat := StandardMaterial3D.new()
		lamp_mat.albedo_color = Color(1.0, 0.84, 0.63)
		lamp_mat.emission_enabled = true
		lamp_mat.emission = Color(1.0, 0.74, 0.42)
		lamp_mat.emission_energy_multiplier = 1.3
		lamp.material_override = lamp_mat
		lamp.position.y = float(body.get("height", 1.5)) * 0.5 * scale + 0.1
		holder.add_child(lamp)
	else:
		var box := BoxMesh.new()
		box.size = Vector3(float(body.get("width", 1.5)) * scale, float(body.get("height", 0.32)) * scale, float(body.get("depth", 0.42)) * scale)
		var inst2 := MeshInstance3D.new()
		inst2.mesh = box
		inst2.material_override = material
		holder.add_child(inst2)
		if shape.get("mouth", null) != null:
			var mouth: Dictionary = shape["mouth"]
			var mouth_mesh := BoxMesh.new()
			mouth_mesh.size = Vector3(float(mouth.get("width", 0.2)) * scale, float(mouth.get("height", 0.1)) * scale, float(mouth.get("depth", 0.05)) * scale)
			var mouth_inst := MeshInstance3D.new()
			mouth_inst.mesh = mouth_mesh
			var hot := StandardMaterial3D.new()
			hot.albedo_color = Color(1.0, 0.35, 0.08)
			hot.emission_enabled = true
			hot.emission = Color(1.0, 0.28, 0.04)
			hot.emission_energy_multiplier = 1.6
			mouth_inst.material_override = hot
			mouth_inst.position = Vector3(0, float(mouth.get("offsetY", 0.04)) * scale, float(mouth.get("offsetZ", 0.5)) * scale)
			holder.add_child(mouth_inst)
	holder.set_meta("recipe", entry)
	return holder

func _standard_material(color: Color, metallic: float, roughness: float, emissive := Color.BLACK, emission_energy := 0.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.metalness = metallic
	mat.roughness = roughness
	if emission_energy > 0.0:
		mat.emission_enabled = true
		mat.emission = emissive
		mat.emission_energy_multiplier = emission_energy
	return mat

func _add_primitive(holder: Node3D, mesh: Mesh, material: Material, position := Vector3.ZERO, rotation := Vector3.ZERO, scale := Vector3.ONE) -> MeshInstance3D:
	var inst := MeshInstance3D.new()
	inst.mesh = mesh
	inst.material_override = material
	inst.position = position
	inst.rotation = rotation
	inst.scale = scale
	holder.add_child(inst)
	return inst

func _make_pickup(entry: Dictionary) -> Node3D:
	var holder := Node3D.new()
	var kind := String(entry.get("pickupKind", "credit_chip"))
	holder.name = "Pickup_" + kind
	if kind == "credit_chip":
		var body_mat := _standard_material(Color(0.79, 0.64, 0.29), 0.86, 0.28, Color(0.23, 0.15, 0.03), 0.28)
		var rim_mat := _standard_material(Color(0.35, 0.26, 0.13), 0.78, 0.42, Color(0.1, 0.06, 0.02), 0.12)
		var stamp_mat := _standard_material(Color(0.95, 0.82, 0.48), 0.7, 0.22, Color(0.54, 0.35, 0.08), 0.55)
		var inset_mat := _standard_material(Color(0.16, 0.13, 0.07), 0.55, 0.38, Color(0.42, 0.28, 0.06), 0.35)
		var offsets := [[-0.14, 0.08, 1.0], [0.02, -0.18, 0.94], [0.16, 0.12, 0.86]]
		for row in offsets:
			var cyl := CylinderMesh.new()
			cyl.top_radius = 0.78
			cyl.bottom_radius = 0.78
			cyl.height = 0.16
			cyl.radial_segments = 6
			_add_primitive(holder, cyl, body_mat, Vector3(0, row[0], 0), Vector3(0, row[1], 0), Vector3.ONE * row[2])
		var rim := TorusMesh.new()
		rim.inner_radius = 0.735
		rim.outer_radius = 0.825
		rim.ring_segments = 6
		rim.rings = 6
		_add_primitive(holder, rim, rim_mat, Vector3(0, 0.16, 0), Vector3(PI / 2, 0, 0))
		var stamp := CylinderMesh.new()
		stamp.top_radius = 0.28
		stamp.bottom_radius = 0.28
		stamp.height = 0.06
		stamp.radial_segments = 6
		_add_primitive(holder, stamp, stamp_mat, Vector3(0, 0.26, 0))
		var bar := BoxMesh.new()
		bar.size = Vector3(0.34, 0.05, 0.08)
		_add_primitive(holder, bar, inset_mat, Vector3(0, 0.30, 0))
	elif kind == "swarm_drop":
		var hues := {
			"full_rack": "#ffd24a", "heavy_hands": "#ff5a3d", "dead_weight": "#a98bff", "magnet": "#4fc3ff",
			"big_bang": "#ff4fa0", "double_scrap": "#e8ff5a", "loose_cannon": "#ff9a2a", "free_forge": "#ffffff",
		}
		var hue := String(hues.get(String(entry.get("dropId", "")), "#ffffff"))
		var color := Color.html(hue)
		var crystal_mat := _standard_material(color * 0.35, 0.2, 0.25, color, 2.6)
		var crystal := SphereMesh.new()
		crystal.radius = 0.85
		crystal.height = 1.7
		crystal.radial_segments = 4
		crystal.rings = 2
		_add_primitive(holder, crystal, crystal_mat, Vector3.ZERO, Vector3.ZERO, Vector3(0.8, 1.35, 0.8))
	holder.set_meta("recipe", entry)
	return holder

func _make_beacon(entry: Dictionary) -> Node3D:
	var holder := Node3D.new()
	holder.name = "RouteBeacon"
	var hull := _standard_material(Color(0.17, 0.20, 0.24), 0.7, 0.55)
	var fin_mat := _standard_material(Color(0.11, 0.15, 0.20), 0.85, 0.4, Color(0.08, 0.2, 0.29), 0.2)
	var mast := CylinderMesh.new()
	mast.top_radius = 0.07
	mast.bottom_radius = 0.11
	mast.height = 1.5
	mast.radial_segments = 8
	_add_primitive(holder, mast, hull)
	var base := CylinderMesh.new()
	base.top_radius = 0.3
	base.bottom_radius = 0.42
	base.height = 0.2
	base.radial_segments = 8
	_add_primitive(holder, base, hull, Vector3(0, -0.72, 0))
	for side in [-1, 1]:
		var fin := BoxMesh.new()
		fin.size = Vector3(0.04, 0.3, 0.5)
		_add_primitive(holder, fin, fin_mat, Vector3(side * 0.26, 0.05, 0))
	var lens := SphereMesh.new()
	lens.radius = 0.24
	lens.height = 0.48
	var dead := bool(entry.get("dead", false))
	var lens_mat := _standard_material(Color(0.14, 0.15, 0.17), 0.3, 0.6, Color(0.07, 0.08, 0.1), 0.2) if dead else _standard_material(Color(1.0, 0.69, 0.23), 0.1, 0.25, Color(1.0, 0.45, 0.08), 3.2)
	_add_primitive(holder, lens, lens_mat, Vector3(0, 0.86, 0))
	holder.set_meta("recipe", entry)
	return holder

func _make_bolt(entry: Dictionary) -> Node3D:
	var holder := Node3D.new()
	holder.name = "EnergyBolt_" + String(entry.get("variant", "bolt"))
	var mesh := BoxMesh.new()
	mesh.size = Vector3(max(0.2, float(entry.get("dashLength", 4.0))), max(0.08, float(entry.get("width", 1.0)) * 0.35), max(0.08, float(entry.get("width", 1.0)) * 0.35))
	var mat := StandardMaterial3D.new()
	var colors: Dictionary = entry.get("colors", {})
	var core := Color.html(String(colors.get("core", "#34cfff")))
	var sheath := Color.html(String(colors.get("sheath", "#5f80ff")))
	mat.albedo_color = core
	mat.emission_enabled = true
	mat.emission = core.lerp(sheath, 0.25)
	mat.emission_energy_multiplier = max(1.0, float(entry.get("intensity", 1.5)))
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var inst := MeshInstance3D.new()
	inst.mesh = mesh
	inst.material_override = mat
	holder.add_child(inst)
	holder.set_meta("recipe", entry)
	return holder

func _make_foundry_plate(entry: Dictionary) -> Node3D:
	var holder := Node3D.new()
	holder.name = "FoundryRoomPlate"
	var shape: Dictionary = entry.get("shape", {})
	var w := float(shape.get("halfWidth", 48.0))
	var d := float(shape.get("halfDepth", 16.9))
	var h := float(shape.get("halfHeight", 2.08))
	var rows := []
	rows.append([0, -62.0 + (62.0 - h) * 0.5, 0, w * 2.0, 62.0 - h, d * 2.0, 0x35393c])
	rows.append([0, -h - 2.0, 0, w * 2.0, 4.0, d * 2.0, 0x70573c])
	for panel in range(-2, 3):
		rows.append([panel * w * 0.36, -27.0, d - 1.0, w * 0.29, 36.0, 2.0, 0x504e49])
	for edge in [-1, 1]:
		rows.append([edge * w * 0.88, -12.0, d - 1.0, w * 0.13, 9.0, 2.0, 0xb18a41])
		rows.append([edge * w * 0.73, -h - 3.0, d, 4.0, 1.6, 1.2, 0xffd5a0])
	for row in rows:
		var box := BoxMesh.new()
		box.size = Vector3(row[3], row[4], row[5])
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color.hex(int(row[6]))
		if int(row[6]) == 0xffd5a0:
			mat.emission_enabled = true
			mat.emission = Color.hex(int(row[6]))
			mat.emission_energy_multiplier = 1.4
		var inst := MeshInstance3D.new()
		inst.mesh = box
		inst.material_override = mat
		inst.position = Vector3(row[0], row[1] + 62.0, row[2])
		holder.add_child(inst)
	holder.set_meta("recipe", entry)
	return holder

func _process(_delta: float) -> void:
	var now := Time.get_ticks_msec()
	var frame_ms := float(now - last_frame_msec)
	last_frame_msec = now
	if frame_samples.size() < 20000:
		frame_samples.append({"t": float(now - started_msec) / 1000.0, "frameMs": frame_ms, "tapeFrame": frame_index})
	_poll_live()
	if mode == "live":
		_drain_live_frames()
	else:
		accumulator += _delta
		while accumulator >= FRAME_DT and frame_index < frames.size() - 1:
			accumulator -= FRAME_DT
			frame_index += 1
			_apply_frame(frame_index)
		if frame_index >= frames.size() - 1 and not end_written:
			_write_report(false)
			if quit_at_end:
				get_tree().quit()
	_animate_scenery()
	_update_cues(_delta)

func _apply_frame(index: int) -> void:
	if index < 0 or index >= frames.size():
		return
	var frame: Dictionary = frames[index]
	playback_time = float(frame.get("simTime", playback_time))
	_apply_camera(frame.get("camera", {}))
	_apply_draw_rows(frame.get("draw", []))
	_apply_attachments(frame.get("attachments", []))
	_spawn_cues(frame.get("cues", []))

func _apply_camera(cam: Dictionary) -> void:
	camera.position = Vector3(float(cam.get("x", 0.0)), float(cam.get("y", 120.0)), float(cam.get("z", -70.0)))
	if cam.has("qx"):
		camera.quaternion = Quaternion(float(cam.get("qx", 0.0)), float(cam.get("qy", 0.0)), float(cam.get("qz", 0.0)), float(cam.get("qw", 1.0)))
	else:
		camera.look_at(Vector3(float(cam.get("targetX", 0.0)), float(cam.get("targetY", 0.0)), float(cam.get("targetZ", 0.0))), Vector3.UP)
	if cam.has("fov"):
		camera.fov = float(cam["fov"])

func _life_key(row: Dictionary) -> String:
	return str(int(row.get("entityId", 0))) + ":" + str(int(row.get("birthGeneration", 0))) + ":" + str(int(row.get("birthTick", 0)))

func _apply_draw_rows(rows: Array) -> void:
	presented_frame_rows = rows
	var seen := {}
	for row in rows:
		var key := _life_key(row)
		seen[key] = true
		var item: Dictionary = lives.get(key, {})
		var node: Node3D = item.get("node")
		if node == null or String(item.get("visualKey", "")) != String(row.get("visualKey", "")) or String(item.get("appearanceRevision", "")) != String(row.get("appearanceRevision", "")):
			if node != null:
				node.queue_free()
			var visual := _instantiate_visual(String(row.get("visualKey", "")), row)
			if visual == null:
				continue
			node = Node3D.new()
			node.name = "Life_" + key.replace(":", "_")
			visual.name = "PresentedHull"
			node.add_child(visual)
			node.set_meta("recipe", visual.get_meta("recipe", {}))
			entity_root.add_child(node)
			item = {"node": node, "visualKey": row.get("visualKey", ""), "appearanceRevision": row.get("appearanceRevision", "")}
			lives[key] = item
		_pose_life(node, row)
	for key in lives.keys():
		if not seen.has(key):
			var old: Dictionary = lives[key]
			var node: Node3D = old.get("node")
			if node != null:
				node.queue_free()
			lives.erase(key)

func _pose_life(node: Node3D, row: Dictionary) -> void:
	node.position = Vector3(float(row.get("x", 0.0)), float(row.get("y", 0.0)), float(row.get("z", 0.0)))
	node.rotation.y = -float(row.get("rot", 0.0))
	var recipe: Dictionary = node.get_meta("recipe", {})
	var fit := String(recipe.get("fit", ""))
	if fit == "ship-radius-normalized-length":
		var source_length = max(0.001, float(recipe.get("sourceLength", 1.0)))
		var target = float(recipe.get("normalizedTargetLength", 1.72))
		var radius = max(0.001, float(row.get("radius", 1.0)))
		node.scale = Vector3.ONE * (radius * target / source_length)
	elif fit == "place-radius-envelope":
		var envelope = max(0.001, float(recipe.get("authoredEnvelope", 1.0)))
		var radius2 = max(0.001, float(row.get("radius", 1.0)))
		node.scale = Vector3.ONE * (radius2 * 2.0 / envelope)
	elif fit == "packaged-radius-envelope":
		var envelope2 = max(0.001, float(recipe.get("authoredEnvelope", 1.0)))
		var target_radius = float(recipe.get("targetRadius", row.get("radius", 1.0)))
		node.scale = Vector3.ONE * (target_radius * 2.0 / envelope2)
	elif fit == "entity-radius-unit-mesh" or fit == "entity-radius-authored-primitive-assembly":
		node.scale = Vector3.ONE * max(0.001, float(row.get("radius", 1.0)))
	elif fit == "place-authored-scale":
		var authored_scale = float(recipe.get("placeScale") if recipe.get("placeScale") != null else 1.0)
		node.scale = Vector3.ONE * authored_scale
	elif fit == "projectile-energy-card":
		var vx := float(row.get("vx", 0.0))
		var vz := float(row.get("vz", 0.0))
		if abs(vx) + abs(vz) > 0.001:
			node.rotation.y = -atan2(vz, vx)
	# Production keeps entity yaw on the outer frame and cosmetic bank/pitch on the
	# visual hull child. Keeping that nesting avoids a different Euler composition.
	node.rotation.x = 0.0
	node.rotation.z = 0.0
	var hull := node.get_node_or_null("PresentedHull")
	if hull != null:
		hull.rotation.x = float(row.get("bank", 0.0))
		hull.rotation.z = float(row.get("pitch", 0.0))

func _apply_attachments(rows: Array) -> void:
	var seen := {}
	for row in rows:
		var id := String(row.get("id", ""))
		seen[id] = true
		var node: MeshInstance3D = line_nodes.get(id)
		if node == null:
			node = MeshInstance3D.new()
			var mesh := BoxMesh.new()
			mesh.size = Vector3(0.32, 0.32, 1.0)
			node.mesh = mesh
			var mat := StandardMaterial3D.new()
			mat.albedo_color = Color(1.0, 0.72, 0.25)
			mat.emission_enabled = true
			mat.emission = Color(1.0, 0.48, 0.10)
			mat.emission_energy_multiplier = 1.6
			node.material_override = mat
			node.name = "Line_" + id
			line_root.add_child(node)
			line_nodes[id] = node
		var a: Dictionary = row.get("a", {})
		var b: Dictionary = row.get("b", {})
		var pa := Vector3(float(a.get("x", 0.0)), float(a.get("y", 0.0)), float(a.get("z", 0.0)))
		var pb := Vector3(float(b.get("x", 0.0)), float(b.get("y", 0.0)), float(b.get("z", 0.0)))
		var delta := pb - pa
		var length := delta.length()
		node.visible = length > 0.01
		if node.visible:
			node.position = (pa + pb) * 0.5
			node.scale = Vector3(1, 1, length)
			node.look_at(pb, Vector3.UP)
	for id in line_nodes.keys():
		if not seen.has(id):
			line_nodes[id].queue_free()
			line_nodes.erase(id)

func _spawn_cues(cues: Array) -> void:
	for cue in cues:
		var kind := String(cue.get("kind", ""))
		if not (kind.contains("hit") or kind.contains("impact") or kind.contains("killed") or kind.contains("fire") or kind.contains("throw")):
			continue
		var pos := Vector3(float(cue.get("x", 0.0)), float(cue.get("y", 0.0)), float(cue.get("z", 0.0)))
		var mesh := SphereMesh.new()
		mesh.radius = 0.8
		mesh.height = 1.6
		var inst := MeshInstance3D.new()
		inst.mesh = mesh
		var mat := StandardMaterial3D.new()
		var hot := kind.contains("hit") or kind.contains("impact")
		mat.albedo_color = Color(1.0, 0.35, 0.08) if hot else Color(0.25, 0.8, 1.0)
		mat.emission_enabled = true
		mat.emission = mat.albedo_color
		mat.emission_energy_multiplier = 2.2 if hot else 1.4
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		inst.material_override = mat
		inst.position = pos
		cue_root.add_child(inst)
		active_cues.append({"node": inst, "age": 0.0, "life": 0.45 if hot else 0.22, "kind": kind})

func _update_cues(delta: float) -> void:
	for i in range(active_cues.size() - 1, -1, -1):
		var cue: Dictionary = active_cues[i]
		cue["age"] = float(cue["age"]) + delta
		var node: MeshInstance3D = cue["node"]
		if node == null or not is_instance_valid(node):
			active_cues.remove_at(i)
			continue
		var t := float(cue["age"]) / float(cue["life"])
		if t >= 1.0:
			node.queue_free()
			active_cues.remove_at(i)
		else:
			var s := 1.0 + t * 4.0
			node.scale = Vector3.ONE * s
			var mat := node.material_override as StandardMaterial3D
			if mat != null:
				mat.albedo_color.a = 1.0 - t

func _animate_scenery() -> void:
	var sim_time := playback_time
	if mode == "live" and not live_frame_queue.is_empty():
		sim_time = float(live_frame_queue.back().get("simTime", playback_time))
	for node in scenery_root.get_children():
		if not node.has_meta("motion"):
			continue
		var motion: Dictionary = node.get_meta("motion")
		if String(motion.get("kind", "")) != "foundry-conveyor":
			continue
		var length := float(motion.get("length", 314.0))
		var speed := float(motion.get("speed", 11.0))
		var slots := maxi(1, int(motion.get("slots", 6)))
		var slot := int(node.get_meta("slot", 0))
		var phase := fmod(sim_time * speed + float(slot) * length / float(slots), length)
		var base: Vector3 = node.get_meta("base_position")
		var direction := 1.0 if base.x < 0.0 else -1.0
		node.position.z = base.z + float(motion.get("beltZ", 0.0)) + direction * (phase - length * 0.5)

func _connect_live() -> void:
	websocket = WebSocketPeer.new()
	var err := websocket.connect_to_url(live_url)
	if err != OK:
		_fail("live websocket connect failed: " + str(err))

func _poll_live() -> void:
	if websocket == null:
		return
	websocket.poll()
	var state := websocket.get_ready_state()
	if state == WebSocketPeer.STATE_OPEN and not live_connected:
		live_connected = true
		_send_live({"type": "hello", "schema": SCHEMA, "width": 1920, "height": 1080})
	while state == WebSocketPeer.STATE_OPEN and websocket.get_available_packet_count() > 0:
		var text := websocket.get_packet().get_string_from_utf8()
		var message = JSON.parse_string(text)
		if typeof(message) != TYPE_DICTIONARY:
			continue
		if String(message.get("type", "")) == "frame" and typeof(message.get("frame")) == TYPE_DICTIONARY:
			live_frame_queue.append(message["frame"])
		elif String(message.get("type", "")) == "end":
			_write_report(false)

func _drain_live_frames() -> void:
	# Bounded loopback display: consume at most three authority packets per rendered frame;
	# retain the newest when the authority outruns the presenter rather than dropping time.
	var consumed := 0
	while live_frame_queue.size() > 1 and consumed < 3:
		_apply_frame_object(live_frame_queue.pop_front())
		consumed += 1
	if live_frame_queue.size() == 1:
		_apply_frame_object(live_frame_queue.pop_front())

func _apply_frame_object(frame: Dictionary) -> void:
	_apply_camera(frame.get("camera", {}))
	_apply_draw_rows(frame.get("draw", []))
	_apply_attachments(frame.get("attachments", []))
	_spawn_cues(frame.get("cues", []))

func _send_live(value: Dictionary) -> void:
	if websocket != null and websocket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		websocket.put_packet(JSON.stringify(value).to_utf8_buffer())

func _unhandled_input(event: InputEvent) -> void:
	var row = null
	if event is InputEventKey and not event.echo:
		row = {"device": "keyboard", "keycode": event.keycode, "key": OS.get_keycode_string(event.keycode), "pressed": event.pressed, "time": Time.get_ticks_msec() / 1000.0, "tapeFrame": frame_index}
	elif event is InputEventMouseButton:
		var aim := _mouse_plane_point(event.position)
		row = {"device": "mouse", "button": event.button_index, "pressed": event.pressed, "x": aim.x, "z": aim.z, "time": Time.get_ticks_msec() / 1000.0, "tapeFrame": frame_index}
	elif event is InputEventMouseMotion and mode == "live":
		var aim_motion := _mouse_plane_point(event.position)
		if input_events.is_empty() or float(input_events.back().get("time", 0.0)) + 0.05 < Time.get_ticks_msec() / 1000.0:
			row = {"device": "mouseMotion", "x": aim_motion.x, "z": aim_motion.z, "time": Time.get_ticks_msec() / 1000.0, "tapeFrame": frame_index}
	if row != null:
		input_events.append(row)
		if mode == "live":
			_send_live({"type": "input", "input": row})

func _mouse_plane_point(screen_position: Vector2) -> Vector3:
	if camera == null:
		return Vector3.ZERO
	var origin := camera.project_ray_origin(screen_position)
	var normal := camera.project_ray_normal(screen_position)
	if abs(normal.y) < 0.0001:
		return Vector3(origin.x, 0.0, origin.z)
	var t := -origin.y / normal.y
	return origin + normal * t

func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST:
		_write_report(true)

func _write_report(exiting: bool) -> void:
	if end_written:
		return
	end_written = true
	var frame_ms_values := []
	for row in frame_samples:
		frame_ms_values.append(float(row["frameMs"]))
	frame_ms_values.sort()
	var mean := 0.0
	for v in frame_ms_values:
		mean += v
	mean = mean / max(1, frame_ms_values.size())
	var actors := 0
	var shots := 0
	for row in presented_frame_rows:
		if String(row.get("type", "")) == "projectile":
			shots += 1
		else:
			actors += 1
	var metadata: Dictionary = tape.get("metadata", {})
	var expected_census: Dictionary = metadata.get("census", {})
	var report := {
		"schema": "spaceface.engineComparison.report.v1",
		"mode": mode,
		"tape": tape_path,
		"width": 1920,
		"height": 1080,
		"framesPresented": frame_samples.size(),
		"lastTapeFrame": frame_index,
		"retainedLives": lives.size(),
		"census": {
			"expected": expected_census,
			"actualLastFrame": {"actors": actors, "shots": shots, "rows": presented_frame_rows.size()},
		},
		"inputEvents": input_events,
		"timing": {
			"meanMs": mean,
			"p50Ms": _percentile(frame_ms_values, 0.5),
			"p95Ms": _percentile(frame_ms_values, 0.95),
			"maxMs": frame_ms_values.back() if not frame_ms_values.is_empty() else 0.0,
		},
		"assetErrors": asset_errors,
		"unsupportedPasses": unsupported_passes,
		"exiting": exiting,
	}
	var text := JSON.stringify(report, "  ")
	var file := FileAccess.open(report_path, FileAccess.WRITE)
	if file != null:
		file.store_string(text)
		file.close()
	else:
		_fail("could not write report " + report_path)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("window.spacefaceComparisonReport = " + text + ";")

func _percentile(sorted_values: Array, p: float) -> float:
	if sorted_values.is_empty():
		return 0.0
	var index := clampi(int(ceil(p * float(sorted_values.size()))) - 1, 0, sorted_values.size() - 1)
	return float(sorted_values[index])
