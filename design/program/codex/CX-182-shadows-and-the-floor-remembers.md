# CX-182: Every body touches the floor, and the floor remembers. Laid shadows and lasting marks, in two draws

Chunk: H/B · Wave 2 · Director's cut · 2026-12-02 · Track B (order: `PRIORITIES.md`) · Conflicts: CX-181 and CX-001
stage 1 share `src/render/arenaSets/foundrySet.js`; this plan lands after CX-181

Owners: `src/render/vfx/kit/shipMarkers.js` (the shipped pad under every ship; it becomes the shadow), a new
`src/render/floorMarks.js` (the one owner of lasting marks on a deck), `src/render/feel.js` (emits the events),
`src/render/contactShadowReceivers.js` and the contact-shadow pool in `renderer.js` (retired on a deck).

## What exists today (read from the code, 2026-12-02)

| Thing | Where | State on the owner's laptop, Balanced |
|---|---|---|
| A dark contrast pool under every ship | `src/render/vfx/kit/shipMarkers.js`, driven from `vfx.js` (about 11866-11894) | **On.** One instanced quad per live ship, half-size radius × 1.9, alpha 0.45 for the player. It is drawn at `view.position.y - 1.5`: on the play plane, about 22 WU **above** the floor, directly under the hull |
| A pooled contact shadow | `renderer.js` (`attachContactShadow`, `syncContactShadowPool`), `contactShadowReceivers.js` | **Draws nothing in the Foundry.** It needs the `floorGravity` flag (off) or a declared receiver (the Foundry declares none) |
| A real shadow map | `_ensureKeyLightShadows` in `renderer.js` | **Off** on Balanced, by a migration. Stays off |
| Rocks, wrecks, pickups | | **Nothing under them at all** |
| Marks on the floor | `FOUNDRY_LEVEL_SCORCH` and the floor paint in `foundryLevelArchitecture.js` | Authored and static. Nothing is stamped at run time (the sim says so: `collisionConsequences.js`, about line 868) |
| Marks on hulls | `HullScorchPool` in `src/render/weapons/contactMarks.js` | Shipped. Not this plan |

## What is weak, and why
The shipped pad is not a failed shadow. Its own header says what it is for: a soft dark pool under every hull that
"separates its silhouette from what is behind it". It does that job, and that job must survive. But it sits on the
play plane directly under the hull, so the tilted camera sees it exactly behind the ship. Nothing lies **on the
floor, offset from the body**, and that offset is the whole read of "this thing is in the air above a floor".
Rocks and wrecks have nothing at all, so they read as stickers. And the floor at the end of a round is the same
floor as at the start: nothing that happened left a trace.

## Step 0: add a floor shadow from the shipped pool (do this first; it is small and it may be most of the win)
**What must survive:** the contrast pool under each hull, unchanged. Measure it before and after: over the hearth's
light pool, the luminance step between a Wasp's hull and the pixels just outside it must not fall.
1. Photograph the start pocket and a round-3 fight from the play camera. Keep the frames.
2. In an arena with a deck, each ship gets a **second** quad from the same instanced draw (the capacity of 900
   covers two per body): at the floor's height (`FOUNDRY_FLOOR_TOP_Y` + 0.5), pushed away from the nearest lamp by
   `height × 0.6`, alpha 0.35, the same soft falloff. The first quad stays exactly where it is.
3. Rocks, wrecks and pickups larger than 3 WU get the floor quad too (they have no contrast pool and need none).
4. Remove the Foundry's calls into the contact-shadow pool, which draw nothing there. One system (CX-081).
5. Photograph the same two frames. Lay them beside the first pair.

If the after pair is clearly better, it lands by itself. Part 1 then replaces the floor quad's round blob with the
body's outline, judged the same way: a third pair of frames, and it lands only if the outline is clearly better than
the blob.

## Part 1: laid shadows

The floor is a plane and the camera never yaws, so a true outline shadow is cheap: draw the body's own geometry a
second time, flattened onto the floor and pushed away from the light.

