# Graphics asset review, December 2, 2026

Use the [graphics checklist](../../../../../docs/visual-assets/TEXTURE_QUALITY_CHECKLIST.md) and the
[model ledger](../coverage-status.json). This pass checked what the shipped material slots sample
because several authored textures had been reused across assets. A correct assignment needs to fit
the surface's construction and read under the gameplay camera. Reused stone, metal and paint can
work where the construction matches. Distinct materials and roles should stay visually distinct.

## Current inventory

- The baseline [package binding report](../../../../../.devshots/graphics-review-dec03/package-texture-bindings.json)
  covers 422 runtime packages and 2,443 KTX2 images. It records package and image hashes and
  material slots, including shared texture sidecars. That compression screen flagged the
  Massline Core's deliberate dark lamp mask. A [reduction test](events/works-massline-core.json)
  weakened a portion of the authored lamp pixels, so the 1,957-byte mask keeps its full resolution.
  Regenerate the package report with
  `node scripts/audit-degenerate-textures.mjs --json=<path>`.
- The [KTX2 material-role check](systems/ktx-transfer-roles.json) verified all 7,381
  material bindings. Color and emission transfer flags match their roles, as do normal and
  packed material data. All referenced shared texture files match their declared digests.
- The [reference report](../../../../../.devshots/graphics-review-dec02/runtime-references.json)
  found 1,220 references, including the 422 package-routed models. Run
  `node scripts/check-asset-reachability.mjs --json` to regenerate it. The report covers source
  literals and the named dynamic registries. The model ledger and system records cover procedural
  assets and appearances that have no standalone file URL.
- The current [visual file index](visual-files.jsonl) contains 9,875 paths and no stale file
  events. The 422 package inputs now point to their render payloads. Every visual path in
  the reference report has a package binding, a file observation, or a source-only record.
- The [generated source library](../../../../../assets/incubator/texture_library/manifest.json)
  now has 54 sources. This pass added woven fiberglass insulation with its prompt and hash.
  Two equipment comparisons used it. Atlas edits and compressed derivatives can be traced
  through builder inputs and texture bindings.
- The [reusable model bank](../../../../../.devshots/graphics-review-dec02/authoring-bank-contract.json)
  passed its geometry and file identity check for 157 models and 471 GLBs. The [assembly check](../../../../../.devshots/graphics-review-dec02/authoring-bank-assemblies.json)
  confirmed the authored joins, collision solids and approach volumes in the registered assemblies.
- The Operations kit has 36 reviewed models and 108 detail exports with verified geometry,
  visual notes and use by offline assembly recipes. The three ledgers trace the actual retail
  counterparts by scene and producer. [Power](systems/operations-power-deployment.json) ·
  [Mechanisms](systems/operations-ore-deployment.json) ·
  [Service](systems/operations-service-deployment.json).

- All 46 [Everyday Space Kit models](systems/everyday-kit-deployment.json) now have a current
  deployment trace. Four seeds across 25 sectors showed 45 in the normal kit selector. The tanker
  coupling resolves in Nereid's named Open Hand placement. Tests check Helios's four scatter slots
  and Lantern Ward's fifteen authored placements independently.

## Bank checks

| Check | Current evidence |
| --- | --- |
| Every released model has a current record | All 422 entries in [packages.jsonl](packages.jsonl) match their current review hashes. There are 57 passes and 365 follow-up entries. Each record keeps any open ordinary-route work visible. |
| Source and runtime records match their files | All 423 authoring files match their [current release manifest pins](../../../../../.devshots/graphics-review-dec02/current-source-links.json). The part validator passed after [49 source entries](systems/source-manifest-reconciliation.json) were reconciled. All 37 Wreck and Aftermath donors and 101 runtime motion banks passed their file identity checks. |
| Stone, ice, metal, optics and glow have distinct finishes | The scan found zero bindings to the known neutral placeholder albedo. The textured cryo rock, opaque amethyst, optical growth bands, Resonator emitter and green volatile rock were inspected as separate material roles. |
| Art exists where play asks for it | Both space levels, the three Mission Log destination repairs, and the selected station portraits have visible evidence. The asset list includes reusable placement models, type-specific effects and UI art. |
| Asset work stays proportional to size and role | Existing fixed setpiece LODs, masked emissives, and shared surface tiles cover common jobs. The scene-specific records give encoded cost and observed draws for the accepted changes. |
| Player-scale appearance and release pacing | Current checks span isolated and mounted views. The per-model entries track which ordinary encounters and quiet-host timings still need evidence. |

The twelve [regional sky plates](systems/regional-sky-deployment.json) are mapped to
all 25 Adventure sectors. The native background component kept the outgoing plate
on a late frame and blended the incoming one after its budgeted upload. Both sides
of the blend and the settled scene used 13 draws in that fixture. An ordinary
Continue showed the exact Helios sky. Normal gate travel remains open for this check.

All 422 packages now bind their own build inputs. The 30 remaining dependencies
on the entire pilot catalog were migrated, and 14 existing scoped descriptors
received current authoring size and hash pins. All 44 render GLBs match their prior
bytes exactly. The full production package freshness check passes all 422 packages.
[Package input checks](systems/per-asset-package-inputs.json).

## Batch visual review

Two gallery runs rendered 394 exact packages with zero capture failures. Each
batch records the model's readable shape, material fit, inspect draw count, and package
cost. The remaining 28 packages already had a passed event on the current bytes.
Batch observations record what can be judged from the game renderer's inspect view.
The package events track installation, animation, distance transitions and other
ordinary-play checks.

| Batch | Models |
| --- | ---: |
| [Rocks, wreckage and Works conduits](batches/rocks-wrecks-conduits.json) | 81 |
| [Places from Rescue Capsule to Io Reach Wreck](batches/places-a.json) | 45 |
| [Places from Jump Ring to Resonant Cathedral](batches/places-b.json) | 36 |
| [Places from Salvage Clamp to Massline Core](batches/places-c.json) | 39 |
| [Station kits, modular hulls and Swarm specialists](batches/station-modular-specialists.json) | 20 |
| [Equipment, fittings and payloads](batches/equipment-a.json) | 50 |
| [Ships from Apron Shuttle to Ironback Pitborn Junk](batches/ships-a.json) | 45 |
| [Ships from Ironback to Red Kite](batches/ships-b.json) | 39 |
| [Ships from Red Kite LOD1 to Yard Tug](batches/ships-c.json) | 39 |

The initial scan found 53,769,293 embedded bytes across 310 packages with byte-identical
KTX2 already present in the shared bank. The compiler has since moved 1,494 image copies
out of 301 render GLBs, cutting those GLBs by 51,704,684 bytes. Mesh buffers, materials,
image bytes, sampling, collision, anchors and motion bindings matched for every package.
The source and appearance hashes are linked per model in the delivery ledger.
[Shared delivery ledger](systems/shared-texture-delivery.json).

Fourteen matched native game-renderer views retained their draw counts and finish.
The decoder now starts distinct resource requests together and shares verification of
the same immutable file across package loads. The native smoke rendered all fourteen
models with 22 requests for 22 distinct shared files. The 65 loader and KTX2 tests
passed, and the current bank's 7,381 material bindings all passed the transfer-role check.
Whole-game frame time remains open.
[Gallery](../../../../../.devshots/graphics-review-shared-bank/native-gallery.json) ·
[Resource requests](../../../../../.devshots/graphics-review-shared-bank/native-resource-cache.json).

Two following passes shared exact KTX2 files across 28 rock and ore packages and 30
equipment and dressing packages. The asset payload dropped by 11,041,293 bytes after
counting the added sidecars. Asteroid Mill showed the same seven rocks and transferred
7,445,115 fewer bytes across the scoped responses. Lantern Ward mounted the exact
habitat, solar panels and shuttle dock through one request for their shared wear
normal. The package checks preserve the original pixels, geometry and material bindings.
[Rock delivery](systems/rock-texture-delivery.json) ·
[Equipment delivery](systems/everyday-kit-texture-delivery.json).

Six shared damage maps also replaced 38 embedded copies across 16 wreck packages.
The final payload is 3,321,134 bytes smaller. The Vesta approach rendered the exact
ore hopper with the same two visible meshes and requested each new texture once.
The cold-payload model for 75 seeded Adventure sector loads shows shared URLs in
45 fields. The largest single-field reduction is 356,492 bytes and the largest
cold-body increase is 124 bytes. [Wreck surfaces](systems/wreck-surface-texture-delivery.json).

The Borrowed Voice and Forge stone pass moved 71 embedded copies across 24 packages
and saved 9,210,938 payload bytes. Matched Charon flights used the same cache
policy, mounted the four exact live models and transferred 260,366 fewer bytes
across three added one-time membrane requests. The eight lower detail packages
retain their older material treatment and have isolated views. The current
Charon encounter selects the base packages.
[Borrowed Voice and Forge stone delivery](systems/borrowed-voice-texture-delivery.json).

Kilnback's red furnace collar now carries across both reduced detail tiers. The
matched close and overhead views held at 42 draws per tier, with the same triangles
and six texture payloads. Its Forge recipe retains the stripe through simplification
inside the existing geometry budgets. Mothlight LOD2 now builds controlled 30-segment concentric
copper bowls and rolled rims through a LOD2 mesh override inside its existing primitive and
triangle budget (4,050 tris, down 34; 152,712 bytes, down 1,696; 27 draws), smoothing the bowl
highlights at three-quarter, aft and flight-size views while leaving wing, canopy and release rig
intact. The equipment batch also identifies the large Gatling and Wedge textures.
[Kilnback LOD1](events/kilnback-lod1.json) · [Kilnback LOD2](events/kilnback-lod2.json) ·
[Mothlight LOD2](events/mothlight-lod2.json).

All six Kilnback and Mothlight hull packages now share the same six exact KTX2 maps as
the loose cask and lamp. That removes 36 embedded copies and 1,759,368 payload bytes
using files that already ship. The compiler matched the geometry, material assignments,
samplers, collision and motion data. Existing Ceres and Io Reach saves put each hull
into play with its matching payload. A cold opening may request six separate images.
[Furnace and tender texture delivery](systems/furnace-and-tender-texture-delivery.json).

Lantern Ward's habitat pods, solar panels and shuttle deck now stay visible after
Adventure Continue and at the stock wider zoom. The worker's separate dressing
records remain eligible to draw when a live pose roster omits them. The matched
route held the same world position and confirmed the exact three packages.
[Before](../../../../../.devshots/graphics-review-lantern-ward-current/same-zoom-handoff.png) ·
[After](../../../../../.devshots/graphics-review-lantern-ward-current/fixed/same-zoom-handoff.png).

