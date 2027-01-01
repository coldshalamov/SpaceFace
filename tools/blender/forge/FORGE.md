# Forge — how every flyable hull in SpaceFace is built

Design the ship you would build today from its job and the player's camera. Keep the runtime identity,
working sockets and damage behavior. Replace the entire body when the old shape is weak. The kit supplies
materials and export tools. The existing mesh sets no limit on the new design.

For previews, new places and player hull artwork, see [Forge graphics](../../../.claude/skills/forge-graphics/SKILL.md).
The [ship pipeline](../../../assets/ships/AGENTS.md) covers release and package issues.

## Why

The fleet used to come from a dozen builders (factory lofts, MTX scripts, kitbash iterations, per-ship
baked 1K maps). Each shipped its own texel density, surface noise and material names, and the
runtime stacked restyling layers on top. Result: ships that read as leather, scraped tin or plastic,
none of them from the same game. Forge replaced the system, not just the models.

## Fast path for agent blockouts — Sculta (ex-Forma)

Sculta (formerly Forma; [`wrong-nebula/sculta`](https://github.com/wrong-nebula/sculta), npm
`sculta-3d`) is a ~6 MB pure-Rust headless modeling engine built for agents: declarative pipe
scripts, strict watertight booleans, GLB export and a built-in preview renderer, no Blender process.
Installed on this machine as the native binary (`sculta` / `sculta-mcp` 0.5.1 in
`%LOCALAPPDATA%\sculta\bin`, on the user PATH) and wired for agents in this repo: MCP server `sculta`
in [`.mcp.json`](../../../.mcp.json) and `.codex/config.toml` (`npx -y -p sculta-3d@0.5.1 sculta-mcp`).

```
sculta spec                                                  # language reference (~485 tokens)
sculta eval --strict --out part.glb --render part.png part.sculta
sculta inspect part.glb                                      # watertight/topology facts
```

Use it for fast agent blockouts, simple props and mechanical parts (plates, bores, booleans,
patterns) and quick visual checks. It does **not** carry Forge finishes, LODs or the publish
pipeline, so flyable ships that must pass through the Look still go through Forge/Blender below.
Official downloads only: GitHub Releases above or npm `sculta-3d` — never third-party mirrors.

## The look (the bar every ship is judged against)

The camera is a 60° top-down chase at 144 WU (ship ≈ 170 px wide) with an optional close zoom at
58 WU (≈ 450 px). Design from that picture backwards.

These are starting points, not laws: one reading of the owner's feedback so far. The owner's own
words on the look and its influences come first, and where a rule here caps them, the rule is
wrong. Read them in the [rulings for 31 December 2026](../../../design/overhaul/00_RULINGS.md#current-direction--31-december-2026)
and the [flight art of 26 December](../../../design/overhaul/00_RULINGS.md#flight-art-2026-12-26-utc),
then bring your own read. Use a default when it fits the ship and put it aside when it does not.

The direction itself lives outside this page: [art direction](../../../design/bible/areas/art-direction.md)
(ART-01 and the silhouette table), [the hit-game sheet §10](../../../plans/first-hour/briefs/dir.hit-game.md)
("neon clockwork, lived in"), the owner's words in the [rulings](../../../design/overhaul/00_RULINGS.md)
(flight art of 2026-12-26, house style of 12-08), and the literary and film influences in the
[worldbuilding direction](../../../docs/worldbuilding/CREATIVE-DIRECTION.md) (a fenced draft; its
influences are still the owner's references).

1. **Plan silhouette first.** The camera sees the top. A ship must be identifiable from its outline
   alone: arrowhead, hammerhead, catamaran, barge, ring. Wings, sponsons, pods, booms and jaws are
   plan-view shapes (`plate`, `loft`), not decoration.
2. **Three values by default.** Light primary paint, mid secondary, dark mechanical. Dark reads as
   depth (recesses, intakes, gaps, engine blocks) and should be a visible share of the top view.
   The key light is strong: author paint channels ≈ 0x30–0x90 (Helios ivory `#bfb6a3` is the
   brightest allowed), dark armour ≈ 0x20–0x2c. The Look shows paint at close to its authored
   value with its chroma deepened, so a saturated mid-dark paint reads rich, not pastel. Look,
   then adjust. This is the read for a ship in one livery, not a cap: mismatched plates are right
   where the owner would have them.
3. **One identity colour by default, carried in bands.** Stripes and bands are cut into the geometry with
   `band()`, so they follow the form and stay crisp at any zoom. No painted-on decals, no text,
   **except authored decals** (owner ruling 2026-10-03, see rule 6): a hand-directed or generated
   image of a real mark (a livery stripe, a hull number, a service stencil, a faction crest) placed
   deliberately on a decal quad, tinted by the paint colours, never as a noise layer.
4. **Layered construction.** Panels are raised or recessed (`panel()`, `band(inset, depth)`),
   control surfaces are separate plates with a dark hinge gap, armour sits proud of the skin.
5. **Light is part of the ship.** Engine cores, red port / green starboard nav lights at the
   extremities, an amber beacon, lit windows on anything crewed, a lit trim line in the identity
   colour where the design has one. Space is dark; the ship should be recognisable by its
   lights. Lamps bloom: a `glow_*` strip reads as neon, so keep strips thin and deliberate.
   Window rows use `glow_warm` (lifted least, so a lit liner does not drown its own hull).
6. **Surfaces are manufactured.** The shared panel texture set (256 px/m, world-locked)
   supplies recessed seams, dog-eared plates, hatches, vent slots and fastener rows, with
   near-uniform albedo so it never reads as a checkerboard of tinted tiles. What goes wrong at
   this camera is broadband noise: it reads as leather. Wear itself is wanted where the ship has
   a history, as a design element (a patched plate, a scorched nozzle ring, a repair made with
   the wrong part), modelled or taken from an authored sheet. Grain is the wrong tool for wear.
   **Owner ruling 2026-10-03: authored 2D images are allowed where they look better than code.**
   What that replaces is *broadband procedural noise*, which is what read as leather. Art-directed
   images are a different thing and are the way to fix "nothing looks used" and the repeating
   panel grid: a trim sheet of directed wear (coolant streaks, scorch fans, dock rash, chipped
   paint at edges, oil weeps), a very-low-frequency breakup map that ends the tile repetition,
   and the livery / stencil decals of rule 3. They are placed (decal quads, or a macro map on
   chosen parts), never sprayed uniformly. Rules that stay: judge by the real picture at the
   gameplay camera; no generated lettering (words are set in code from an authored alphabet);
   generated images stay out of the normal / ORM channels; share the sheets across the fleet
   (one trim sheet, not one texture per hull) and compress them.
7. **Lacquer is one finish, not the finish.** The Look ([`docs/visual-assets/LOOK.md`](../../../docs/visual-assets/LOOK.md))
   puts a clear coat on smooth dielectric paint: a sun glint, a mirror of the sky at the limb and a
   coloured rim. It comes from the finish's own roughness and metalness, so a ship gets it by
   using `paint`/`paint2`/`stripe`/`hazard`. Use `ceramic` or `stone` for a surface that must stay
   dry, `bare`/`gunmetal` for one that must read as metal. Curved forms and bevels are what
   catch the light: a slab of flat plate shows none of it. It belongs to the fleets that would keep
   it, not to every hull; the owner's own contrast is in the 31 December words linked above.
8. **Everything attached.** No part floats. Guns sit on wings or pods, drives on pylons, masts on
   feet. The runtime adds nothing to a forge hull (see *Runtime* below), so what you model is what
   the player sees.
9. **Personality.** Each ship has an owner and a history; the five words describe them, they do
   not limit them ("yellow-jacket needle interceptor", "ivory courier with pod drives"). Faction
   families share a language:
   - *Helios civil* — rounded, practical, ivory with one occupation colour, windows.
   - *Ashline raiders* — angular, blades and exposed machinery, dark rust/black, sodium-orange light.
   - *Work fleet* — chunky industrial, safety colours, cranes, clamps, hazard bands.
   - *Player hulls* — each its own marque; distinct plan shape per role.

## The kit (`forge.py`)

Blender coordinates: **+X nose, +Y port (left), +Z up (toward the camera)**, metres. Build at a
real-world scale; the runtime normalises size to the entity radius, so proportions matter, not
absolute metres.

| Call | Makes |
|---|---|
| `Ship(id, colors)` | the container; `colors` maps finishes to hex (`paint`, `paint2`, `stripe`, `hazard` …) |
| `loft(s, name, sections, material, bands, belly, back_material, front_material, count, mirror)` | hull body: superellipse sections along X (`x, w, ht, hb, zc, n, y`) |
| `plate(s, name, outline, z0, thickness, material, chamfer, chamfer_bottom, side_material, top_material, mirror)` | plan-view slab: wings, armour, pylons, fins (outline CCW from above, port side) |
| `plate_v(s, name, outline, offset, thickness, plane='xz'|'yz', material, chamfer, mirror)` | vertical slab: (x,z) outline extruded along +Y, or (y,z) along +X — fins, bulkheads, armour faces |
| `band(s, part, point, normal, width, finish, facing, inset, depth, mirror, region)` | livery band / stripe cut into a part; `region=((axis, lo, hi), …)` confines the cut to a zone; `mirror=True` is safe on keel-straddling parts (no doubled cut) |
| `panel(s, part, (x, y), (sx, sy), finish, inset, depth, mirror)` | rectangular raised/recessed plate cut into a part's top |
| `box`, `cylinder`, `nozzle`, `canopy` | primitives; `nozzle` has a dark throat and an emissive core; `cylinder(cap_material, cap_back_material)` lights a front cap while the back stays matte |
| `truss(s, name, p0, p1, w, bays, material, chord, web)` | square-section lattice beam, one mesh: four chords + per-bay zig-zag diagonals (masts, gate bridges, arms) |
| `ladder(s, name, p0, p1, w, rungs, material)` | two rails + rungs between two points, one mesh |
| `beams(s, name, [(p0, p1), …], w, material)` | many square struts in ONE mesh — one draw |
| `boxes(s, name, [(center, size[, rot_z]), …], material)` | many boxes in ONE mesh — window rows, crate yards, rim lights |
| `annulus(s, name, center, r_in, r_out, z0, thickness, material, side_material)` | flat ring deck — ring roads, pad aprons, hub decks |
| `sphere(s, name, center, r, material, segments)` | near-sphere dome/tank via the hull loft |
| `rock(s, name, center, radius, seed, quarry_plane)` | deterministic faceted boulder (same seed, same rock); optional flat quarried cut; default `stone` finish |
| `vent`, `rcs`, `antenna`, `windows`, `sensor_dome`, `container`, `fins`, `light` | designed greebles |
| `ring`, `dish`, `work_lamp`, `beacon`, `sweep` | torus flanges/rims, concave antenna dish with feed, camera-facing floodlight, lit beacon dome, beam swept along a path |
| `work_lamp(..., lens, halo=True)` | lit front lens only (matte back cap); `halo` adds a lit ring on the lens rim so the lamp reads from overhead |
| `box(..., rot=(rx, ry, rz), mirror_flip=True)` | tilted box; mirrored copy mirrors the rotation |
| `uv_scale=k` on `loft`, `plate`, `plate_v`, `box`, `cylinder`, `ring`, `sweep`, `beams`, `boxes`, `truss`, `ladder`, `annulus`, `sphere`, `rock` | per-part UV density: k multiplies the world-locked 4 m tile — use <1 on station-size panels |
| `stencil.stamp(s, name, [(text, cap_height_m, tracking), ...], (x, y), surface_part, finish)` (`stencil.py`) | hand-cut hero lettering as real geometry in an existing finish: bridged counters, chipped edges, overspray, seeded, conformal to `surface_part` by ray-cast. Reads toward the nose, tops to port. The Hitch wears DIE LAUGHING from here; `test/kestrel-hero-marking.test.mjs` fails if a rebuild drops it |
| `skin.studs / run / hatch / segments / hit` (`skin.py`) | close-zoom hardware seated on the real skin of a part (fasteners, cable runs, hatch coamings): ray-cast heights, returns points for `beams` / `boxes` / `sweep` - one mesh per class, no new draw |
| `s.hook_part('HOOK_SECONDARY_X', obj, ...)` | keeps damage parts (shed-first secondary, sensor, armour) as their own meshes |
| `s.detail = 1` / `2` | parts added while set are dropped at LOD2 / LOD1+ |
| `s.hook('HOOK_DRIVE_CORE', pos)`, `s.socket(name, pos)` | override default drive / socket positions |

Finishes (`FINISHES` in forge.py): `paint`, `paint2`, `deadmetal`, `stripe`, `gunmetal`, `dark`,
`bare`, `ceramic`, `hazard`, `glass`, `stone`, `glow_drive`, `glow_cyan`, `glow_red`, `glow_green`,
`glow_warm`, `glow_amber`. Roughness/metalness are calibrated per finish; ships choose colours, not
material physics. `stone` is a plain untiled rock surface (role `geology`), for `rock()` and
natural surfaces — no machinery panel tile. `deadmetal` is a hull-role skin (exports as
`Material_Hull`, so tint slots and name-based routes still apply) for surfaces that must read
near-black on screen: ordinary `paint` at a dark hex still lifts several stops under the sector
key light + env wash and reads pale, and high-metal skins mirror the bright warm env; `deadmetal`
is dielectric, near-black-albedo and rough, so derelicts and becalmed hulls stay charcoal-dark.
Variant suffixes work too (`deadmetal.deep` → `Material_Hull_deep`).

`ship.finish()` bevels every hard edge (3 segments, harden normals), applies weighted normals,
triangulates n-gons, and projects world-locked UVs. Every part is treated identically.

## Build, look, publish

```
blender -b --python tools/blender/forge/ships/<ship>.py              # preview export
node scripts/fleet-look.mjs --file=assets/ships/forge/preview/<file>.glb --views=inspect,close,top
#   open .devshots/fleet-look/<name>_<view>.png — the live material path, Helios lights, shipping post
#   for stations/places add `place` to --views: whole-bounding-sphere framing at the 60° chase tilt
node tools/blender/forge/publish.mjs <ship>                           # live: manifest, release, package, census
node scripts/flight-look.mjs --ship=ship_<id>                         # the real game, New Game flight
```

`tools/blender/forge/fleet.json` says which live body a forge ship replaces (`player` = three LOD
files; `npc` = one file with LOD0/1/2). Publish runs the repo's own release tooling for exactly that
ship and nothing else.

Open the chase view at play size. Can you tell what the ship does and which way it faces? For a tug,
the winch should shape the ship. For a charging enemy, its dangerous end should be unmistakable.
If the read fails, change the major masses, open space and moving parts before adding detail.
Use the close view for finish problems. Skip review paperwork.

## Runtime

Forge materials carry `spacefaceFinish: forge-v1`. The runtime then applies only role
environment intensity, the lamp gain and the shared surface response of the Look
(`docs/visual-assets/LOOK.md`); it skips the rescue layers for old
exports (roughness noise, family multipliers, occupational pigment, synthetic panel wells, palette
multiplies). Explicit player paint still recolours the hull. Forge bodies declare
`integratedHardpoints`, so fitted weapons/modules are not bolted onto them as kit parts.

## Performance

A forge hull is 10–40k triangles at LOD0, ≈ 10 draw calls (one per finish), and six shared
texture images (≈ 0.3 MB as KTX2 in release) instead of per-ship 1K bakes. LOD1 ≈ 40%, LOD2 ≈ 18%
(`forge_detail` greebles dropped).
