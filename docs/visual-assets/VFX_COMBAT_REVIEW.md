# Reading combat and industrial effects in motion

This review covers local renderer commit `1c251ceb56` and builds on the [seven-game comparison](VFX_QUALITY_REVIEW.md). It keeps the saturated force palette and the blue pilot pointer. It changes the amount of light and secondary debris near the ship, the way a wound cools, and what the machinery does when an operation changes state.

## What holds up at play size

| Situation | Judgment | Evidence and remaining limit |
| --- | --- | --- |
| Pull and Shove crossing at the Kestrel | Strong at the measured overhead scale | The white leading lip and purple seam continue through the turn. The interior thins near the ship where overlapping forces or an approaching shot would obscure its nose. Single distant fields keep their original energy. |
| Several charges detonating together | Improved | Six detonations previously drove thin bright streaks almost to every edge. The new burst keeps each ignition and the physical reach of its pressure front. Closely overlapping charges share light, peripheral flames and fragments. The nearest overlapping explosions share a distortion pulse. |
| Shield and plate damage | Strong close up, mixed wide | A shield hold and break remain separate from hitting metal. The Kestrel took three projected wounds in the close study. The beam left a narrow cut, the plasma made a blistered pool and the cannon left a chipped pit. The disruptor correctly left no lasting scorch. The hull lights can overpower a very small cold scar. |
| Puncture, fire and repair | Improved | In a controlled hit the hull went from 84 to 43 out of 100. The vent now keeps its initial position relative to the moving hull through renewed damage reports. Repair at 0.65 s stopped the supply. The last vapor was gone at 1.58 s. One burn stack leaves a dominant tongue. More fuel lights the other two fixed seats. |
| Cargo capacity, overheating and yield | Strong close up, mixed at maximum distance | A stopped loader closes against a crossbar. Heat recedes down paired seams. Yield begins on the rock. In grayscale the source and shape stay different. At the 330-unit test distance use the instrument warning to read the reason. |
| Two operations at a berth | Improved in a controlled scene | Two ships share a refinery. One supplies a stationary weld while one moves a packet of cargo. Removing the repair event ends its arc without disturbing freight. Ambient events that lack a real counterpart can still appear faint. |
| Interrupted jump | Strong direction cue | The two charged rails draw back to their mounts after a failed jump. Interdiction still presses across the hull. Only a committed departure throws exhaust astern. The failed charge has no arrival. |
| Volumetric gas and post effects | Preserve the material response | A proxy too faint to survive the final alpha test exits before marching. Sorting reuses distances already computed for range. A repeated pose at the same time and camera reuses the instance stream. Quality, camera, origin and new emissions invalidate it. |

## How the effects spend their budget

The power renderer uses the projectile pass that already knows the displayed bolt position. Player, ally, terminal and departing rounds are excluded from the local threat cue. A shot far above the ship cannot open a gap just because its map position overlaps. The effect is local and continuous with proximity. The ship clearance and the field falloff use the same local coordinates as the power shaders.

For 220 ms a neighboring flame core counts once, regardless of how many lobes it has. Scheduled smoke still reserves area. Each subsequent nearby blast retains a center, shoulders, smoke and an outward plating response. The fragment selection preserves the original seed ranges and the host velocity. A distant explosion can spend its full budget in the same frame.

The wound shader uses existing instanced attributes and receiver triangles. No additional decal draw or texture is required. Energy loss is separate from mark retention. A cannon wound cools in 1.1 s, pulse in 1.5 s, a beam cut in 2.2 s and a plasma pool in 3.4 s. Reinforcing the same retained wound reheats it and increases its wear. These are presentation choices. Damage, projectile trajectories, inventory, jump outcomes and save formats are unchanged.

## Measurement

One warmed Chromium WebGL2 context at 960 × 540 on Intel integrated graphics through ANGLE D3D11 alternated baseline and revised power groups. For each picture, ten warm draws preceded six cycles in A B B A order. Each GPU timer query measured four draws, divided by four. The table uses 12 adjacent pairs per workload. The two time columns are independent medians. The percentage is the median of the per-pair changes, so it can differ from the ratio of medians.

