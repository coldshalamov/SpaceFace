# SpaceFace VFX authoring guide

A player should see what moved, what moved it and what resisted. Let torn metal, vapour and stone behave like matter. Reserve the brightest mechanical patterns for intent, live machinery and impossible forces. A small contact on the right face can tell more of the story than a flash over the whole fight.

## Start at the event

1. Follow the input or world action to the system that accepts it. Identify the source, the receiver and its current life, world-space contact, axis and consequence. Preserve packet identifiers. A preview is allowed to predict aim. Contact requires a result.
2. Begin in [vfxProfiles.js](../../src/data/vfxProfiles.js). Use `weaponIdentity` for a weapon, `powerIdentity` for a power or alias. Reuse the delivery, picture, voice and state beats already defined there. Power picture fields vary by implementation. Pull and Shove are drawn by the pointer's swarm: [friendPull.js](../../src/render/friendPull.js) and [friendShove.js](../../src/render/friendShove.js) are their shape and timing, `targetReticle.js` tells them who the force has, `livingPointer.js` draws them in the body's own buffer. Other powers retain specialised renderers. A new table row alone cannot produce a picture.
3. Choose the physical family and the verb. Write down what is visible at anticipation, ignition, sustain, contact, release and decay. Omit beats the action lacks. A miss can have an entire source lifecycle. A rejected command can have a refusal cue and no discharge.
4. Connect the event once in [vfx.js](../../src/render/vfx.js) or its existing specialised subscriber. Check the worker projection in `src/sim/runtime/simEventBridge.js`. Send bounded plain data without live entity references. Keep presentation caches out of saves and never consume simulation RNG.
5. Use the displayed pose for attachments, the recorded world point for detached matter, and convert to the floating origin once. Retire a binding when the occupant generation changes. Let detached matter inherit the relevant velocity. Stop new births at release, cool existing matter and return leased lights.

## Physical vocabulary

| Family | Silhouette and movement | What remains |
|---|---|---|
| Kinetic | A short compression along the normal, tangential spall at a graze | Spinning chips and a local scar |
| Combustion | A bright ignition opens into rolling lobes with dark cavities | Expanding gas, fading embers |
| Fracture | Mineral seams split, ice shears into blades, armour curls | Lit fragments carrying body motion |
| Propulsion | A tight socket throat feeds widening plasma, manoeuvring jets point along their nozzles | A wake along the flown path |
| Coherent energy | A narrow core transports packets into a hard work face | Hot cut and cooling seam |
| Electricity and induction | Forks join actual conductors and flicker at junctions | A fading overloaded junction |
| Gravity and space | Unequal curved paths converge around a refracting throat or diverge at a pressure front | Collapsing light and transported matter |
| Telekinesis and constraint | The pointer's arms run round the box and close a hand on each body inside | The arms trail the thrown body, then swim home |
| Massline and tension | A bite at both sockets, a travelling load, a taut swing | The freed body keeps moving as the cable unloads |
| Shields | Local indentation and a travelling surface wave | Stress cracks close as charge returns |
| Chemistry and biology | Adhesion, spreading fronts, pulsing tissue and venting | Residue on the affected surface |
| Time, phase and stealth | Offset hull edges, separated poses, interrupted silhouettes | Edges resolve back into one hull |
| Industry and service | Tool engagement, visible work along a cut or transfer path | A freed plate, filled hold or restored system |
| Environment | Wind, grit and machinery emissions follow the local source | Drifting matter with regional character |
| Information and interface | Escapement steps and travelling light show focus, commitment and readiness | A stable, legible state and immediate control |

Read the picture in this order. Preserve danger and player decisions first, then the force boundary and actual contact, then the source and aftermath. Spend spare coverage on fine sparks, smoke and residue. A shield that absorbs a shot gets the contact. Reserve hull spall for damage that reaches the hull. Keep a bomb's arming beat on its host during a swing and let collision and shield receipts own later results.