## Placement in flight

The [fixed landmark checklist](systems/fixed-landmark-deployment.json) traces 198 authored
atlas points in 25 Adventure sectors to 57 exact render packages. All selected models match
their declaration. The three Tethys heist facilities use their delegated dressing roots.
The record includes model byte sizes, visible-tier primitives, and each point's map position.
The Choir cathedral's magenta gantry, Skerris's armored skull gate, and the Candle Fleet's
ring of separate flames read as different landmarks in flight. The cathedral's magenta trim
leaves its amber windows and cyan-lit frame legible beside the Eighth Bell offer. The initial
50-degree frame crops the far end. In the wider 90-degree approach, the existing opening spare
slot now checks the camera frustum. The prepared cathedral submits nine exact LOD1 meshes
beside the Eighth Bell offer while the opening graph is still frozen. Forge Foundry still shows
its stand-in in that picture. The full Skerris
fortress fits in Overhead at the supported
90-degree FOV and stands out against the violet ore field. The normal Candle approach shows
the amber flames, dark plinth, spokes and central plate. The nearby workshop prompt overlaps
several flames when it is open.
[Vesta cathedral](../../../../../.devshots/graphics-review-dec05/hero-landmark-flight/resonant-cathedral-queue-publication-overhead.png) ·
[Skerris Throne](../../../../../.devshots/graphics-review-dec05/hero-landmark-flight/skerris-throne-overhead.png) ·
[Candle Fleet](../../../../../.devshots/graphics-review-dec05/candle-fleet-flight/flank-full-canvas.png).

The current packages for these three landmarks omit 2,920 zero-area triangles and total
13,416 fewer GLB bytes. Their nonzero geometry and vertex attributes, sockets, materials,
texture bindings, bounds and collision match the prior builds. The canonical compiler check
reproduced all three packages. [Geometry comparison](../../../../../.devshots/graphics-review-dec05/hero-landmark-zero-area/equivalence.json).

The Tethys Surface Launcher, Concord Lawful Catcher, Quiet Fence Receiver and Nav Buoy
rebuilds remove another 3,349 zero-area triangles and 45,424 GLB bytes. The decoded visible
surfaces, transforms, materials, shared maps, sockets and collision match. Nav Buoy is registered
at 31 fixed atlas points. The two Tethys queue markers both drew 13 leaves on the stock route,
while their exact upgrade stayed pending. The live heist-facility reviews also remain open.
[Package comparison](../../../../../.devshots/graphics-review-dec05/heist-nav-zero-area/equivalence.json).

The [wreck bank deployment record](systems/wreck-bank-deployment.json) distinguishes
32 models eligible for generated Adventure fields, 10 placed on specific authored routes,
and three set aside. Generated pieces now leave room beside named wrecks and each other
where their seeded positions collided. The 75 sector loads retained the same ordered
model selections and removed 39 overlaps. Vesta's named freighter and ore hopper now
have a 25 WU gap between their hull envelopes. [Spacing checks](systems/wreck-field-approach-spacing.json).
The pilot flew a 1,700 WU approach from Vesta's southeast exterior and stopped with
full hull. The exact freighter and orange hopper read as separate shapes at stock
overhead zoom. [Vesta flight frame](../../../../../.devshots/graphics-review-dec04/vesta-wreck-approach/exterior-separated.png).

Ceres's Last Shift checkpoint mounts the fairlead, released rack and Thimble recorder
with their exact textures. The fairlead contact and clearance checks use the current
package. The wider overhead picture shows the loose recorder opposite the larger rack.
The HUD covers part of the rack at this bearing.
[Fairlead record](events/last-shift-fairlead.json) ·
[Ceres flight frame](../../../../../.devshots/graphics-review-dec04/last-shift-clues/wide.png).

The [station and gate record](systems/station-and-gate-deployment.json) maps nine
families to their ordinary and exceptional placements. At Veil, the Ashfall gate
now owns the one ring model at the shared gate and scanner contact location.
The production spawn and scanner tests preserve the discovery plate and route
credentials. The player reached the same gate from a quiet Veil checkpoint at full
hull and the live renderer supplied one exact ring beside the identified contact.
[Veil approach](../../../../../.devshots/graphics-review-dec04/veil-wormhole/exterior-ring.png).
Research Station Veil's Frontier band now sits lower within the station's existing silhouette.
The opened stock-camera berth comparison shows the lower dishes, instrument arms and inside of
the berth. Continue reached the actual Dock prompt at full hull with 47 visible meshes and
the exact Research and Frontier packages in both witnesses.
[Veil research berth](../../../../../.devshots/graphics-review-dec04/veil-research-berth/candidate-veil-research-berth.png).
Haumea's Rift Observatory now uses the same lowered fit. The stock 50° berth view shows both
foreground dishes and the inner berth structure that the taller belt covered. Both approaches
reached the Dock prompt at full hull with the same two packages and 47 visible station meshes.
[Rift Observatory berth](../../../../../.devshots/graphics-review-dec05/haumea-observatory-berth/candidate-haumea-observatory-berth.png).
Triton Wake Lab now uses that lower fit too. The dishes and inner dock hardware read at the
actual Dock prompt. Both 50-degree views submitted 47 station meshes and ended at full hull.
One edge ray hit the belt before the pilot in the corrected frame. The pilot and berth cue
remain legible in the picture.
[Triton Wake Lab berth](../../../../../.devshots/graphics-review-dec05/triton-wake-berth/candidate-triton-wake-berth.png).
At Orcus Shadow Cache the lowered Archive wall exposes both foreground dishes and more of
the lit deck. It retains the deeper purple ring profile, the same exact Research and Archive
packages, and 43 submitted station meshes at stock camera settings. Both exterior approaches
preserved the Archive access denial at neutral standing and reached physical berth range at
full hull. The compared stops were 14 WU apart. The approach can still show an empty station
before admission.
[Shadow Cache berth](../../../../../.devshots/graphics-review-dec05/orcus-shadow-berth/candidate-orcus-shadow-berth.png).
At the Vesta Refuel Depot, the cream and magenta Choir belt frames the mining tanks and paired
gantries. The normal exterior route reached the stock Dock prompt at full hull with 45 visible
station meshes and both exact packages. The pilot and green berth cue kept their separation.
[Refuel berth](../../../../../.devshots/graphics-review-dec04/vesta-refuel-berth/vesta-refuel-berth.png).
Hyperion's Cut Claim Outpost gives the same mining body an amber Drift perimeter. The headframes,
green guide and Kestrel are visible at the stock Dock prompt. The pilot reached it at full hull
with both exact packages and 47 visible station meshes.
[Hyperion berth](../../../../../.devshots/graphics-review-dec05/hyperion-claim-berth/hyperion-claim-berth.png).
The [faction overlay checklist](systems/station-overlay-deployment.json) maps the 17 overlay
packages across 35 fixed stations and both Borrowed Sun berths. Thirteen have player-facing
placements in those routes. The renderer selected and fitted the intended kit at all 35
overlay-bearing locations in the deterministic check. The individual records distinguish
the opened berth views from the fits checked in composition.
Reach Station's Free trade hub reached the stock Dock prompt during a live intercept with 46
visible station meshes and both exact packages. Its amber concourses and cyan hub read clearly,
and the green berth cue remained visible beside the pilot.
[Reach berth](../../../../../.devshots/graphics-review-dec05/reach-free-trade-berth/reach-free-trade-berth.png).
At Ceres Refinery, a cancelled load left a settled request that kept the station out of the
admission queue. The station now clears that request and can re-enter the existing queue. The
same exterior flight reached the actual Dock prompt at full hull with both exact packages and
42 visible station meshes. The amber processing crown and cyan berths read. The fitted near
Drift wall still covers much of the pilot at the captured berth angle.
[Ceres berth](../../../../../.devshots/graphics-review-dec05/ceres-refinery-readmission/diagnostic-ceres-refinery-berth.png).
White Side's Registry Walk and Passenger Berth mounted their exact models on one flight
approach. The close stock view submitted the Passenger Berth's front-sided canopy batch.
The Lane Marker used to keep its stand-in after its exact Customs Pylon package arrived.
In steady flight, Everyday dressing now earns queue priority from the current camera. On
the matched approach the pylon mounted and submitted five exact meshes beside both neighbors.
The fixed queue test reverses the priority when the camera changes sides. The native witness
stayed within the existing three-pipeline cap.
[White Side overview](../../../../../.devshots/graphics-review-dec05/white-side-approach/admission-candidate-white-side-three.png) ·
[Berth close view](../../../../../.devshots/graphics-review-dec05/white-side-approach/followup-white-side-glass.png).
At Forge Outlying Yard, the exact Fab and Drift kit mount together at the real
Dock prompt. The green guide lights use the fitted berth lane. That lane also
clears the pilot's hull at Forge Foundry in the collision check.
[Outlying berth](../../../../../.devshots/graphics-review-dec04/vesta-yard-comparison/outlying-berth.png).
The primary Forge Foundry approach also reached the real Dock prompt at full hull. The same Fab
and Drift packages show 45 visible station meshes and a larger drydock silhouette, with the orange
gantries and half-built hull above the pilot's green approach cue.
[Forge Foundry berth](../../../../../.devshots/graphics-review-dec05/vesta-foundry-berth/vesta-foundry-berth.png).

At Tethys Customs, the Breakaway Capture Fork now renders at its authored 1:1
scale and mouth origin from first appearance through model admission. Its previous
8.33× scale put a truss across the Customs approach. The corrected Continue frame
keeps the stacked military armor, Concord lamps and green berth cue visible. The
pilot reached the Dock prompt at full hull, with the same 37 station meshes.
The Third Shift follow-up reached 86 WU outside the capture mouth at full hull.
Exact Fork admission and the tethered approach cue remain open.
[Customs berth](../../../../../.devshots/graphics-review-dec04/tethys-customs-berth/candidate-customs-berth.png) ·
[Fork record](events/breakaway-fork.json).

At Proteus Den, the Double Take boatbay now sits between the station and the stash,
matching the rumor that places the rack in its shadow. The angled Continue view
shows the original boatbay hull and the smaller open rack as separate silhouettes.
The measured footprint leaves 25.5 WU between them. This uses the already shipped
boatbay and keeps the existing approach around it.
[Double Take flight](../../../../../.devshots/graphics-review-dec04/aftermath-oneoff-layout/double-take-stock-flight.png) ·
[Boatbay record](events/aftermath-wreck-liner-boatbay.json).