| Fixed picture | GPU before | GPU after | Paired change | Faster pairs | Sparks before → after | Transient sheets before → after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pull, Shove and six charges | 12.78 ms | 11.78 ms | −8.13% | 12/12 | 654 → 315 | 83 → 63 |
| Same, reduced flash and motion, bloom off | 11.16 ms | 10.22 ms | −6.95% | 10/12 | 402 → 234 | 59 → 59 |
| Full effects plus four gas volumes | 18.06 ms | 17.40 ms | −3.40% | 9/12 | 654 → 315 | 83 → 63 |
| Same gas load with reduced gas sampling and bloom off | 14.09 ms | 13.00 ms | −7.49% | 11/12 | 654 → 315 | 83 → 63 |
| Pull and Shove alone | 7.06 ms | 6.96 ms | +1.00% | 5/12 | 0 → 0 | 0 → 0 |

The six-charge picture submitted 89,346 → 80,988 scene triangles at the same 73 draws. The combined gas case still exceeded a 16.67 ms frame on this machine before accounting for the rest of gameplay. The two-power case has no reliable speed benefit. Screen-edge and reduced-motion crossing studies showed three distinct hostile heads with more of the hull visible. Projectiles can still cross bright parts of the spiral outside the protected area.

These measurements isolate the power changes. Both arms share the current gas shader, weapon renderer and post pass. Neither arm adds live power lights or a distortion producer. The test redraws the same moment at the tenth 60 Hz step for explosions and the ninth for the two fields. It excludes the game simulation, input, first-use cost, and the cost of creating the bursts. Separate whole-page runs varied substantially with machine load, so they are unsuitable for a causal speed estimate. No gameplay FPS or separate speed gain for gas alone is inferred.

## Verification and limits

* The [focused tests](../../test/vfx-combat-density.test.mjs) exercise the renderer with an incoming shot, sorted gas, overlapping charges, reused scar slots, mining warnings, a renewed vent and two independent work orders. A 33-file focused run passed 379 checks. After adjusting the size of secondary flame lobes and the vent throat, the 109-check follow-up passed. After routing the accessibility motion preference through the same reduced-motion path, 42 targeted checks passed. These runs overlap.
* The fixed 960 × 540 captures used the shipped models and production effect classes in the existing gameplay demo. The reference loaded the original versions of the edited renderer files from `df16c2911a`. The other systems came from the same shared checkout. Close, wide and staged chase angles are camera studies. The vent uses the damage system's actual latch with supplied hit and repair inputs. The berth uses two staged actors and the station renderer. These scenes do not establish a full Adventure mission or a player-perception score.
* The pre-change Swarm check recorded 15 frames across five powers with the HUD and no new program links during those casts. A post-change attempt reached the menu, then timed out on the Swarm control. Its Windows job peaked at 1,230 MiB against a 1,225 MiB allowance. The earlier run peaked at 2,823 MiB. The cause of the timeout remains unconfirmed. A second post-change attempt stopped before boot when available Windows RAM fell to 6,093 MiB and the shared game guard ended the run. Post-change live Swarm, the blue pointer through a busy round and the full Adventure route remain unverified.
* Recheck on another GPU and at actual late-round density before claiming an overall frame-rate improvement. Watch the bright screen edge and the smallest wide-camera warning. The [integration candidate](https://github.com/coldshalamov/SpaceFace/commit/8b3b8a9e582142cd361f3a8fbd2072fa606c2c16) includes the renderer commit. Its [architecture check](https://github.com/coldshalamov/SpaceFace/actions/runs/52462490765) passed. [Gameplay parity](https://github.com/coldshalamov/SpaceFace/actions/runs/52462490568) failed at tick 10 in three Swarm replays and tick 40 in Adventure, with another mismatch after reloading at tick 450. An [earlier candidate](https://github.com/coldshalamov/SpaceFace/actions/runs/52455414995) also had parity failures. No simulation or replay fixture was changed to clear them.

For repeatable manual inspection, run `node scripts/fleet/game-lock.mjs run -- node scripts/capture-powers-look.mjs --width=1280 --height=720` for Swarm. In the [existing game demo](../../scripts/vfx-gameplay-demo.html), compare the full-hold, heat and yield cues at 0.39 s and the two jump outcomes at 1.44, 1.70 and 2.15 s. Use the same seed and view for each pair.