## Shared owners

| Stage | Live owner | What it owns |
|---|---|---|
| Receipts | `src/core/eventBus.js`, registered systems | What happened, both actors, contact axis, measured consequence |
| Family vocabulary | `src/render/forceLanguage/catalog.js`, `src/render/vfx/livingVfxCatalog.js` | Force family, verb, material and silhouette vocabulary |
| Shared event carrier | `src/render/vfx/runtime/eventGeometry.js`, `eventMaterial.glsl.js` | Shared topology for transient folds and pressure. Rupture uses its own branch deformation on this geometry |
| Field picture compiler | `src/render/vfx/runtime/forceRecipe.js` | Turns deployed-field descriptors into local layered bands with a quiet measured perimeter |
| Surface pool | `src/render/forceLanguage/sweptSurfaceBatch.js` | One instanced folded-surface draw for fields, muzzle/contact matter and action answers |
| Field presentation outside the kit | `src/render/forceLanguage/fieldForcePresentation.js` | Shared field surfaces and aura parcels. Check kit ownership before admitting another surface |
| Carried energy | `src/render/weapons/energyBoltPool.js`, `ribbonPool.js`, `projectileGeometries.js` | True 3D bolts, wakes, family cross-sections and analytic transport |
| Beams | `src/render/combat/persistentBeams.js` | Two-layer core/sheath, travelling structure and a work face at the authoritative contact |
| Destruction | `src/render/combat/explosionRupture.js`, `phasedExplosions.js` | Phase timing and surface splits. FragmentBursts supplies opaque debris, fire and smoke use the thermal atlas |
| Impact/contact | `src/render/forceLanguage/weaponDischargePool.js`, `weapons/heavyImpactVfx.js`, `combat/arcadeStructuralFx.js` | Family contact beats, heavy structural consequence, scorch and spall |
| Particle matter | `src/render/vfx/gpuParticlePool.js`, `forceParticleFlow.js` | Bounded debris, sparks, gas/combustion and field parcels; no new particle engine |
| Materials / diagnostics | `src/render/vfx/materialDirector.js`, `materialEnvironment.js` | Combined occupancy, strongest actual contact and one shared contact light |
| Lights | `src/render/vfxColorLightDirector.js`, `src/render/weapons/weaponLights.js` | Six event lights + two weapon lights; presets are the only identity table |
| Post | `src/render/post/postPresentation.js`, `post/spaceRenderGraph.js` (default present) | Selective bloom and tone mapping. VFX must read without it |

## Power kit

[PowerFx](../../src/render/vfx/kit/powerFx.js) orchestrates the kit. `powerPinBomb.js` and `powerPlow.js` compose the shots. `powerPull.js` and `powerShove.js` keep only the light each throws. `forceSheets.js` provides open pressure walls, bowed curtains, cables, vanes, heat shimmer, throats and plumes. Use the sustained prefix for geometry resubmitted while a source lives and GPU-timed transients for detached beats. `sparkField.js` transports streaks, chips and motes. Reuse the spec scratch objects. `powerVisualShared.js` resolves displayed bodies and emits common strokes. The cable and grip have their own owners in `masslinePresentation.js` and `friendGrip.js`; `telekinesisVfx.js` reads the boxes and bodies and greys the scene.

For a moving constraint, start from the actual load. Pin seats its pawls in sequence and strains along the anchor offset. Plow raises the face as cargo gathers. Telekinesis ([friendGrip.js](../../src/render/friendGrip.js)) leans its hands along the predicted velocity change, as far as the body would really go. Massline keeps its own endpoint history and tension travel. Reuse the profile for identity and leave these distinct geometry owners in charge of motion.

## Four worked examples

### Pull

A `fields:deployed` well sends the Pull arm out of the pointer, and `powerPull.js` lights it. The arm ends in a working knot at the live centre. One line goes to each body the force has, nearest first, and fingers close on it. A line with nobody on it feels about inside the true radius. When the field ends the fingers open and swim home. Scene refraction belongs to the weapon presenter.