At Sedna, the salvage cutter now has room to work inside the Ringworld Arc. Its spawn
and cutting mark clear the rendered rim, and matched Continue views show the cutter
as a separate silhouette at both zoom levels. The Arc and cutter keep their existing
packages and job identity. [Ringworld Arc placement](events/sedna-ringworld-arc.json).

The saved Ilex tow shows the fourth cradle empty from the first authored picture. The other
five vaults stay on the Ark, and the original fourth vault is visible separately. The earlier
first frame submitted all six cradles. The restored mask removes four visible carrier meshes
before the veil lifts. The same original Massline becomes visible as it comes under tension.
[Seed Ark](events/ilex-ark.json) · [First stock frame](../../../../../.devshots/graphics-review-dec03/pod-family/ilex-vault-first-authored-cold-continue-stock.png).

The [Anvil Condensate Pod](events/anvil-condensate-pod.json) reads as a distinct
amber capsule at its working Orchard collar in the first uncovered Continue frame.
A calm deterministic replay found contact with the frame two ticks after the
checkpoint and loss after 158 ticks. The tested egress adjustment added six ticks
before the same loss, so the original release is retained pending a clear path.
The pre-release replay identified the fixed slot-0 receiver stem at both first
contact and fatal impact. Two stronger trajectories cleared the stem and failed
the ordinary pursuit and collection route. The original player inputs still
collect all four units 186 ticks after release. Removing the receiver entirely gives
only 37 ticks before the idle capsule reaches the fixed fin and mast in the field projection.
Shortening the receiver alone gives even less room for that stock pickup window.

Cryo Graveyard's narrow liner stern now sits apart from the broad bow, with a
64.8 WU opening inside the warm shelter. The angled cuts and different silhouettes
are readable together. Both native inspection views submitted 28 authored-prop draws
and 167,198 triangles. Round 1 reached ordinary play with all 17 setpieces mounted.
[Wreck comparison](../../../../../.devshots/graphics-review-cryo-liner-layout/comparison.json) ·
[Launch](../../../../../.devshots/play-route/graphics-cryo-liner-placement/report.json).

An approach from the Cryo Round 30 checkpoint put the Regent and player together over
the ice limb in the stock chase view. The radar read 56 m when Crown Check announced.
The next capture shows that cast's orange attack sector and incoming prompt on the planet.
[Round 30 check](systems/swarm-space-levels.json) ·
[Crown Check](../../../../../.devshots/graphics-review-dec02/procedural/swarm-mounted-cryo-sighting/cryo-r30-fired.png).

Lagrange Rift's existing radiator now marks the south ore approach. Its amber slats
sit outside the cyan trail and the part clears the route centerline by 71.9 WU. The
matched approach view submits four radiator chunks where the previous placement
submitted two. The stage loads one instance of the same radiator. From the ordinary
Round 1 opening, the pilot flew 236 WU at full hull. The stock camera drew all four
chunks with the amber slats distinct from the adjacent cyan arrow.
[Lagrange flight](../../../../../.devshots/graphics-review-lagrange-placement/flown-approach.png) ·
[Matched comparison](../../../../../.devshots/graphics-review-lagrange-placement/native-comparison.json).

Lantern Ward's Observation Blister now sits on the open inner side of the Service Spine.
The dome and lit ring read separately from the deck in the same save and camera position.
The layout keeps 23 fixtures, and the blister clears the nearest solid by 14.67 WU.
[Observation Blister](events/observation-blister.json).

Cinder Sluice's two conveyor trusses now sit apart from the furnace grates, heat baffles
and slurry machinery. Both remain below the flight plane. The new footprints clear the east
and west Tap aprons by 46.7 and 84.6 WU. The matched native views in public Round 1 each
submitted ten draws and 56,874 triangles for the measured stage group. All 17 arena stage
tests passed after installing the coordinates.
[Conveyor truss](events/conveyor-truss.json).

Asteroid Mill's two crusher wheels use a muted steel finish that brings the spokes and
teeth out of the pit floor. The amber caps and safety bars keep their existing brightness.
The matched native flight and pit views each used six rotor draws and 936 triangles.
[Crusher finish](systems/mill-crusher-rotors.json).

Storm Lattice's four corner transformer rotors keep their three steel vanes and violet
tips under the same pivots. The opened Round 1 comparison showed the same corner
silhouettes and finish. Batching the vanes and tips saved 16 rotor draws with all four
in view, from 28 to 12, at the same 480 triangles.
[Transformer rotors](systems/storm-transformer-rotors.json).

Storm Lattice's six central pylons reuse the rough blue-grey finish on their masts.
In the native material trial the white streak gave way to a softer highlight, making
the cyan fins easier to read. The cap stays neutral so the amber relay lights remain
distinct. Both trial frames drew 24 pylon meshes with all 12 links present.
[Pylon finish](systems/storm-pylon-finish.json).

Ceres keeps the Towline Kit's berth and refinery receiver in their authored positions.
The fresh berth has 431 m of clearance from the refinery collision proxy. The partial
occlusion in the stern view comes from Kit working at the receiver on its saved tow leg,
where the native fixture reported zero Kit–refinery contacts. The scene keeps its tow path.
[Tow record](systems/crew-hull-and-cockpit-materials.json).

Io Reach keeps its already corrected wreck position. The gap between the wreck beams and
the bolthole rocks is visible in the prepared Adventure approach. The seed-4242 layout test
requires over 24 WU beyond the wreck and cell collision radii. At Eunomia Fence, the field
approach shows the craft and amber berth marker in separate silhouettes at the 105 m prompt.
[Io Reach approach](../../../../../.devshots/graphics-review-dec02/io-wreck-finish/adventure/io-east-wide-fracture.png) ·
[Eunomia approach](../../../../../.devshots/graphics-review-dec03/understory-station-finish/flyby-candidate-near.png).

## Modular equipment deployment

All 15 roster selections, 420 sampled enemy selections and seven opening flyby NPCs used
whole-ship bodies. Shipworks and New Game use authored whole-ship turntables. The standalone
Gatling, Wedge and Resonator are useful in modular composition and close inspection. The small
sampled flight projections alone would leave inspection quality out of a recompression decision.
The six largest Gatling and Wedge maps have unique bytes across the current render packages and
shared files. The remaining exact weapon duplicates would save 20,707 bytes across six packages,
adding six shared request keys for 32-pixel textures. The current encodes stay in place.
[Gatling](events/weapon-gatling.json) · [Wedge](events/fin-wedge.json) ·
[Resonator](events/engine-resonator.json).

In-process Adventure now prewarms the exact authored Wasp for a Wasp-only scavenger field.
The spawn and preload use the same seed and field selector. The deterministic cold file plan
went from 43 package requests and 45,869,731 bytes to one package and 767,386 bytes. Corsair
fittings and mixed fields still use the modular pool. The ten modular hulls have their current
digests and a seeded Corsair configuration in the deployment record. Thirteen focused ecology
and warm-plan checks passed. [Modular hull deployment](../../../../../.devshots/graphics-review-dec02/modular-hull-deployment/report.json).

Of all 422 current package files, only the Dome and Slab modular cockpits contain physical
transmission. Their glass carries the authored canopy tag, and the existing live policy uses
environment-reflective alpha with zero transmission. Both parts appear in the seeded Corsair
selection check. [Canopy materials and deployment](systems/packaged-canopy-transmission.json).

## Portable vault, cask and lamp

The loose Ilex vault, Kilnback cask and Mothlight lamp now reference the six exact panel
and machinery textures that already ship for Helios Cradle, yard tugs and other authored
bodies. The runtime texture bank caches these files by content hash. The nine
packages use 2,638,340 fewer GLB bytes with the original materials, geometry, samplers and
texture payloads. The paired preview views held at six draws for the vault, five for the
cask and four for the lamp across all three tiers. The browser loaded all six verified
shared files. Cold isolated admission and gameplay frame time remain unmeasured.
[Transport and paired views](systems/embedded-texture-sharing.json).

The normal loose-payload path requests one base package for each design. Adventure Continue
mounted the loose Kilnback tank in Ceres and the deployed Mothlight lamp in Io Reach. The
tank reads apart from the furnace hull at overhead flight scale, and the native attachment
prompt anchors to the tank at nearer zoom. The lens-housing silhouette is visible at 28 WU.
Its charged warning still needs a moving combat check. [Kilnback record](events/kilnback-cask.json)
· [Mothlight record](events/mothlight-lamp.json).

The two lower Ilex vault tiers now keep complete dark collars. The earlier simplification
left a broken strip on the middle tier and erased the collars on the smallest. The paired
views showed both ends and the 144-WU camera at six draws each. The rebuilt packages use
184 fewer indexed triangles and 764 fewer bytes combined. The final bake matched the
trial's rendered surface positions within 0.5 mm and kept the exact collision and sockets.
[Ilex LOD1 record](events/ilex-vault-lod1.json) · [Ilex LOD2 record](events/ilex-vault-lod2.json).

Continue served the exact base vault in Tethys. In the stationary replay the loose actor
started 42 m away, within the stock camera, while the renderer still had zero exact vault
meshes. It drifted beyond the frame before the authored root was ready. An opening-admission
trial reached shader preparation. A follow-up that required the vault for the first frame
stopped Continue because its render root was absent at the handoff. The trial was reverted.
The next stationary capture confirmed that the vault's own five-piece stand-in draws in
the stock view. The exact model stayed first in the upgrade queue across the measured
window while four other admissions occupied the pipeline budget. A follow-up identified
prepared background roots waiting for publication in that count. One visible contact can
now use spare pipeline capacity while those roots retain their lifetime and memory budget.
The deterministic queue test reproduces the stall and checks the one-contact limit.
Continue opened the same Tethys save with all five exact vault meshes at 42 m, and they
stayed mounted through stock zoom. The baseline had a separate successful reveal, so this
does not establish a wall-time improvement. Continue also restored the saved active Massline.
The pilot, exact vault, cable and Throw prompt appear together in the opened frame. The early
trace showed the Ark on its stand-in. The later [Seed Ark review](events/ilex-ark.json) shows
both exact models and the empty fourth cradle on the first authored frame.
[Ilex base record](events/ilex-vault.json) ·
[Textured flight frame](../../../../../.devshots/graphics-review-dec03/pod-family/ilex-vault-flight-publication-slot-stock.png).

## Borrowed Voice dry membrane

The Borrowed Voice ring and three recorders use a 256-pixel mipped tissue finish derived
from the pale fungal image in the source library. The pale growths read as broader dry
folds against the ring's blue panels. The six ring fans sample about two repeats each.
The render payloads fell from 4,311,468 to 2,206,868 bytes with the same geometry, material
slots, texture channels and raster primitive counts.