| Decision | Value |
|---|---|
| What gets one | every ship, rock, wreck, chunk larger than 3 WU, container, pickup. Not particles |
| Shape | the body's own mesh, flattened to the floor height (`FOUNDRY_FLOOR_TOP_Y`), sheared away from the light |
| Light direction | read from CX-181's light-direction field at the body's position (until CX-181 lands: away from the nearest of the set's 11 light spots). In space arenas with a deck, the key light's direction |
| Length | hover height × (1.2 near a flood, up to 6 near a low fire source), capped at 3× the body's length |
| Darkness | 55% at the body, fading to 0 at the tip. Multiplied by the lamp's strength there, so a body in a dark aisle has almost none |
| Edge | soft by 2 WU near the body, 8 WU at the tip (fade in the fragment stage; no extra pass) |
| Colour | multiply toward `#05070a`. Never pure black, never grey fog |
| Draws | one extra instanced draw per body kind, sharing that kind's transforms. Drawn after the floor, before bodies, depth test on, depth write off |
| Tumble | the shadow follows the real rotation, so a tumbling Wasp's shadow flickers long and short. That is the read of "end over end" from above |
| A thrown body | its shadow stretches with speed by up to +40% along the velocity. Fast things look fast on the ground |

No shadow map on the Balanced setting. High may add one for shadows on walls; the laid shadow stays.

## Part 2: the floor remembers

One instanced batch of **512 marks**, one draw, alive for the whole run. When full, the oldest mark fades over 2 s
and is reused. Marks are flat quads on the floor that darken or tint what is under them; they receive the stored
light like the floor does.

| Mark | Made when | Size | Look | Life |
|---|---|---|---|---|
| **Scorch** | any explosion, a body's death | blast radius × 0.8 | a dark irregular star, brown-black centre, one of 6 shapes, random turn | the run |
| **Scrape** | a body moves faster than 60 WU/s while tumbling or while towed within 20 WU of the floor's obstacles, and whenever a thrown body leaves the Line | 8 WU wide, a segment per 40 WU travelled | a bright bare-metal line (steel shows through), long and straight | the run |
| **Dent** | a `crushing` blow (`masslineImpacts.js`: closing speed ≥ 95 WU/s) against the floor, a machine's foot or a wall's foot | 20-50 WU by momentum | a dark dish with one bright edge | the run |
| **Glow trail** | the towed body while the Line's load is 0.55 or more (the point where the Line turns amber) | 10 WU wide along the arc | orange-white fading to dull red | 1.2 s, then becomes a faint scrape |
| **Slag splash** | a room kill by fire | 60 WU | an orange glowing splash cooling to black over 4 s | the run, as a black stain |
| **Press print** | a live press or the crusher kills something (CX-181 §2) | the throat's rectangle | a flat dark rectangle with a bright rim, 2 s of glow | the run |

Rules:
- Marks never tell a lie: each comes from a real sim event at the event's position. No decoration marks.
- A mark never makes the floor brighter than a lamp pool, except the first 4 s of slag and glow.
- Marks are saved in no file and do not enter the sim.

## Build
1. `floorMarks.js`: a fixed instanced buffer (512), a ring index, `add(kind, x, z, size, angle, heat)`. No allocation
   after init. Six shapes per kind in one small atlas baked from code at load (no new art files).
2. Shadows: step 0 first. Then, for the outline, add the second draw to each instanced kind from CX-001 stage 2. Until stage 2 lands for a kind, give that
   kind's scene objects a shared flattened clone so the look does not wait for the frame work.
3. Wire the events from the existing owners: deaths and blasts (the combat bus), throws and loads (the Line), tumble
   (`src/systems/tumbleStates.js`), machine kills (`_crushBody` in `survivalArena.js`, the freight line).
4. Frames: the start pocket before round 1 and after round 5 from the same camera; a tumbling Wasp over 8 frames; a
   loaded swing over 8 frames.

## Targets
| Target | Measure |
|---|---|
| Every body in a round-3 frame has a visible shadow that points away from the nearest lamp | the frame, opened |
| Before round 1 and after round 5 are different floors at a glance | the two frames, side by side |
| Shadows and marks together cost ≤ 0.3 ms main thread and ≤ 1.0 ms on the chip | CX-001's ledger |
| No allocation per frame | the existing allocation check on the render path |
| 512 marks, reuse works, nothing pops | a unit test on the ring, and a 10-minute bot run filmstrip |

## Don'ts
- The blob on the floor is step 0, not the finish. The outline replaces it only on evidence.
- No marks on walls or bodies in this plan.
- Never a full-screen pass for either part.

## How this was chosen
- **Diverge:** (A) a shadow map; (B) blob discs; (C) the body's outline laid on the floor; (D) no shadows, a rim light
  instead; (E) baked ambient darkening only.
- **Chosen:** C, because the floor is a plane and the camera never yaws, so it is exact and costs one draw per kind.
- **Anchor:** *Hades.* By the end of a chamber the floor is covered in what happened there, and you read the fight
  you just had off the ground. We do it with steel instead of blood.