For a load, follow `fieldStepAccelerator.runForcePass` after impulse acceptance. It reads the kernel's post-coupling, post-clamp contribution rows before scratch storage is reused. The travelling pressure impulse joins the corresponding body's row when sampled together. Swarm brood supplies a world surface because brood serials can overlap entity IDs. `fields:contacts` carries finite batches to `noteContacts` in `targetReticle.js`. Each contribution sets its own direction. Never use frame-to-frame velocity differences, which include thrust and collisions. On release let go of every body and decay the leased light. Test an empty cast, opposing loads and a recycled target.

### Kinetic impact

Resolve the weapon's existing impact grammar with `weaponImpactGrammarFor`. Keep the muzzle and projectile on the authored socket and shot path. At the recorded contact use the incident vector and surface normal to bias a fan of short hot streaks and slower opaque chips. Use the existing structural and scorch owners. A glancing shot carries material sideways. Only a reported exit warrants a second face. Check that a shield absorption leaves no exposed-metal scar.

### Fuel explosion

Start at the destruction material decision in `vfx.js`. Let the rupture and phased explosion owners shape ignition, turbulent expansion and cooling. Give luminous gas a dense, darker interior and let nearby surfaces catch the short light. Fuel gas has no solid plates to throw. A mineral source belongs to mineral spall. `ExplosionRupture` draws only short-lived seam and vent branches. A negative kind selects cold seams. The solid particle pool opens stone and ice across a common fault, inheriting source velocity. Its atlas carries a weathered crust and brighter cleavage planes. The dust field has no intact rock left to occlude it. Only combine both responses when the source supplies both facts. Check the same event over dark space and bright decking with bloom reduced.

### Salvage cut

While the tool is live, `_updateMiningBeam` supplies one cadence to `PowerFx.miningContact`. Use the socket-to-work-face chord and inherit target velocity. The outgoing front takes 130 ms to reach the face. Cutting throws a pair of opposing fans across the chord, repair closes a seam and transfer brings two packets together. Before the miner supplies a local strike, the two draws share one geometry and extend the channel into the depth-tested rock. Keep chips off until the measured point replaces the broad-phase radius. Transform that point with the receiving body as it turns. During shutdown let the conduit drain without starting new contact particles.

Follow `salvage:cutComplete` to `_onSalvageCutComplete`. Resolve the released payload first, the target second and the recorded point last. The plate-release cue belongs there. `salvage:completed` leaves visual collapse to ActionVfx and the legacy handler supplies audio. An interrupted cut must not free a plate visually. Inspect the work face as the wreck turns and verify that one completion produces one collapse.

## Thermal assets and contact materials

- Rebuild the fire and smoke motion data after changing either source sheet. Run `node scripts/fleet/game-lock.mjs run -- python tools/bake-thermal-flow.py` with NumPy and OpenCV installed. The bake reads the original 4 by 4 sheets and writes `assets/fx/sprites/thermal_motion.png`. Commit the baked output with source changes.
- Keep the data texture linear with unpremultiplied alpha. Red and green carry fire displacement, blue and alpha carry smoke. The midpoint estimate is shared by two backtraced colour samples. A value of 128 is neutral and 127 levels cover 0.16 of a tile in either direction. The final frame has no outgoing motion.
- Both sprite and GPU puff materials bind this field through loading. A fire fragment emits light and attenuates the background under dense soot in one pass. Sparks remain additive. Never multiply a warm source by a saturated orange tint twice. Give an elongated jet its aspect at constant projected area.
- Both shield renderers use `SHIELD_FLEX_GLSL` with the four existing world-space hit records. Their lengths carry stress propagation, while their fourth components carry decaying intensity. The shared clock disables radial movement under reduced motion. The interference colour follows the loaded portion of the membrane and leaves clear panes alone.