Stock Continue opened outside the Charon encounter. Normal thrust and brake brought both
versions into the same composition, where the exact four packages mounted at both zooms.
The pilot stopped within 0.019 world units of the same position. A roaming amber creature
changed the nearby light between takes, and the near latch label partly crosses recorder C.
The review establishes finish readability and package cost. Flight timing remains unmeasured.
[Live comparison](../../../../../.devshots/graphics-review-dec03/borrowed-voice-material/far-live-comparison.json)
· [Ring record](events/borrowed-voice-ring.json)
· [Rebuild recipe](../../../../../tools/art/bake-borrowed-voice-membrane.mjs).

Fresh Charon encounters now place Recorder C to the lower left of the ring's latch
prompt. The default flight view shows the recorder beside the prompt. The closer
view shows its complete housing and broken mast apart from the ring and map.
The same four exact packages mounted at both zooms. The new position clears the
ring's collider bounds by 5.15 WU and the matched pilot sweep by 8.56 WU.
Saved recorder positions take precedence over the new starting position.
[Recorder C placement](events/borrowed-voice-c.json).

## Understory station finish

Eunomia Fence's Understory overlay now has a matte rim with light lichen grain. In
matched overhead flybys, its green patches, vines, dark openings and bio-lamps stay readable
while broad glare recedes on the visible hull. Both approaches clip the upper crown.
The exact mounted overlay package is 247,000 bytes smaller with the same geometry,
material slots and raster primitives. Both approaches used the same Blackmarket base.
The five asset and descriptor files rebuilt byte for byte.
[Understory record](events/var-station-kit-understory-v01.json).

The first stock Continue failed because an invalid decimal literal reached the warm floor
shadow shader. A scalar cast keeps that shader valid for both integer and fractional
settings. Both matched flybys reached flight after the correction.
[Flyby receipt](../../../../../.devshots/graphics-review-dec03/understory-station-finish/eunomia-flyby-comparison.json).

The capture importer now matches each frame's served package hash against the current render
file. A Miner capture imported two matching views at nine draws each. Missing and mismatched
hashes were skipped, and a matching import kept the existing review decision.

An authoring-to-release comparison reconciled 106 stale pins. The 66 normalized place sources
were equivalent at the compiler input. Three examples also rebuilt byte for byte. The eighteen
rock sources, eight other places and the modular cargo pod each reproduced their exact releases.
All twelve Works conduit sources have current pins, including the straight power mesh where
the builder now preserves the final UV repair. The crystalline fin rebuilt with the same three
draws, 540 indexed triangles and texture maps in the matched close and oblique views.
[Source check](../../../../../.devshots/graphics-review-dec02/current-source-links.json) ·
[Fin record](events/fin-crystalline.json).

