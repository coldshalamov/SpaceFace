# Read the fight without leaving the target

`fh2-refvid-07-combat-information` · PLAY-INSTRUMENTS · threat-read · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Ownership.** PLAY-INSTRUMENTS owns layout and bound prompts. FX-51 presents accepted changes once. PLAY-SWARM owns the payout. FX-44 owns actual thrust and the trail. A small mouse prompt, an edited damping value or an emitted sound alone does not establish the other paths. Keep controller and touch prompts current. Loot treatments in [11](fh2.refvid.11-loot-readability.md) are separate proposals. Leave pickup radius, repair, payout formulas and popup suppression alone.

**Files:** `src/ui/swarmTeaching.js`, `src/ui/controlPrompts.js`, `src/ui/hud.js`, `src/ui/floatingText.js`, `src/ui/orrery/visorInstruments.js`, `src/ui/orrery/flightCluster.js` **Lane:** screens

**Check in play.** Test a denied reward, a real pickup and a device change mid-grab.

## 08  Information the pilot can read while moving

### Engine, drift and braking

Drive the hot core from actual thrust, the boost collar from actual boost and the trail from travelled world positions. A sideways slide leaves the old line on the old heading. The current exhaust points with the nozzle. That separation teaches momentum. Retain the existing velocity-aware chase and hull bank. A bank approaches the existing 25° visual maximum only on a hard, fast turn. The horizon stays level.

| State | What changes | What stays true |
| --- | --- | --- |
| Idle | Visible hot socket, plume up to 0.08 hull lengths. | The ship may still be drifting. |
| Full ordinary thrust | Plume near 0.55 hull lengths, bright core, saturated ship-specific edge. | Start the plume at each actual thruster. |
| Boost | Over roughly 60 ms, expose a white-hot inner jet and a thinner second colour. About 1.4 hull lengths at full burn. | Use the current effect system's settled length as the calibration point. Do not multiply an existing boost expansion a second time. |
| Boost release | Within roughly 0.2 s the collar loses most of its white peak. The older streak remains visible over about 0.5 s of travel. | Preserve momentum. A fast ship coasting cannot look like active boost. |
| Counter-thrust | Fire the correct short forward or side jets for the actual force. | While the pilot backs up under forward thrust, the wake remains in front until the velocity reverses. |

Audio follows the player, with stereo movement from the machines around them. Keep the initial boost whoosh. On an actual boost-stop event play one falling turbine tail about 180 ms long, beginning near the sustained pitch and falling roughly a fourth. Gate it to the player and suppress it on teardown. If boost starts again, crossfade out the old tail over 35 ms. No extra stop voice on every coasting frame. Preserve the engine bed under gunfire. The result must still communicate a clean hit when the music is off.

Work in `src/render/thruster/ribbon/driveEnvelope.js`, `src/render/thruster/systems/continuousPlume.js`, `src/render/thruster/materials/flowFlipbookMaterial.js`, `src/render/thruster/hullBanking.js` and `src/audio/audioSystem.js`. Reuse the existing continuous boost state. No binary material swap, extra trail generator or duplicate banking system.

### What goes where

Keep the current flight instruments and the recent improvements to speed, contacts and prompts. Delete the gun heat row, its empty outline, warning sounds, tooltips and recovery callouts. Let hull and shield use the released vertical space. Leave the speed number and existing Line tension in place. A visible check with the heat value forced to zero does not count as removing the instrument.

- **At the sight** use the open aim marks and momentary hit confirmation in §04. In chase, the real intercept can be off-centre. A second permanent crosshair at screen centre would lie.
- **At a hostile** keep the current target, the immediate threat and any target physically attached to the Line readable. Collapse other distant labels to directional marks. If several contacts share a 12° edge arc, keep the selected one first, then the nearest immediate threat. Show a small count for the rest. Preserve the actual escape side.
- **On the ship** show a taut Line's pull direction and an overstress warning on the Line itself. When attached, identify the other end once. The colour alone cannot convey a dangerous load. Change the spacing of the cable ticks as tension rises.
- **In the power row** keep the icon and binding legible. During cooldown leave a dark silhouette and restore the colour bottom to top. Asking for an unavailable power briefly shows its remaining value under that icon for 0.8 s. This affects powers only.
- **At the edge of the flight path** give one warning with the highest immediate consequence. An imminent train or wall takes precedence over a tutorial, then a dangerous cable, then an objective, then a lesson. Keep a suppressed lesson eligible until it has actually been performed. No new banner covers the aiming gap.
- **At a chip** show a small outlined value without a plus sign on the nearest uncollected chip under the sight, or on the chip being pulled in. On confirmed pickup show the actual credited amount with a plus sign near the ship, 28 px up and 32 px to the clear side, rising another 16 px over 0.55 s. Merge pickups within 0.15 s by adding committed amounts. One end-of-round sweep gets one combined receipt at the wallet. No second float for each swept chip.

A Wasp's death can increase a kill counter while the wallet remains at zero. If the pilot earned a chip, make the gap explainable by the visible object. An uncredited environmental death cannot display an invented reward. A stolen chip follows the thief and cannot simultaneously be paid to the pilot. Use the existing room-kill multiplier and the amount already calculated by the reward owner.

### Teach a throw in the act of throwing

| Live condition | Keyboard and mouse copy | Other devices |
| --- | --- | --- |
| Relevant enemy visible, first lesson eligible | Right-drag around enemies | Show the bound Telekinesis action. On the default pad use LB + X. On touch use the existing ability button. |
| Drawing a box | Release to grab | Skip this state on devices that place the box immediately. |
| At least one eligible body held | Left-drag to aim | Pad shows “Aim, then RT to throw.” Touch shows “Drag Fire to aim.” |
| Direction dragged | Release to throw | Touch shows “Lift to throw.” Pad retains its actual press-to-throw wording. |
| Empty selection | Box a ship or rock | Return to the first prompt after 0.8 s. Do not mark it learned. |
| Confirmed cast with a body thrown | Remove the lesson | Retire through the existing mechanic-used state for this session. |

Show only the current line during play, with the full explanation available in help. Use live device bindings. Keep input hints out of the central 40% of the picture. Hide the inactive invitation after 3 seconds of uninterrupted gunfire and offer it once more on the next relevant lull. The player may finish the encounter with the gun. Never freeze progress over an ignored lesson.

**Source route.** `src/ui/orrery/hudAdapter.js`, `flightCluster.js`, `visorInstruments.js` and the current HUD skin. `src/ui/survivalHud.js` handles `run:awarded`. `src/systems/survivalRewards.js` settles chips. `src/ui/swarmHudLayer.js` draws the wallet. `src/ui/swarmTeaching.js`, `src/ui/controlPrompts.js` and `src/systems/telekinesis.js` expose the real selection and cast stages. Keep the existing prompt and award owners.