## Flight pointer and selection

`livingPointer.js` is a swarm of 320 grains in two instanced draws of one material. The body is drawn first, in the room and with depth, so hulls hide it and ropes, shots and warnings cross over it. The marks, the claw, the lead glyph, the hit tick and the eye are drawn last. `friendShape.js` holds the sums with no screen in them: the arms' whorl and its mirror, the springs, the swoop, an arm's trip out and home.

The body has five limbs, a finger, a tail and a crew that wanders along them, so it is whole from round one. Each power the bar is showing (`state.render.powerTiles`, written by `ui/orrery/hudAdapter.js`) lights its own limb with 16 separate specks. At rest the arms curl one way and drift. Anything asked of them pulls them into an exact mirror image about the line to the ship in 50 ms. An accepted power sends its arm off in the same frame, and the arm is home on the frame the tile is ready. The finger rests on what F would take (`lineAcquisition`), and the HUD leaves its own mark off that body (`state.render.friendFinger`). A fresh throw sends the claw first and everything loose after it, round the catch and home in 0.45 s. The tail shows half a hull at the hand and half at the winch with nothing between: only the real Rope is ever a whole line. In third person the body hangs at the depth of what is pointed at, on the eye's own line of sight.

The crew and the finger also do the jobs: the mark under a target, a hand on a caught body, the claw on a towed one, a visit to the hull. A job is a place per slot, and a grain flies to its place and back, so nothing appears or folds. `targetReticle.js` fills the frame record from the game and decides nothing about looks. `selectionSigil.js` says who is marked and how.

The eye is written from the pointer in the same frame and drawn last. Nothing eases it. The mark is a hoop leaning through the hull with the depth test on, so its far side is behind the ship. Only the live latch verdict permits the F, and hail belongs to a responding friendly. Reduced motion puts every grain in its place at once and holds the swarm still; reduced flash lowers its heat. In Adventure it is a plain dot until `systems/pointerBond.js` says it was found.

## Cost, accessibility and inspection

- Share geometry, materials and analytic time. Prewarm through the existing loading path including `createPowerFxPrecompileGroup`. Do not add a private frame loop or allocate lights per effect. Release all resources on teardown. Idle effects should have no animation work.
- Estimate translucent cost from projected area times layers. Reduce overlapping decorative plumes before thinning a danger boundary. Use `ForceSheetField.plumeAreaNear` to account for nearby fire and smoke even after their lights expire. Particle count alone misses the cost of a single screen-filling sheet. Keep the fixed event and weapon light pools and give sustained lights stable keys.
- Let reduced motion remove swirl, secondary travel and camera kick. Keep a stationary directional boundary or grip. Lower peak luminance and repeated pulses for reduced flash. Check silhouette in greyscale. Drive interface work from the UI frame clock, pause hidden views and animate transforms or opacity without moving hit targets.
- Check the live producer through the bridge and inspect onset, hold and termination in motion. Include crowded Swarm, Adventure work, bright Foundry, dark space, overlapping powers and low quality. Hold pause and resume. Look for duplicate contacts, detached auras, lingering lights and new shader compilation.
- Use the [performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md) for the moving retail route. Balanced targets 60 FPS at a 720p world raster and at most 12 ms GPU time. A source capture can show choreography. It cannot establish retail performance.

Run focused checks from the repository root, one machine slot at a time. Substitute your changed paths in the ownership list. Use the capture command only for an authorised gameplay review.

```sh
node scripts/test-kit/own-tree.mjs --own=src/render/vfx/kit/powerPull.js -- node --test --test-concurrency=1 test/field-contact-art.test.mjs test/pro-powers-pull.test.mjs test/pro-powers-shove.test.mjs
node scripts/fleet/game-lock.mjs run -- node scripts/capture-powers-look.mjs --tag=field-review --powers=pull,shove --width=1280 --height=720
```