Earlier texture, UI and scenery changes yielded about 23.7 MB in encoded and retail projection
savings after adding the new portraits, station art and planet terrain. The Miner, Wreck
Cathedral, Saucer and Leviathan updates save another 2,455,240 encoded package bytes. The
[LOD section](#lod-review) gives the separate warm load reduction. The
[November 29 flight sample](../../../../../.devshots/material-pass-capture/gameplay-perf.json)
records the whole scene. The package events give the submitted draws and geometry at the
observed framing.

Removing the repeated relief maps saved 441,720 encoded bytes across Sedna Ringworld Arc and
Io Reach Wreck at that step. Both matched versions submitted two draws and kept their original
normal bytes, sampling, and surface bindings. The relief maps remain embedded. The external KTX2
path now passes the verified source digest to the texture bank and copies on transcode demand. The targeted
two-load check recorded one transcode and zero image-bank rehashes. The loader's 52 tests passed.
See the [texture sharing record](systems/embedded-texture-sharing.json).

## Current model observations

The isolated [hull](../../../../../.devshots/graphics-review-dec02/assets/hulls-close.jpg),
[equipment](../../../../../.devshots/graphics-review-dec02/assets/kit-close.jpg), and
[place](../../../../../.devshots/graphics-review-dec02/assets/landmarks-close.jpg) sheets include
chase and close captures from the game renderer. The entries below describe what can be judged from
those captures. Distant marks, motion, lighting changes, and ordinary route selection remain part of
the full review. In earlier captures, unrelated exhaust could cross the asset and a fixed-size crop
could cut it off. The preview now draws the subject with the sky and scene lights and centers the
crop on the real backing buffer. It waits for visible packaged meshes before accepting their frame.

| Package | Observation and disposition |
| --- | --- |
| `kestrel` | Readable teal strip, cream grille, and hand-painted hull lettering. The full body reads as a personalized working ship. Keep the paint. |
| `kestrel-lod1` | Cyan strip and checker run carry through. Lost lettering is appropriate at distance. |
| `kestrel-lod2` | The yellow and teal blocks still identify the hull. The cyan strip weakens at chase size. Check the lighting transition on anonymous traffic using this LOD. |
| `ashline-dart` | Complete recapture shows the needle profile, striped wings and warm ring at chase size. The close view confirms those cues are anchored to the hull. |
| `ashline-dart-lod1` | Orange wing bars define the point and split wing at chase size. |
| `ashline-dart-lod2` | The silhouette and bright accents survive. The aft form simplifies visibly at close inspection, which makes the distance transition worth checking in motion. |
| `ashline-dart-choir` | Magenta wing stripes and exhaust ring distinguish the faction against the orange Dart even at chase size. |
| `helios-lark` | White panels, sea-green trim, and twin outriggers carry its identity. The seams already resolve up close. Keep the current panel relief. |
| `utility-module` | The amber pipe runs inherit chipped paint. Woven fiberglass suits the wrap up close. The change was barely visible at play scale and added 24,884 bytes to the package. Keep the current wrap pending a material replacement with a visible gain. |
| `tanker-coupling` | The wrap has the same shared paint and reads as a large amber band in play. The woven candidate added 24,884 bytes for a detail readable chiefly in the inspector, so the current build remains. |
| `crusher-module` | Painted safety rim and angular raw stone read as separate substances. The stone slot uses dedicated stone maps. The funnel silhouette reads square from the chase pose. |
| `habitat-pod` | The scuffed cream pressure shell and dark-blue photovoltaic cells make a clean pair. The cells use their own panel image. |
| `habitat-pod-derelict` | The pressure-shell layout keeps broad seams and the broken blue solar wing. The working-craft vents and warning stripes are gone. Four matched close and chase frames used the same package and eight draws per frame. [Asset record](events/habitat-pod-derelict.json). |
| `parts-rack` | Subtle paint abrasion suits the salvage plate faces. Rails and the dangling plate still read as steel. Compare an unpainted rail finish if the shared paint wear becomes conspicuous at berth zoom. |
| `power-skid` | The deep hot fins and yellow base set it apart from the enclosure and tank silhouettes. The static mesh shares three images across ten finishes. The near-top pose obscures much of the cabinet finish. |
| `shuttle-dock` | Open grating and opposing guide-light rows make the berth readable. The grating has a separate map and the signals remain clean. |
| `solar-array` | Regular cell rows belong to the panel structure. Its stronger blue and paired wings distinguish it from the small pod arrays. |
| `ore-bulk-container` | The faceted ore pile and patterned container wall read as separate substances. Check the inner rim in a lit working scene because the close view crushes some faces. |
| `anvil-condensate-pod` | A light wear pass reads on the yellow casing. The black bands and orange lamps stay distinct. Its generated image is used as a wear mask in the casing atlas. |
| `triton-aperture-monolith` | The broad face shows the carved arch and its new faceted teal lens seated in the lintel. The matched inspect pair held at two draws, used the same three texture payloads, and went from 60 to 56 triangles. The same package drew beside the ship in prepared Triton flight. [Asset record](events/triton-aperture-monolith.json). |
| `aftermath-aft-armor-slab` | The alternate angle shows the broad scorched face and surviving stripe. The upper view shows the blue-gray outer plates. The damaged bulkhead map and derived relief bind only to the damaged paint. |
| `works-extractor` | Charcoal equipment and exposed pale metal still separate. Generated cool-gray wear is bound to the pale atlas islands. Check its strength at the actual Works camera. |
| `works-gas-tap` | The valve wheel and gauge identify the tap. Generated charcoal paint is limited to its paint tile and the atlas keeps its emission alpha. Check the finish at the actual Works camera. |
| `engine-plasma-ring` | The soot tile reads the same after shrinking from 1254 to 512 pixels. A matched follow-up gave the broad cyan fittings a subdued blue-metal finish with the same maps and seven draws. |
| `engine-resonator` | The suspended core, plate work and clips are solid dark alloy. Violet stays in the ring and lens. The loose purple block was removed. The real composition path keeps the lens opaque when a fitted drive changes glow color and when nearby exhaust pulses. |
| `rock-ice-boulder` | Textured cloudy ice carries the bulky silhouette. Removing the panel-like caps and glass finish makes the rocky volume and its fractured edges consistent. |
| `rock-ice-monolith` | The larger shards have a distinct rough frost finish. The fracture patterns now carry across the body and shards. |
| `rock-ice-pebble` | A low, veined body and a lighter crust keep the small variant recognizable. The paired texture works at a smaller scale than on the two larger rocks. |
| Procedural `ast_icy`, five variants | Existing fractured material already reads as ice at the close camera. Keep the distinct profiles and the current finish. [Family sheet](../../../../../.devshots/graphics-review-dec02/ice-before/_sheet_close.png). |
| Ruckus pressure core | Ceres now draws the authored gold cage and teal chamber. The generic payload factory had been covering it with a cargo pod. The observed core held at five draws, fell from 7,720 to 6,568 triangles, and uses zero image maps. [In-flight core](../../../../../.devshots/graphics-review-dec02/procedural/ruckus-context-fixed/core-at-play-scale.png). |

### Hulls and variants

The [paired gallery](../../../../../.devshots/graphics-review-dec02/fleet-next-hardware/review-1.jpg)
continues with [patrol and utility](../../../../../.devshots/graphics-review-dec02/fleet-next-hardware/review-2.jpg),
[heavy and specialist hulls](../../../../../.devshots/graphics-review-dec02/fleet-next-hardware/review-3.jpg),
and [yard ships and crystal rocks](../../../../../.devshots/graphics-review-dec02/fleet-next-hardware/review-4.jpg).

| Package | Observation and disposition |
| --- | --- |
| `mule-production-v1` | Box bays, broad cab and amber lights make the hauler readable from overhead. Keep the separation between the dark rails and ochre cargo panels. |
| `mule-production-v1-lod1` | The same outline and banding survive with simplified seams. The preview saves one draw. |
| `mule-production-v1-lod2` | The six large bay panels and the cab still read. Metallic rails simplify and the preview uses 17 draws. |
| `wasp` | A swept nose and twin nacelles carry the silhouette. The cyan seams read as inset strips on a gray body. |
| `wasp-production-v1-lod1` | The strips, aft fins and wing breaks carry through at chase size. The preview stays at 12 draws. |
| `wasp-production-v1-lod2` | The bright line pattern and three central slats remain visible. The preview drops to nine draws. |
| `wasp-free-militia` | Sea-green emitters and dark green panels identify the Militia. The close view keeps the material border around the lit strips. |
| `wasp-quiet-ghost` | A slightly lighter ink-violet lacquer keeps the wings and panel edges readable against dark sky. The lavender guide lights still carry the faction cue. The matched close and chase views held at twelve draws. [Asset record](events/wasp-quiet-ghost.json). |
| Swarm specialists | Foundry Round 28 drew the exact [Warden](events/swarm-warden.json) at 176 WU. Its swept pale hull and cyan bars read through combat. A later ordinary frame shows its active link to a Wasp through live fire. The exact [Jackal](events/swarm-jackal.json) cleared the raised gate and showed both moving mine gates and the amber wake during an active salvo. Its hull held at 12 submissions and 7,106 triangles, with one restored wake mesh. The round served all three motion banks and packages. From the open side, the exact active [Anchor](events/swarm-anchor.json) shows its whole hull, emitter and deployed vanes. The Anchor's moving shield and full field framing remain open. |
| `hornet-production-v1` | Strong yellow-black wings, narrow cockpit and bold diagonal lines hold up at both views. |
| `hornet-production-v1-lod1` | The wing markings and blue cockpit remain legible. The preview stays at 12 draws. |
| `hornet-production-v1-lod2` | The broad arrow and stripe are recognizable at chase size. Close texture detail simplifies with nine preview draws. |
| `pelican-production-v1` | An open orange cargo cradle, pale shell and clustered oval thrusters distinguish the ship from the Mule. |
| `pelican-production-v1-lod1` | The cradle and rounded shell hold their shape. The coarser shoulder paint reads at chase size and draw count stays at 21. |
| `pelican-production-v1-lod2` | The orange silhouette carries through. Close inspection shows simplified bay detail and the preview falls to 16 draws. |
| `warden-production-v1` | Embossed blue-black panels and yellow illumination define a long armored hull. The fine surface pattern remains secondary to the outline. |
| `warden-production-v1-lod1` | Outer ribs and rows of lights hold through the geometry change. The preview stays at 20 draws. |
| `warden-production-v1-lod2` | The hull retains its deck divisions and muted mechanical finish. This level also uses 20 draws. |
| `ranger-production-v1` | Forked outriggers, asymmetric dish and cyan probes give the science hull a different silhouette from the combat craft. |
| `saucer-production-v1` | Concentric lights and the clean circular shape identify the ship. Its broad inner plating is hard to see from the overhead approach, so check a dark sector and a shallower view. |
| `atlas-production-v1` | Red modules and a stepped rack separate this freighter from the ochre Mule. The slots and spine remain readable at chase size. |
| `yard-tug` | Forked rust-red arms, blue cab and insulated yellow stripe read as industrial machinery. The mounted coil remains visible close up. |
| `ceres-breaker` | Open-sided yellow gantry and fine rail detail give it an appropriate yard scale. The chase crop cuts off the arms. Use the larger-ship framing for that view. |
| `rock-crystal-boulder` | The broad rock carries a coarse, desaturated fracture pattern. Brighter violet prisms remain distinct from the host. |
| `rock-crystal-monolith` | The taller outer prisms keep the silhouette distinct from the boulder. Shallow polished relief reads consistently across their faces. |
| `rock-crystal-pebble` | The small body reads as rock with a bright violet crest. The contrast carries the mineral cue at the smaller scale. |

### Changed hull families

The second hull batch is [here](../../../../../.devshots/graphics-review-dec02/changed-hulls/review-1.jpg),
followed by [cargo and heavy patrol](../../../../../.devshots/graphics-review-dec02/changed-hulls/review-2.jpg),
[couriers and customs](../../../../../.devshots/graphics-review-dec02/changed-hulls/review-3.jpg),
and the [Ilex Ark](../../../../../.devshots/graphics-review-dec02/changed-hulls/review-4.jpg).

| Package | Observation and disposition |
| --- | --- |
| `ashline-lode` | Broad arrow and stepped cockpit chevrons separate the Lode from the Dart. The copper finish reads across the dark panels. |
| `ashline-lode-vael` | The green stripe and colder drive cues give the Vael hull its own faction read at both sizes. |
| `ashline-rig` | Open recovery jaws, ribs and a visible coil establish the job. The jaw tip lights survive at chase distance. |
| `ashline-rig-corsair-blade` | The narrow fighter nose and chevron wings differ clearly from the tow rig. The lights trace the wing edges. |
| `ashline-rig-lod1` | The jaw and side coil hold their shape. The preview uses eight draws. |
| `ashline-rig-lod2` | Ribs simplify while the outline holds. The preview also uses eight draws. |
| `ashline-rig-quiet` | Violet edge lighting remains legible on the deep purple build. A close view still shows the tow cavity and coil as separate surfaces. |
| `atlas-production-v1-lod1` | The cargo tiers and rust-red spine keep the identity. The preview stays at 14 draws. |
| `atlas-production-v1-lod2` | The lateral blocks remain distinct. Panel seams simplify and the preview drops to 11 draws. |
| `bastion-production-v1` | A dark armored deck and red perimeter stripe read as heavy patrol. Check the bow against a dark combat backdrop. |
| `bastion-production-v1-lod1` | Deck divisions stay legible and the preview remains at 10 draws. |
| `bastion-production-v1-lod2` | The red outline survives and the preview drops to seven draws. The simplification is visible in close deck details. |
| `drifter-archive-censor` | Lavender tracking lamps and plum panels identify the Censor. The outer armor is dark at chase distance. |
| `drifter-helix-courier` | White illumination and blue-gray plating make the Courier easy to separate from the Censor. |
| `drifter-production-v1` | Teal panels, orange edges and the offset outrigger give the default runner its own silhouette. |
| `drifter-production-v1-lod1` | The teal-orange separation holds. The preview still uses 18 draws. |
| `drifter-production-v1-lod2` | Tail engines and the off-center wing remain readable with 11 draws. Small deck breaks simplify. |
| `helios-cradle` | Warm rails surround a visibly open load bay. The load and reinforced frame read as separate materials. |
| `helios-cradle-dmc` | Red-orange equipment lighting identifies this variant. Its load bay stays readable in the close view. |
| `hornet-scn-customs-cutter` | The blue and white paint reads as patrol immediately. The hood details barely separate this variant from the Interdictor at chase size. |
| `hornet-scn-interdictor` | The wing panels and blue stripe hold at chase size. Compare this and the Customs Cutter in the same encounter if their job distinction needs a stronger cue. |
| `ilex-ark` | Six greenhouse vaults give it a distinct agricultural silhouette. The shallow view shows fine panels along the blue-gray pressure spine and warm plant-row guides under the glazed roofs. [Asset record](events/ilex-ark.json). |
| `ilex-ark-lod1` | The pod array holds with simplified edges. The preview stays at 36 draws, so this tier's saving is geometry work. |

The remaining changed hull files appear in five galleries. [Specialists 1](../../../../../.devshots/graphics-review-dec02/changed-hulls-tail/review-1.jpg),
[specialists 2](../../../../../.devshots/graphics-review-dec02/changed-hulls-tail/review-2.jpg),
[repair and salvage](../../../../../.devshots/graphics-review-dec02/changed-hulls-tail/review-3.jpg),
[tow crews](../../../../../.devshots/graphics-review-dec02/changed-hulls-tail/review-4.jpg), and
[patrol variants](../../../../../.devshots/graphics-review-dec02/changed-hulls-tail/review-5.jpg).

| Package | Observation and disposition |
| --- | --- |
| `ilex-ark-lod2` | The six pods survive their reduced framing. The preview still takes 36 draws. |
| `last_argument` | The fitted chase shows the full siege silhouette at native size. The closer oblique view separates the layered painted armor, recessed vents and steel machinery. All three views submitted 47 draws. [Asset record](events/last_argument.json). |
| `mothlight` | A triangular body and two amber discs give this tender its own outline. The broad discs need a shallow-angle check to establish whether their surface depth reads. |
| `mothlight-lod1` | The fin and matching discs maintain the outline. Draw count stays at 27. |
| `mothlight-lod2` | The shape and orange accents carry through. Broader specular patches on the body deserve a motion comparison at the transition. |
| `pallet-jack` | Fork arms, a safety bar, and a low compact cab distinguish the yard mover. The bar remains visible at chase size. |
| `pallet-jack-lod1` | The fork shape and yellow bar hold. Fine paint lines simplify without a draw reduction. |
| `pallet-jack-lod2` | The silhouette and large safety markings survive. The preview stays at 11 draws. |
| `ranger-archive-censor` | Violet antenna lights and darker armor give the Censor a clear faction cue. The dish and outriggers keep the research silhouette. |
| `ranger-production-v1-lod1` | Probe points and the amber dish keep their form. The preview remains at 12 draws. |
| `ranger-production-v1-lod2` | The silhouette and bright probe survive. Close reflections grow simpler and the preview drops to 10 draws. |
| `ranger-verge-surveyor` | The pale violet strip and distinct dish shading identify the Surveyor. Its markings remain visible under the neutral light rig. |
| `repair-tender` | The lighted jaws and exposed tool bays make the maintenance job readable. The amber structure and cool guide lights remain distinct. |
| `sable-patchwork` | The pale parallel modules and blue frame are distinct. The individual panel wear is shallow for a named salvage hull. Inspect its markings at berth scale. |
| `sable-patchwork-lod1` | Crossbars, dark openings, and the tan outline carry through. The preview stays at 13 draws. |
| `sable-patchwork-lod2` | The three modules stay separated with a simpler frame and the same draw count. |
| `salvage-cutter` | The illuminated cutting head and red cargo cage identify its role. The rear frame reads at chase scale. |
| `survey-pin` | The cyan dish, thin orange boom, and offset cabin read as survey equipment. The strong outline comes from the geometry and large accents. |
| `towline-kit` | A broad wedge, green tiled upper deck and tan center distinguish Kit from Mara and Odo. The flat upper areas need a shallower view under berth light. |
| `towline-kit-lod1` | The broad silhouette and two dark inset bays hold with seven draws. |
| `towline-kit-lod2` | The two bays and streak along the nose carry through. The preview still has seven draws. |
| `towline-mara` | Twin red-orange structures and an olive center read as separate materials and give Mara a named silhouette. |
| `towline-mara-lod1` | The two outer structures and center stripe remain readable. The body has a slightly brighter lobe of light. |
| `towline-mara-lod2` | The orange pair survives at chase size. Broad highlights near the gaps deserve a look at the actual transition. |
| `towline-odo` | A teal spine and large copper scoop set Odo apart from the other crew ships. |
| `towline-odo-lod1` | The ring and body markings survive with six draws. The close view shows a simpler ring shape. |
| `towline-odo-lod2` | The rear ring silhouette and forward marker lights remain apparent. The preview still takes six draws. |
| `volatiles-tanker` | Open frame, rounded liquid modules, and warning signals read as cargo equipment at both views. |
| `wasp-mts-escort` | Gold trim gives this Escort a strong cue while retaining the Wasp profile and wing panel structure. |
| `wasp-scn-patrol` | Cooler blue lines and a blue-gray body distinguish the Patrol from the amber Escort. |

## Performance and surface changes

The outbound [Stormshift Collector](events/stormshift-collector.json) now uses 39
authored primitives per tier, down from 45, with the same triangles. The paint-only
cook retains the ceramic radiator finish, metal, lights, four independent cargo mounts
and the exact motion bank. The packaged render fell by 33,776 bytes. The same Tethys
Continue fixture showed six stowed fans at the same angles and six fewer visible Collector
mesh groups. The receiving tender mounted its exact package beside the stowed Collector.
The first candidate launch timed out during first-picture preparation and the fresh retry
reached flight. Gameplay frame timing and a native harvest and transfer remain open.
[Tethys flight](../../../../../.devshots/graphics-review-dec04/stormshift-collector/live/candidate-retry-outbound.png).

The claim platform, refinery, relay and Bastion now share the six exact KTX2 maps
that already ship for this family. This removes 475,500 bytes from their render packages.
The gallery held at 11, 11, 13 and 12 draws for the four respective models. The ivory
operations module, tank cluster, teal dish and Bastion shield remain distinct. The
individual records retain their open ordinary-route checks.
[Claim family gallery](../../../../../.devshots/graphics-review-dec04/claim-outpost-family/shared-capture.json).

The Massline Core and Extractor now share their fixed surfaces across installed copies.
The production loader creates two materials per Core and four per Extractor, down from
six and ten. Animated lamps and belt samplers retain separate state, and tinting or
removing a placement ghost leaves installed copies intact. The exact Extractor and Core packages
were served on the later producing Sour Ferry route. [Extractor record](events/works-extractor.json)
· [Massline Core record](events/works-massline-core.json).

The Fabricator's slatted work bed now faces the Works camera in the installed model
and placement preview. The standard Sour Ferry build controls installed the Gas Tap,
Refinery and Fabricator. The exact current packages completed color draws at Work
and Site zoom. The tap's bracket seats on the green vein wall, the Refinery shows its
exhaust stack, and the Fabricator's gantry still moves along the rail. This check
captured idle machines. Sustained production animation remains unverified.
[Work frame](../../../../../.devshots/graphics-review-dec03/works-processor-install/presented-work.png) ·
[Site frame](../../../../../.devshots/graphics-review-dec03/works-processor-install/presented-site.png).

The three [Works machine lights](systems/works-machine-light-selection.json) now use reusable
rank groups. The renderer preserves the lighting order and equipment status colors without a
per-frame sort or a record for every eligible machine. In 144 matched cases, all three lamps
had identical positions, colors and intensities. The largest case had 95 eligible machines.
At the live producing Sour Ferry claim, all three lights matched again in Work and Site views,
with two lamps following the exact Core and moving Extractor.

- The [station berth backdrop](systems/berth-bay-backdrop.json) uses a lossless WebP in the game.
  The projected retail files and cold request shrink by 525,966 bytes. The 1920×1080 pixels match.
- The [Industrial engine](events/engine-industrial.json) now groups its static trim by material.
  The matched close and oblique views held their appearance with nine draws each, down from
  fourteen. The runtime package is 7,996 bytes smaller and keeps the same three encoded maps,
  10,112 triangles, and drive hooks. In-flight composition savings remain unmeasured.
- The [Works rover](events/works-rover.json) groups compatible shell and boom supports after the
  release UV repair. The package drops from 20 primitives at each detail level to 15 at Work
  zoom and 16 at Site zoom. The rendered atlas and the tread, lamp, hopper, and cutter hooks
  are preserved. The 558,596-byte render payload saves 14,412 bytes. The ordinary producing
  claim matched the exact package and showed the rover drive from the shaft opening to row 4.
- The [slab cockpit](events/cockpit-slab.json) and [twin-ion engine](events/engine-ion-twin.json)
  batch independent trim of the same material after release UV repair. The matched renderer
  views show the same glass, wear, nozzles, and brace. The slab dropped from 27 to 13 scene
  draws and the twin-ion from 17 to 12. They keep all texture payloads, independent hooks,
  and triangles, with 10,436 fewer encoded bytes together.
- The [Meridian overlay](events/var-station-trade-hub-mts-overlay-v01.json) replaces the plain
  Tethys glow panels with freight signs. The exact candidate reached ordinary berth range and
  the lintel lettering and pylon emblems read in the approach frame. The base GLB and eight
  overlay primitives per LOD are unchanged. The overlay is 195,964 bytes smaller after the
  sign map and the four existing surface-map re-encodes.
- Helios and first-dock Jobs arrivals use the station's painted backdrop. The focused check
  skipped four neutral bay and hull requests, one scene compile and one residency batch.
  An opened Ceres Jobs and Shipyard comparison found the old 3D bay drawing behind the
  panels. The updated Continue and dock route opened Jobs on the backdrop with zero berth
  frames. Back drew the live ship and three props in Concourse. Shipyard kept the schematic
  and held the berth frame count steady. A fixed-camera lighting comparison found that aiming
  the existing key and rim across the deck revealed more of the gantry and hull seams. The
  updated rig uses the same lights, shadow setup and material programs.
  [Neutral bay record](events/dock-interior.json) ·
  [Updated route](../../../../../.devshots/graphics-review-dec03/neutral-berth/doors-berth-report.json).
- The [combat flipbooks](systems/combat-flipbooks.json) for fire, shock rings and smoke now use
  453,859 fewer encoded bytes. Every RGBA value and the PNG metadata match the originals. The
  sprite shader keeps frame progress constant across each strip, which removes the visible line
  at a shock frame boundary. The matched overlap held at 52 scene draws and 4,588 triangles.
- [Last Argument](events/last_argument.json) now animates each authored turret and vent pivot
  once. Children inherit the pivot motion. The packaged rig regression measured 2.8 WU of
  port recoil and 0.78 radians of vent rotation, with 63 matrix writes per update instead of 159.
  The post-fix stock Charon Continue showed the full approach silhouette and the Port Battery
  tell. The live firing sample placed the pivot and its child at the same 1.3226 WU displacement.
  The recovery event arrived without a corresponding vent sample in that capture.
- The [liner hull panel debris](events/aftermath-deb-liner-hull-panel-authored-down.json) uses
  the existing structural batch for its damaged bulkhead. The oblique frame shows torn plating
  and conduits on the former plain end. The laid-out exterior stays readable in the close view.
  Four draws and 2,912 LOD0 triangles carry the panel in both versions. The finished package
  adds 13,540 encoded bytes and 127 LOD0 vertices at the material seams. The new 256-pixel
  albedo has one quarter of the texels of the 512-pixel image it replaced.
- All twelve [Works conduit models](events/works-conduit-power-straight.json) retain their
  packaged finishes. Shared cells now fit their mouths to neighbors and terminals when the
  assembly mounts. Blue cargo belts and gold power trays remain distinct along parallel runs.
  The matched 17-part assembly held at 36 draws with 14,286 triangles at Work zoom and 6,842
  at Site zoom. Stock Continue and B then completed the rover approach onto the isolated
  Sour Ferry claim. The opened Work and Site views each showed 18 mounted pieces from nine
  verified packages. The power corner, power cross and cargo cross retain their bench evidence.
  The Core was powered and the cargo run idle. The normal builder retains the straight power
  conduit's intended mapping after encoding.
  [Mine route receipt](../../../../../.devshots/graphics-review-dec03/works-explicit/report.json).
  The producing Sour Ferry layout mounted 31 pieces from all twelve verified packages, with
  moving cargo visible in both camera registers. Fixed-camera comparisons showed that lowering
  the existing silicate relief softens the ridges while keeping cut lines and ore distinct.
  [Producing claim](../../../../../.devshots/graphics-review-dec03/works-producing-claim/diagnostic-report.json).
- The five [Cathedral ledger illustrations](systems/wreck-cathedral-ledger-art.json) use 2,427,115
  fewer encoded bytes. The images preserve their pixels and metadata, and the ledger catalog pins
  the smaller files.
- The [plasma-ring](events/engine-plasma-ring.json) and [Resonator](events/engine-resonator.json)
  use a 512-pixel soot tile on their narrow accents. The plasma-ring package fell from 2,450,832
  to 913,632 bytes and drew seven times in the matched preview. The Resonator package fell from
  2,542,904 to 1,004,356 bytes across both changes and drew six times. Its final hardware and lens
  finish is visible in the [before](../../../../../.devshots/graphics-review-dec02/resonator-final/engine-resonator-before-inspect.png)
  and [after](../../../../../.devshots/graphics-review-dec02/resonator-final/engine-resonator-after-inspect.png)
  views. The modular fit test verifies the part's binding. Current normal Saucer and Warden
  routes select their complete hulls, so the mounted modular Resonator has only isolated evidence.
- Three [ice packages](../../../../../.devshots/graphics-review-dec02/finish-comparison/ice-inspect.jpg)
  now use the same ice-specific albedo and normal at 256 pixels, with distinct rock and shard
  tints. Each dropped two draws and three encoded images. The three packages together save
  507,968 bytes. Source comparison confirmed the retained surface geometry and collision meshes.
- The [crystal packages](../../../../../.devshots/graphics-review-dec02/crystal-final/report.json)
  use separately graded albedos for the rock and the opaque amethyst. Each dropped one draw and
  the three together save 525,744 bytes. Source geometry, transforms and collision data match.
- The [Foundry prisms](systems/foundry-optic-finish.json) now show bands of crystal growth and
  retain their refraction and charge pulse. The matched isolate held at eleven target draws and
  the material dropped clearcoat and iridescence. The recovered ordinary Foundry opening
  bound the new finish to the four live prisms beyond the reveal camera. Steering past the
  gatehouse brought the blue growth bands into view beside the warm deck at 28 WU.
- The [crew hull pass](systems/crew-hull-and-cockpit-materials.json) finished Mothlight's copper
  dishes, Sable Patchwork's salvaged panels, Towline Kit's rescue cradles, and the recessed
  cockpit's smoked glazing. Each ship tier retained its draw count. The cockpit module dropped
  from fourteen draws to six in the matched packaged view. The release payloads match the views
  and the three ship families resolved through their prepared production Adventure encounters.
- Charon's salvage cutters select the [modular Fighter hull](events/hull-fighter.json). Fixing
  the unwritten occlusion channel restored some rail and inset detail. The matched package views
  kept nine draws, and their exact render payload fell from 2,896,048 to 1,486,612 bytes.
- The [modular Miner hull](events/hull-miner.json) used a mostly unwritten occlusion half-atlas.
  The three packed maps now have valid occlusion values in that region. The paint, relief and
  geometry read the same in the matched views. Nine submissions and five map extents carry the
  repaired part, and its render payload fell from 3,038,644 to 1,760,136 bytes. The ordinary
  Pelican, Ironback and Helios mining traffic use their own complete hulls.
- The [Wreck Cathedral](events/wreck-cathedral.json) now ships without the exact zero-area faces
  in its three compiled tiers. Every visible triangle and all 26 maps were preserved. The same
  two Ceres flight views held at seven package draws and submitted 120,441 triangles, down
  from 164,736. The package fell from 5,136,928 to 4,359,736 bytes. The same published package
  drew at the authored 520-WU fit in Cryo, where the cold exterior and open passage read clearly.
- The compiled [Saucer](events/saucer-production-v1.json) and
  [Leviathan](events/leviathan-production-v1.json) keep the same visible faces, materials and
  geometry bounds. The Saucer close tier drops from 60,234 to 33,885 render triangles. The
  Leviathan close tier drops from 53,040 to 44,237. Together they save 399,540 encoded bytes.
  Both matched render views stayed at 16 and 23 draws respectively.
- The [procedural pass](systems/procedural-graphics-review.json) replaced the gas rock shell with
  an opaque mineral finish that keeps the green cue. All ten matched chase and close pairs went
  from two draws to one. Matched Status Lab submissions fell from 45 to 14 with the brazier in
  tow, with the same number of visible wake points.
- Four ionized hulls in the [Status Lab comparison](../../../../../.devshots/graphics-review-dec03/ionized-status-batch/report.json)
  produced the same pixels at both sampled ticks. Packing each hull's three ribbons into one
  mesh lowered the scene from 270 to 254 submissions with the same triangle count. Goo kept
  its gloss, green deposit shape and existing shader after a separate fixed chase-view check.
- The [Works cargo port](events/works-cargo-port.json) has quieter wear on the cradle. The new
  material remains in the same atlas and the matched Work and Site views stay at nine draws.
  The render package is 1,304 bytes smaller. Broad bands from the crown UV layout remain.
  At producing Sour Ferry, the cradle now faces the cutaway camera with its berth and load
  still in view at both registers. A dedicated local berth light (recessed below the rock-face
  plane) and hooded berth fixtures now light the one-cell pocket cleanly (Work port-cell mean
  luminance 68.57 to 102.02) without brightening surrounding rock or taking a machine-light slot.
- The [Rig Workshop kit](systems/rig-workshop-kit.json) uses six individually reviewed reused
  models. The welding drone case now has beveled edges and a steel eye surround. Its model uses
  332 triangles, down from 352, with the same two texture payloads and seven isolated draws.
  The normal Ratchet approach now draws both loan rigs and the bench with their exact current
  packages. The cargo fallback had been taking over their authored appearance requests.
- Three [cooked-rock variants](events/rock-cooked-rock-boulder.json) now have brighter charcoal
  faces and a tighter green fissure glow. Both matched views preserved each model's draws. The
  geometry, image payloads and remaining binary data match the prior packages. [Matched views](../../../../../.devshots/graphics-review-dec03/cooked-rock-palette/capture-report.json).
- The [Plow graphics check](systems/procedural-graphics-review.json) traced the idle cyan marks
  to a cone owned by the Helios environment. The flight frame now has no idle force-sheet draw,
  and pressing 5 restores the player's two prongs and the leading edge through the owned cast.

## LOD review

Use projected screen size and actual submission cost. Ashline Dart's preview stays at eight
draws across its three LODs even though geometry drops. Kestrel's distant mesh drops draws and
its narrow cyan strip weakens even at chase framing. Keep the existing normal-role choices until
visibility and CPU savings justify a change. The prewarm now skips separate LOD1 files for ships
whose runtime role cannot select them. The player Mule's demand set drops a 515,548-byte package
while preserving the playable model and existing cold fallback. See the [geometry and payload
comparison](../../../../../.devshots/graphics-review-dec02/lod-file-cost.json).

Ruckus's existing body tiers drew at the sampled 190, 360 and 715 WU distances. The memorial
uses the authored low-detail body directly. Worker-mode Continue now requests all four Ruckus
GLBs when needed and carries the encounter pose to the renderer. Public scans reached the offer
pose and the memorial response on prepared saves. A prepared Ceres save held two completed
returns. Public scan, Line and flight controls completed the third retrieval and triggered the
125-WU discharge. The opened charge frame showed the horizontal amber perimeter and all three
fuse segments, submitting nine draws. The actual burst crossed above the stock camera frame.
The existing Ceres yard clearance now accounts for the bedrock rung that covered part of the
memorial.
[Ruckus encounter record](systems/ruckus-runtime-review.json).

## Updated Swarm levels

The Cryo liner bow now shows more of its curved seams and worn paint beside the planet. The same
native room and approach comparison kept 60 and 32 stage draws. The bow's five visible primitives
and 4,822 triangles stayed intact, and the runtime file is 3,952 bytes smaller. Adventure Continue
mounted the exact same package at Scar Bazaar. In the 282-WU flight view, the cold-lit cut face
and gold braces read clearly beside the station. An optional closer Adventure approach missed
its capture point. [Liner bow record](events/aftermath-wreck-liner-bow-authored-down.json).

Both Lagrange Rift and Cryo Graveyard launched from the public picker and drew their open-space
stages on integrated Intel graphics. The [level record](systems/swarm-space-levels.json) lists
the exact packages for 11 Lagrange placements, 17 Cryo placements and the shared perimeter kit.
Each stage uses its existing fixed setpiece detail level. The camera views in the mounted stages
cover the authored wrecks, lanes and guides, ice spires, ship-breaker, forge approach and planets.

Cinder Sluice Round 11 loaded the exact pebble, boulder and monolith packages. Live approach
and impact frames show the monolith's rough charcoal facets and the heated fracture marks in
the fight. The player contact was with monolith 34 at 157.82 WU/s closing speed. A later flight
framed the compact faceted boulder as the exact body 36 before the player hit it at 148.02 WU/s.
Round 1 then framed the 36-pixel dark facets and green glint of pebble 31. A separate
pebble in Round 11 took a native non-player impact. The three package records passed.
[Cooked monolith record](events/rock-cooked-rock-monolith.json)
· [Cooked boulder record](events/rock-cooked-rock-boulder.json)
· [Cooked pebble record](events/rock-cooked-rock-pebble.json).

Asteroid Mill's two rotors now submit their forged pieces and glowing wear strips as
instance batches. Public Round 1 showed the mounted crusher pit. The paired native frame
held all 936 rotor triangles and fell from 72 to six rotor submissions. The same dark
steel, tooth shapes and opposite rotation remain visible. The right wheel sits in the
deeper pit shadow. [Mill rotor record](systems/mill-crusher-rotors.json).

Public Foundry Resume reached Iron Maw Round 5 and captured real intake, death and
aftermath. The two warm effects now use the advancing simulation clock for their
24- and 48-tick lifetimes. The last observed strokes arrived 21 and 46 ticks after
death, and the warning layer became hidden during continued play. On the native Pilot
route, the cyan brackets now mark where to throw salvage during the open-jaw cue.
The previous frame put a tiny bracket one aperture radius away. The corrected frame
centers the full bracket within one pixel of the projected mouth.
[Boss record](systems/swarm-law-bosses.json) ·
[Corrected frame](../../../../../.devshots/graphics-review-dec03/iron-maw-public/caliper-fix-02-aperture.png).

Foundry's opening press now has a worn steel bed inside the amber warning strips.
The Round 5 pair replaced the flat bright plate with a surface that matches the
surrounding machinery. Both frames submitted 124 calls and 274,143 triangles. The
bed uses the existing machinery texture and keeps its collision and warning cues.
[Foundry materials record](systems/foundry-prop-materials.json).

Cinder Round 1 now shows the slag hauler's pots against a more legible scorched frame.
The open cradle, rusted pots and broken crown have their own values. The slurry tanks
keep their broad hazard stripes and the conveyor keeps its open bracing and lights.
All three packages reuse six byte-identical KTX2 images from the existing bank per
model, saving 310,268 encoded bytes. The matched stage views used ten submissions
and 56,874 triangles from the authored prop group in both runs. The exact mount receipt
covers two haulers, four tanks and two conveyors. Both claim refineries now use a 54 WU
height cap at this placement. The near refinery reads as a complete framed tank assembly
in stock Round 1, and the matched wider views kept eleven submitted meshes and the bright
slag warning strip. [Refinery placement](events/claim-outpost-refinery.json).
The hauler also reproduced
its updated release bytes from the current source using the normal place builder.
[Comparison sheet](../../../../../.devshots/graphics-review-cinder-plant/native-sheet.jpg) ·
[Native receipt](../../../../../.devshots/graphics-review-cinder-plant/native-comparison.json).

- Cryo's heat zone has a flowing amber centre and a soft outline at the actual 150 WU width.
  The matched camera saw one effect mesh where three drew before. The planet has a textured
  ice surface, and the Cathedral's lit passage remains distinct from the thermal cue.
- Io Reach Wreck now has exposed ribs across the salvaged slate beam ends. The end faces use a
  tile in the existing two 512-pixel maps. The matched picture kept 35 stage draws and one merged
  wreck batch. The GLB fell from 206,572 to 136,180 bytes. The public Cryo launch had all 17
  setpieces and no console, page or request errors. In Adventure, the stationary wreck's new
  position leaves space around the bolthole's rock wall. The prepared view shows the gaps and
  the exact final package. [Wreck record](events/io-reach-wreck.json) ·
  [Public launch](../../../../../.devshots/play-route/graphics-dec02-cryo-fracture-final/report.json).
- Lagrange's debris field uses dark shards with narrow cyan tips, and the shelf uses burnt rock
  and lava terrain from the existing detail tiles. The cold approach chevrons keep their role.
  The singularity now has low-glare steel wedges, plates, and splinters. Both matched views
  kept the 276 triangles in three batches and left the bright cyan guides easy to pick out.
- Both planets shade the atmospheric rim in the body material. The new maps use the previous
  512 × 256 resolution. The planets cull outside the camera, and load a small image instead of
  baking noise in the game. The rounder silhouette uses 76 more visible triangles while the
  separate blended draw is gone. A Cryo round-30 capture showed the ice sphere cutting through
  the fight. Both planet surfaces now peak 60 WU below the flight plane. In the next Crown Check
  frame, the pilot and combat marks remain visible against the ice rim.
- New [room artwork](systems/swarm-arena-art.json) depicts the upgraded levels. The picker and
  loading screen reuse the lossless high-resolution WebP. The original five pairs decoded to
  the same pixels before the two illustrations were replaced. The combined five-image high-res
  picker transfer is 2,389,946 bytes smaller, and 7,675,976 bytes of duplicate PNGs stay out of
  the retail projection.
- The [round-five boss comparison](systems/swarm-law-bosses.json) mounted both role fittings on
  the released Leviathan hull. The Tidal Engine's inset cyan strips leave the armor visible at
  both tested distances and hold at 64 target draws. The Manifold Warden's fluted gunmetal
  housings and narrower center strip keep its coolant tip shapes and pulse at 46 target draws.
  The gameplay packet now carries each actor's fixed fitting through its existing flags column.
  In the recheck both local champions mounted the correct hardware. Later captures showed five
  Corsair Raiders in Lagrange and Forge Regent with its crown in Cryo.
- The course, radio, boss card, capital readout, radar, and off-screen tag take the local name for the
  round-five dreadnought. A stock Lagrange checkpoint frame exposed a lingering “Maw” on the
  edge even after the boss card showed “Tidal Engine.” The tag now reads the name stamped on
  the dressed hull. The rotating champions keep their own names and hulls. In 84 seeded plans,
  only visible names and entrance lines changed. The fixed 47-A replay kept its existing hash.
  The round-five help now describes the intake. The boss plate retains the ship name and
  shows the attack title with its instruction under the health bar, where the instruction can wrap.
- Supply fixtures now stay anchored through the salvage scoop and accept their existing contact
  interaction. A live Lagrange approach showed the Tap's insufficient-Scrap quote and the same
  mounted slurry tank after contact. The focused Swarm-floor test also exercised a funded
  purchase through the mining and physics owners.
- The [Round 28 Warden](events/swarm-warden.json) and its guarded Wasp are both visible in the
  normal combat picture. The teal guard link reads through nearby projectile effects, and the
  96-triangle link ends on the live ally. The current Warden, Anchor and binding downloads match
  the package digests. [Guard-link frame](../../../../../.devshots/graphics-review-dec04/warden-anchor-flight/guard-link-ordinary-flight.png).
- The [Anchor](events/swarm-anchor.json) kept its field centered over 166.2 WU of ordinary
  Foundry movement. The emitter and vanes read clearly. Three field markers are visible in
  the opened fight frame, and the fourth is behind a Foundry structure.
  [Anchor combat frame](../../../../../.devshots/graphics-review-dec04/warden-anchor-flight/anchor-field-ordinary-complete.png).

## Portraits and interface

All 143 current [Arsenal marks](systems/arsenal-art.json) were opened at 24 and 38 pixels.
The SVG exports match the current inline artwork, including the flame-cone mark. The weapon,
field, and equipment silhouettes stay distinct at instrument size. Related upgrade tiers
keep their parent form.

The [interface marks and type review](systems/interface-marks.json) opened the title marks,
velocity shell and four clearance fragments. All five shipped WOFF2 files loaded with their
current CSS, including the Archivo extended characters.

The Bolus now has a calcified-rib token on the Galaxy chart and in its inspector. All 25 chart
sectors have art. The [runtime raster review](systems/raster-runtime-review.json) checked 250
current images, resolved 17 stale observations, and removed 486,358 net bytes from retail by
excluding ten unused authoring images and adding the token.

The People screens now have 47 authored portraits and 64 shipped role portraits. The pass added
24 authored likenesses, including the Concord Docket Officer, Wex and Provost March. Each new
JPEG has a retained source and crop record. Cantor Lise now has her own selectable Depot 3 seat
alongside the Sommelier. Removed a reused lamp shadow that covered faces in the selected view.
Opened six settled People frames across two viewport sizes. The disabled culture branch and the
intentional Kurtz display have separate entries in the [cast record](systems/cast-portrait-review.json).

Reviewed 93 standalone images referenced by the game outside the portrait pools. The
[image ledger](../../../../../.devshots/graphics-review-dec02/raster-review/inventory.json) ties
each source to its file hash and sheet. The planet art has coherent light direction and distinct
silhouettes. The campaign and arena illustrations distinguish events by shape, though several rooms
share amber light. Textured nebulae and gas giants make a quiet background family. The remaining
[UI review](systems/ui-art-remainder.json) includes 91 hull poster assets, 48 holo and instrument
images, and distinct hero and thumbnail art for all 35 Mission Log stations. Forge Outlying Yard
and The Swallowed Rib now have pictures. The skiff escort shows the Quiet's compact Mercenary
Outpost beside Reach Station's larger trade ring. The Outpost hero requests 95,866 bytes on
selection. The command deck symbol sheet belongs to the retired route fixture.
[Skiff escort selection](../../../../../.devshots/graphics-review-dec03/mercenary-outpost-art/current-mission-log.png).

The [cinematic review](systems/cinematic-assets.json) covers all seven selected boot and Codex
movies. The clips preserve distinct silhouettes and focal points across the dock, ring, tow and
optical sequences. The native H.264 files decode at 24 fps with stream metadata ahead of the
first media packet. Both boot movies were rebuilt from the current compositor. Each keeps its
1280 × 720 picture and 24 fps stream. The matches preserve fine rings and outlines. The normal
movie fell from 11.79 MB to 6.97 MB, and the reduced-flash movie fell from 15.83 MB to 10.73 MB.
With the poster, that saves 9,941,401 bytes. Exact source and output hashes passed the asset
check, and all 40 focused playback and ownership tests passed.

## Release readiness

The audited runtime inventory is complete for the current references. The current Drifter
packages preserve the offset outrigger and bronze edges at both detail levels. All four
isolated views used 16 draws. Adventure Continue with an owned Drifter loaded the exact close
package in overhead and stern flight. Its thrust and camera controls worked, and the cockpit HUD
outline matches the current authoring model. [Drifter record](events/drifter-production-v1.json).
The authored Candle Fleet scavenger mounted the exact reduced package at 204 WU in the same
stern scene. [Reduced Drifter record](events/drifter-production-v1-lod1.json).
Prepared encounters, isolated comparisons, and ordinary player
views are identified separately in the records. The [two-door route](../../../../../.devshots/play-route/cx181-foundry-producer-fixed/report.json)
reached Foundry and Adventure flight with working thrust and pause. Both upgraded space stages
also passed public launch and mounted scenery checks.

Whole-bank release sign-off remains open. The prepared Continue cases drew Sable Patchwork,
Towline Kit, and Mothlight in flight with their exact reviewed packages. Mothlight's copper dishes
are clear in flight at 60 metres. Kit's yard berth has 431 metres of physical clearance from Ceres.
The partial frame caught a later cleanup tow near the station. The native pair had no contact
points there. Station readiness now reaches the restored renderer owner and the structural row
that the flight HUD reads. Public Continue from the Ceres cleanup save showed the normal station
label and **Fly to berth**, with the exact refinery model attached. The stock stern camera showed
Kit's blue-green cradle and paired nozzles. The refinery still covered part of the silhouette.
[Crew record](systems/crew-hull-and-cockpit-materials.json).

At Second Measure Shipbreak, a near-yard Continue showed the long plate, crossbeam and keel
installed together in an opened flight frame. Each part submitted five draws. The earlier flight
approach left the plate and crossbeam pending and their spaces visibly empty. The existing
admission triggers now request a mounted section again after a queued cancellation. A focused
test releases and remounts the same section, then reaches its authored body. Earlier retries
stopped at first-picture GPU preparation. With the current opening compile batching, public
Continue followed the chart approach and stock helm controls to a settled overhead frame.
The shell and all three installed sections were ready and drew with their exact packages.
The long plate, crossbeam and keel submitted five draws each. Their detached form was outside
that capture.
The shell, long plate and crossbeam now have current source pins after rebuilding all three
release files byte for byte.
[Section record and assembled view](events/ceres-second-measure-long-plate.json).

The Resonator coating
was checked on the released modular part and in composition tests. The normal piloted hulls
use full-body models. Render submission counts and encoded file sizes give structural cost
evidence. Settled whole-game frame pacing has no matched timing result from this session.

The exact Massline Express Liner package drew at 55 metres on a live express actor in a prepared
Helios flight view. The current Forge rebuild uses six identified panel and machinery maps. The
corrupt keel image belongs to the archived earlier material candidate.
[Liner texture and views](systems/liner-runtime-material-trace.json).

The first Adventure Continue captures restored the intended hulls and then stopped at the
first-picture GPU gate. The floor-mark glow now uses a three-channel color in the fragment shader,
and the multiply shadow declares the premultiplied alpha mode WebGL requires. The next Swarm and
Adventure captures did not reproduce those driver errors.

Foundry now places each pooled shadow from its own model transform. In the opened public Swarm
frame, seventeen bodies cast in seven draws and three visible rock batches had distinct shadow
positions. The two test marks used the stored light field in one draw. A full 512-mark fixture
produced identical shader attributes with zero lamp visits, down from 45,056.
[Floor-mark record](systems/floor-mark-review.json).

The focused release pin, model, HUD, Swarm layout, supply, packet and 47-A replay checks passed.
The wider stock packet file still reports the Helios Prime field count of 88 against 70 expected,
before invoking the packet writer. The floor-mark suite passed all twelve tests after repairing
its scrape, lighting, geometry sharing, opening and timing fixtures. The broad CPU target stays
visible as a diagnostic since the same work gave different wall times on this host. The four
older boss-debut fixture failures also reproduced with the original name modules substituted.
