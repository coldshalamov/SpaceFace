# Keep aim and markers on the displayed view

`fh2-refvid-05-chase-closer-transition` · TIME-28 · pointer-truth · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Two owners, one displayed pose.** PLAY-FRAME owns rig, blend, saved framing and the manoeuvre in [10](fh2.refvid.10-camera-capture.md). TIME-28 owns input, projections and action identity. The established 74° overhead and manual switch survive. The closer rig and new timing are candidates. The displayed-pose work remains open even if the numbers match. Keep existing race behavior, remapping and reduced motion. No proximity switch or automatic dive.

**Files:** `src/systems/input.js`, `src/ui/flightViewProjection.js`, `src/render/frameView.js`, `test/third-person-controls.test.mjs` **Lane:** render

**Check in play.** Reverse mid-turn while aiming beside a pillar. A held action stays on the intended side.

## 06  One continuous view of the same manoeuvre

**Camera decision.** Retain the 74° tactical angle. At the centre of a simple perspective view the local depth of a horizontal square is about 96% of its width at this angle, compared with 87% at 60°. Perspective still distorts more distant parts of the picture. The slight obliqueness buys a view of wall faces and which side of a machine is open.

### The reference manoeuvre and the harder SpaceFace version

| Element | First version |
| --- | --- |
| Normal overhead | 74° measured down from horizontal. Keep the current world heading, zoom memory and player look-ahead. |
| Normal chase | 45 m behind, 18 above, 21 ahead for the look point. These replace the earlier 60 / 24 / 28 defaults. Retain larger-hull clearance. |
| Speed response | Keep existing 30% maximum setback increase and 22% lift at nominal top speed 460. Scale added lead to 0.045 × speed, capped at 21, to maintain the proportions of the closer rig. |
| Turning | Retain 0.13 s heading follow, up to half the forward drift angle at speed, 0.20 s turn anticipation limited to about 15°. When reversing, follow the nose and keep the horizon stable. |
| Transition | 0.60 s plus 0.32 s multiplied by the initial turn divided by 180°. Aligned 0.60 s, quarter turn 0.76 s, half turn 0.92 s. |
| Framing | At normal speed the Hitch centre finishes near 64% down the picture and the ship occupies roughly 14–16% of width. Keep the aiming gap above it. The larger-hull and obstruction rules take precedence over that estimate. |

The position in the picture matters more than matching a ship of different proportions in the other game. Preserve an unobstructed forward lane. Do not stretch the ship model to reach a screen percentage.

### Instructions for the camera implementer

1. Use the existing camera owner and `stepRacingCameraBlend`. Keep a single changing value from overhead to chase. Select the nearest horizontal arc when movement starts, then track the moving endpoint continuously across the angle wrap. At an exact tie follow the last intentional turn, otherwise choose the positive rotation.
2. Advance the underlying progress at a constant rate over the selected duration. Apply the existing smooth start and finish once. Interpolate the ship's position in the image and reconstruct the camera orbit. A straight movement between two eye positions can cut through the hull.
3. At half progress on an aligned 0.60 s change, the horizon is starting to enter and the craft is still visible. No black frame, camera shake, time slowdown, speed burst, focus blur, roll of the horizon or forced recentering of the pointer. If the view button is pressed again at 0.24 s, run that same progress backward. Do not start a fresh 0.60 s trip.
4. The view command never changes position, velocity, gun timing, target, Line length or thrust inputs. A tethered rock carries on moving. World-space weapons already fired continue down their original paths.
5. Use the final displayed camera pose for the rendered reticle, off-screen bearings, minimap heading, touch projection, controller aim, tether preview and pointer picking. `viewKind` changes immediately. `viewMix` and the actual pose describe the picture. During the return to overhead, use the picture until it finishes. Do not interpolate an already projected input a second time. Preserve the established sign of left/right in each completed view and explicitly check both.
6. A stationary mouse during a camera change keeps its last intentional world aim until real pointer movement exceeds 3 reference pixels, or a new aim action begins. During that hold project the held point so the reticle explains the actual shot. If it falls outside the picture, use an edge cue. At completion keep the held aim until the next actual pointer movement or new aim action. Never snap the gun back solely because the last camera frame arrived. A deliberately moved pointer takes over immediately. An explicit target lock keeps following its target. An actively deflected stick stays screen-relative through the displayed pose.
7. In open air preserve the current roof clearance behaviour. Inside an enclosed volume, sweep a 1.5 m camera ball from the craft's upper rear hardpoint to the requested eye. Stop 1 m before solid contact. Shorten the boom immediately, restore it over 0.22 s after clearance returns. When compressed, preserve the forward aim and keep the eye outside the visible hull. Inside 1.2 hull radii from the centre, dither only the obstructing portion of the player's model. If no exterior eye fits, use the nose socket until clear. Never fade a hazardous beam ahead to make a shot look clear.
8. Reduced motion keeps a level horizon, fixed follow offset, no incidental turn anticipation, speed pullback or decorative shake. Keep deliberate view changes, obstruction avoidance and the ship anchor. Existing personalized camera values survive. Migrate identified old untouched presets, including the prior 60 / 24 / 28 default. Respect an explicit custom-setting marker even if its values happen to match a preset.

**Source route.** `src/systems/racingSteer.js`, `src/ui/screens/settings.js`, `src/render/racingCameraBlend.js`, `src/render/camera.js`, `src/render/cameraGlide.js`, `src/render/foundrySightlineCutaway.js`, `src/systems/input.js`, `src/render/renderer.js` (`screenToWorldDirection`), `src/ui/flightViewProjection.js` and `src/ui/hud.js`. The displayed pose already crosses the simulation boundary. Reuse that channel. No independent camera physics inside the simulation.
