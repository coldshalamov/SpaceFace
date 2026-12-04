# T4 first-four-round visual packet A

## Result

Native Windows/T4 capture produced a 12-frame visual filmstrip for each of Foundry rounds 1-4 at 1280x720 through Chrome ANGLE/D3D11. The player-facing read is consistent across the packet: the opening ship, threat count, purse, power row, minimap, machine geometry, combat tracers, explosions, latch/throw labels, and round banners remain visible; I did not observe camera loss, a missing ship, unreadable HUD text, or persistent HUD/world overlap in the sampled frames.

This is a visual sample, not input proof and not a continuous natural first-four-round campaign run. The rounds were entered with the dev-only `?swarmRound=N` jump and `simLane=main`, and the ordinary pilot bot used injected lane input events rather than OS keyboard/mouse. Round 4 does show the press mouth during the warning/surge interval, but this packet does not prove a press kill; the two `combat:crushed` receipts in this run occurred before the 16.5 s warning window.

- Measured source: `5166efdad9e42108b4fe2beac586065e6c43518d`
- Renderer in every round: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- Viewport: 1280x720
- Persona/input: `rigger:ordinary` bot, injected lane events
- Raw evidence: [t4-first-four-rounds-a.zip](https://app.devin.ai/attachments/00ec935a-6d10-4ae3-8074-9d91657ca060/t4-first-four-rounds-a.zip)

## Frame sentences

### Round 1 — Doors Open

| frame | visual sentence |
|---|---|
| `r1-01-t0.png` | The round opens on an empty striped apron with “Doors Open 10” overhead, no hostiles yet, and a clear ship/HUD read. |
| `r1-02-t1.png` | Three attackers arrive as the ship accelerates beside cover while the wave warning and purse remain readable. |
| `r1-03-t2.png` | The first pack crosses the striped lane with tracer fire visible against the arena floor. |
| `r1-04-t3.png` | The ship swings around the central cover with one close pursuer and no camera loss. |
| `r1-05-t4.png` | Projectile streaks and warning text share the frame without obscuring the ship silhouette. |
| `r1-06-t5.png` | The attacking line fans around cover while the minimap and power row stay readable. |
| `r1-07-t6.png` | Reinforcements raise the live hostile count to nine and a close-range latch label appears at the ship. |
| `r1-08-t7.png` | The fight compresses near cover with the first two credits in the purse and bright tracer motion still legible. |
| `r1-09-t8.png` | A “THROWN” receipt appears as the massline projectile leaves a visible curved trail through the pack. |
| `r1-10-t9.png` | The “DOUBLE” banner lands while live hostiles fall to seven and the player remains framed near the lane edge. |
| `r1-11-t10.png` | The “TRIPLE” banner and denser projectile effects remain readable without hiding the hull/shield panel. |
| `r1-12-t11.png` | Six hostiles remain in pursuit with the purse at 76 and the doors counter, minimap, and power row still unobstructed. |

### Round 2 — Second Helpings

| frame | visual sentence |
|---|---|
| `r2-01-t0.png` | Round 2 opens crowded: ten hostiles are already visible among blocks as “Second Helpings 10” displays. |
| `r2-02-t2.png` | The ship accelerates through the central lane while attackers fan out around the pale cover pieces. |
| `r2-03-t4.png` | A latch/explosion near the upper machinery produces a bright orange fireball without swallowing the ship read. |
| `r2-04-t6.png` | The “CHAIN 12 — STAR” blast fills the left-center with debris and sparks while the hostile count drops to seven. |
| `r2-05-t8.png` | A “DOUBLE” banner appears over continuing fire and tracer motion, with the purse at 614. |
| `r2-06-t10.png` | The player runs behind pale cover while the remaining attackers regroup around smoke and ember trails. |
| `r2-07-t12.png` | Contact near cover creates a dense spark fan, and the minimap red-contact cluster stays readable. |
| `r2-08-t16.png` | Deep arena shadow darkens the center of the frame, but the ship, projectiles, HUD, and minimap remain discernible. |
| `r2-09-t20.png` | A purple well effect, white tracer lines, and enemy motion overlap near cover without persistent HUD collision. |
| `r2-10-t25.png` | The “SWARM WIPE” banner appears while four hostiles remain and heavy combat effects stay legible. |
| `r2-11-t30.png` | The wipe banner persists transiently over continued explosion trails but does not hide the bottom HUD. |
| `r2-12-t35.png` | Smoke, embers, and purple field effects remain after the chain while the four-hostile count and HUD stay readable. |

### Round 3 — Hot Potato

| frame | visual sentence |
|---|---|
| `r3-01-t0.png` | Round 3 opens with “Hot Potato 19/20” and a “CROSSFIRE” warning as ten hostiles converge around the gatehouse approach. |
| `r3-02-t2.png` | Attackers close from multiple lanes while the warning text and the player ship remain visually separated. |
| `r3-03-t4.png` | A close latch and sparks appear near the upper gatehouse without losing the player silhouette. |
| `r3-04-t6.png` | A “TRIPLE” chain, purple well effect, and debris field overlap near the gatehouse while the purse reaches 146. |
| `r3-05-t8.png` | The “CROSSFIRE” warning returns as long tracer lines cross the gatehouse lane. |
| `r3-06-t10.png` | The ship crosses the broad gatehouse frontage with attackers and smoke visible behind it. |
| `r3-07-t12.png` | The ship slows near the gatehouse face while the arena log and bottom HUD remain readable. |
| `r3-08-t16.png` | A “QUAD” banner lands as explosion light and hostile tracers fill the right side of the gatehouse approach. |
| `r3-09-t20.png` | Combat compresses around the roof/frontage with smoke trails, but the ship remains framed. |
| `r3-10-t25.png` | The player crosses the central roof lane as the live hostile count thins to six. |
| `r3-11-t30.png` | The “SWARM WIPE” banner appears with two hostiles remaining and residual smoke still visible. |
| `r3-12-t35.png` | The aftermath keeps two visible pursuers, ember fields, the minimap, and the bottom HUD in the same readable frame. |

### Round 4 — Mind the Gap / press mouth

| frame | visual sentence |
|---|---|
| `r4-01-t0.png` | Round 4 opens beside the press housing with “Mind the Gap 24” overhead and eleven hostiles entering the lane. |
| `r4-02-t2.png` | The swarm closes around the ship near the press mouth and striped walkway without obscuring the machine silhouette. |
| `r4-03-t4.png` | A latch line reaches across the right-side machinery while the player remains visible beside cover. |
| `r4-04-t8.png` | A “CHAIN 12 — STAR” blast erupts near the press mouth with sparks and tracer fire concentrated around the machine. |
| `r4-05-t12.png` | The ship is bracketed beside the press machinery under a “PILE-UP” label while hull/shield warning coloring remains readable. |
| `r4-06-t15.png` | Close machinery combat fills the press approach with impact flashes, tracers, and the first green field/blast circle. |
| `r4-07-t16p5.png` | At the warning-window edge the press mouth, ship, attackers, and machine fire are all still visible in one crowded frame. |
| `r4-08-t17p5.png` | During surge approach the ship sits at the press edge with green blast/field coloring and orange machine fire behind it. |
| `r4-09-t18.png` | In the surge window the press mouth and ship silhouette remain readable despite overlapping combat effects. |
| `r4-10-t18p5.png` | Late surge keeps the green field/blast circle and machine fire prominent without hiding the player ship. |
| `r4-11-t19.png` | Immediately after the surge the ship pulls away from the press while the purse increments and combat text remains legible. |
| `r4-12-t21.png` | The aftermath keeps thirteen hostiles, the press housing, striped approach, minimap, and bottom HUD visible together. |

## Quantitative/event observations

| round | sampled hostile counts | key receipts in this capture |
|---|---:|---|
| 1 | 0 -> 3 -> 9 -> 6 | one `massline:throw` at sim 6.383 |
| 2 | 10 -> 7 -> 4 | `fields:deployed` well at sim 37.633 and 52.967; `combat:crushed` at sim 45.017 |
| 3 | 10/11 -> 6 -> 2 | `combat:crushed` at sim 22.683; `fields:deployed` well at sim 33.433 |
| 4 | 11/12/13 throughout | one `massline:throw` at sim 42.500; `combat:crushed` at sim 48.533 and 50.249, before the sampled press window |

The visual schedules were wall/sim-time sampled and some later Round 2/3 shots were closer together than their nominal labels because the live simulation advanced quickly during screenshot capture; exact elapsed state is recorded in `first-four-rounds-report.json` in the archive.

## Round-clear scrap context

The separate ordinary credited round-clear inspection already reported in [PR #1188](https://github.com/coldshalamov/SpaceFace/pull/1188) remains the scrap-flight evidence for this packet: five main round-clear ghosts were created, all five emitted arrival cues at the player position, the purse stayed fixed during the visual flight after sweep settlement, and the later one-chip cleanup ghost froze when draft stopped the world clock. No new contradiction appeared in this visual packet.

## Defects and caveats

- No visual camera-loss, missing-ship, persistent HUD-overlap, or unreadable-minimap defect was observed in these 48 sampled frames.
- Round 4’s press mouth and warning/surge interval are visible, but this capture is not proof of a correct machine kill or bounty; use the dedicated press-input evidence for that claim.
- Each round produced one generic resource 404 browser console error; the resource target was not identified and no missing visual element could be attributed to it from the frames.
- Authored round jumps plus `simLane=main` do not measure ordinary continuous round progression or the default worker lane.
- Bot input is device-level lane injection, so the latch/throw/well labels are visual/gameplay evidence but not trusted-input proof.
