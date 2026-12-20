# Frame the ship and compare the same manoeuvre

`fh2-refvid-10-camera-capture` · PLAY-FRAME · starter-flight · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Shared play example for PLAY-FRAME.** See [05](fh2.refvid.05-chase-closer-transition.md) for the rig and input contract. This replaces the separate capture-tool request.

**Files:** `src/systems/racingSteer.js`, `src/render/racingCameraBlend.js`, `src/render/camera.js`, `test/racing-refinement.test.mjs`, `test/racing-render.test.mjs` **Lane:** render

**Check in play.** Switch, reverse, settle and boost beside the same landmark. No new capture tool is required.

## Compare the same flight

Use the existing ordinary Foundry start and the actual bindings. The original recording ran away from the gate. Its motion is useful evidence, but comparing that empty view against a busy gate run would confuse the fight with the camera change.

1. Start overhead. Before steering, locate the two jambs, centre seam and the near rock. Hold fire. Observe the last blocked shot and the first shot through the moving opening.
2. Pick a numbered pillar on the outside of the turn. Turn towards the gate, keep aiming at its inside edge and switch using the player's bound view control. Reverse the switch halfway through. Keep the trigger held. The pillar, shot, bearing and reticle must stay on the same side of the moving sight. Do not force the cursor to the middle.
3. On the next straight, switch fully to chase. Use the same landmark to judge whether the pilot can see the gap above the hull. Boost through, release into a slide, then return to overhead. Look for a lingering boost flame, a chopped trail, a horizon flip, a vanished near wall or steering that changed before the picture.
4. For an input-specific change, use the affected device. Check a held stick during a reversal or a touch on the view control while the other thumb steers. A consumed UI touch cannot fire. A second device cannot inherit a stale held action.

A lead can use one ordinary playthrough or a short clip when requested, under the project game lock. Use the same starting ship, zoom, arena, entry direction and control sequence for a comparison. Do not build a recorder, require a local ignored script, gate another job on a clip or boot for a planning edit. The reference at 12.28–12.91 s is a nearly aligned switch. A half turn has farther to travel.
