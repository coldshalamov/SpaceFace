# Bring the No. 4 drive rotor out of Morrowglass

`fh2-refvid-09-lower-machinery-deck` · Later · vertical-underdeck · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Later Adventure design.** Use [08](fh2.refvid.08-vertical-flight-core.md) for motion and contact. Keep the main recorder route possible with the original ship and controls. The proposed dimensions, paint, reward and exit below replace the earlier rough sketch. Use the ivory hand on dark plating throughout. The follow-on locations at the end are ideas only. They neither expand this site nor create assignments.

**Files:** `src/features/derelictExpedition/layout.js`, `src/features/derelictExpedition/site.js`, `src/features/derelictExpedition/runtime.js`, `src/features/derelictExpedition/model.js`, `src/features/derelictExpedition/presentation.js`, `src/features/derelictExpedition/hud.js`, `src/features/derelictExpedition/encounterRuntime.js` **Lane:** life

**Check in play.** Recover by either exit, lose the cargo, and reload across payment. Preserve a single rotor and a single payout.

## 10  Morrowglass, lower machinery deck

**Adventure · Vesta Forge · Blackbox Runs.** The existing wreck and its primary recorder remain playable as they are. Add a lower service wing to the torn side of the freighter. Its cargo is the **No. 4 drive rotor**. No new quest giver or separate instance is required. The item appears in the same world the pilot arrived in.

### A location that survives rotation and different saves

Use the wreck's existing local coordinates and rotation. The default site is at sector-local (1660, −1600), rotated −0.28 radians. Use its persisted origin and rotation when present. For this wing define distance inward `d`, sideways offset `a` and altitude `h`. The mouth centre is wreck-local (−120, −360). Convert with `x = −120 + d` and `z = −360 + a`, then the existing `expeditionPointToWorld`. Altitude stays separate. Positive `a` points towards the original wreck. Height 0 is ordinary flight.

The whole wing sits off the original cargo route. Give the upper outline a physical connection to Morrowglass. Run two narrow support spars along positive a from the room’s outer edge at a = 96 to the nearest underside of the existing hull at d = 342 and 490. Use the actual rotated wreck geometry for the far endpoints. Keep both spars in the roof band from −24 to −20, outside the hatch opening. If a variant lacks a safe attachment at one end, stop that spar 8 m short in a jagged break with dangling wire. Preserve the seeded positions of the existing hundred-metre-scale rooms, their shutter, vent, relay, recorder and core. Build the new wing after the old layout's random draws and give it fixed positions. Keep the safe exterior tow lane at wreck-local Z 260 open. Never rotate a measurement twice.

### Cutaway and construction dimensions

Read every height as an absolute value relative to ordinary flight. The vessel approaches from the left. In the section below the short hanging obstruction comes first. The raised conveyor comes second. The edges of the machinery room create a large vertical exit.

```text
    normal flight  h = 0                                  ↑ out with rotor
                                              ____________|___________
    upper skin    h = −20    _________________/        roof hatch       |
    ceiling       h = −24   |         |   |          |     |           |
                            |         |___|          |     |           |
          approach  ↘       :             ↗──────────→    (04)   pull  |
                    ↘_______:___________↗       _____                  |
    floor         h = −80   |__________________|     |_________________|
    distance d             0        80 112   240   272   320        500
```

| Part | Distance inward d | Sideways a | Height h | How to read it |
| --- | --- | --- | --- | --- |
| Input approach | −260 to 600 | −220 to +160 | −130 to +90 | Enables local depth controls. Keep the active set alive beyond this box for an attached or displaced body. |
| Descent run | −200 to 0 | ±50 | Open sky | Paint on the torn lip shows the dive. No invisible wall at d = −200. |
| Floor | 0 to 500 | Passage ±50, room ±90 | Top −80, bottom −88 | Closed underside. The entrance is the open front face. |
| Upper plating | 0 to 500 | Same inner widths | Bottom −24, top −20 | Solid roof apart from the moving hatch. The opening height at the mouth is 56. |
| Passage walls | 0 to 320 | Inner faces ±50 | −80 through −20 | 6 m thick outwards. No ledges protrude into the stated clear width. |
| Hanging stator | 80 to 112 | Full width | −44 to −24 | First gate. White teeth point down. A broken fan rim hangs above the safe space. |
| Raised conveyor | 240 to 272 | Full width | −80 to −60 | Second gate. White teeth point up. The moving belt is behind a protective grille. |
| Room | 320 to 500 | Inner faces ±90 | Floor −80 to ceiling −24 | End wall at 500 and shoulders at 320 close the extra width. Free interior is 180 × 180. |
| Freight hatch | 350 to 470 | ±60 | −24 to −20 when closed | Two 60 m leaves part sideways into pockets outside the opening. Clear square 120 × 120. |
| Drive rotor | Centre 432 | 0 | −52 | Radius 9, mass 36, 100 hull. Ivory ring with four interrupted copper windings. |
| Clamp A and B | Centres 432 | −17 and +17 | −52 | Each has a 6 m target radius, exposed from the approach. Put the bright stripe on the side facing the entrance. |
| Release handle | Centre 460 | +48 | −50 | An upright yellow pull loop on a 12 m rail extending toward the entrance. |

The entrance, roof, shoulders, end wall and floor must form a closed shell. At the open mouth include only the lip, floor and side structure. Do not accidentally seal the passage with a generic box for the entire wreck. Put the handwritten numeral 4 on both leaves, split down the seam. A scraped maintenance stripe continues from the handprint outside to the first hanging motor. The industrial parts belong to a place somebody used to work in.

### Prove to the builder that the route makes sense

Use an illustrative craft bounded by a 14 m radius, the Hitch's published planar collision radius. This calculation uses a conservative sphere. The true collider and its pitched envelope decide actual clearance. Do not quietly shrink a large ship when it reaches the hatch.

| Cross-section | Allowed height of a 14 m radius centre | Intended line on a clean pass |
| --- | --- | --- |
| Mouth | −66 to −38 | −52 |
| Under the hanging stator | −66 to −58 | −62 |
| Above the conveyor | −46 to −38 | −42 |
| Room centre | −66 to −38 | −52 |

At 60 m/s the 200 m approach gives 3.33 seconds. Descending 52 m with the acceleration and braking in §09 takes about 2.08 seconds. There is room to settle. After allowing a 14 m hull at each end, the clear 128 m between the two obstructions gives 100 m for the 20 m rise. At 60 m/s that is 1.67 seconds. A full climb and stop needs about 1.08 seconds. A pilot who boosts in has less room. Warn from stopping distance, never enforce a secret speed limit.

Give a 9 m rotor actual clearance of its own. A ship crossing a sill does not prove its load has cleared. At the narrow gates, a symmetric 14 m sphere has 4 m clearance top and bottom on the intended line. Give a normal first-pass clearance guide a 2 m margin. For the example guide the underpass band is −64 to −60 and the overpass band is −44 to −40. Touching outside a guide is legal when geometry permits. Collision starts at the physical surface.

A very small craft may find a straighter line. Allow it. If a real hull cannot clear the 36 m narrow section, show the limiting aperture and the craft's measured thickness at the entrance. Keep the main wreck accessible. A pilot in a bulky ship can use a smaller owned hull or work from an already opened hatch. No invisible class restriction.

## 11  Give the wreck a little story the player can finish

### Discovery

Make the handprint large enough to read overhead. Stamp a 32 m ivory palm between d 8 and 40, offset 25 m towards the original wreck. Its four long fingers cross the leading lip and continue inside. A smaller dark print inside the white one has an unpainted ring finger. Repeat the missing ring on the No. 4 rotor. This is the insignia of the maintenance crew who smuggled parts out of the ship.

After the existing Blackbox Runs offer has been accepted, approaching within 450 m of the mouth reveals the maintenance symbol. A scan with a clear path to the torn lip adds “04 · Machinery deck” to the local map and highlights the outline of the opening for 2 seconds. Going in without scanning works. Use one line of radio on the first discovery, “That hand on the bow? Follow the fingertips.” Mark that line heard at the site. No repeat on every fly-by or camera switch.

A loose ribbon inside the exposed edge bows towards the passage. At the first constriction a dragged cable hangs to the safe side. Beyond it, scrape marks rise along the wall. In the room, cable runs painted with four white rings visibly connect the handle to the roof. The player following those details can solve the room without an objective arrow.

### What can be done in what order

| Action | Consequence | Failure or alternate |
| --- | --- | --- |
| Fly into the passage | The service room comes into view through its actual opening. For a first encounter let the architecture teach height without a new enemy spawn. | Reverse out at any time. A pursuer already present can use an appropriate route under §12. |
| Shoot a clamp | Each clamp has 20 effective hull, zero shield and zero armour. Two unmodified Pulse hits, two Autocannon hits or four direct Concussion hits break one. | An actual hit to the housing makes a hollow knock. The housing protects the locked rotor until the final clamp gives way. |
| Pull a clamp | Draw it 6 m along its marked 8 m outward rail to trip the pawl. A 120 unit qualifying impulse along that rail also trips it. A pulled pawl stays out. | Sideways impacts rattle the clamp visibly. Do not count a failed displacement. Either order and mixed methods work. |
| Break the first clamp | One of the two white arcs goes dark and that side of the rotor sags 2 m visually within its cradle. | Save this change. Releasing the same clamp twice earns nothing. |
| Break the second clamp | Unpin the actual rotor. Give it a 2 m/s push towards the entrance, one low bell and two fading clamp sparks. Preserve the real body ID. | No cash at this point. Further hits can damage the free component. A round that broke the clamp cannot damage the rotor again unless it legitimately penetrates. |
| Pull the yellow handle | Move it 10 m towards the mouth on its 12 m rail. The detent latches. A sustained pull through the existing Line or a correctly directed power works. | It works before or after the clamps. Firing at the handle gives a metallic answer and rocks it to show the direction. Keep the closed route viable for a pilot who never touches it. |
| Door starts moving | One 0.35 s toothed warning, then two panels travel 60 m each over 1.5 s with smooth onset and finish. A bright seam widens at the same rate as physical clearance. | Freeze a panel before it crushes an intersecting body. Resume as soon as its swept area is clear. It never closes on a returning pilot. |
| First exit through the hatch | The rotor crosses into sunlight, then the ordinary overhead view shows the missing roof panels. A short radio reply says “Four's clear. That's how they got them out.” | Say it only when the rotor itself clears the roof, in either camera view. An empty ship crossing triggers no cargo line. |

For the assembly, use a stationary cradle until both clamps release. Once detached, the rotor has zero imposed gravity and ordinary weapon, contact and Line forces. A loose rotor shows a hollow copper ring on the local map until destroyed or delivered. A deployed handle moved less than 10 m returns to rest at 4 m/s after release. The clamps return at that rate below their 6 m latch. For clearance the 120 × 120 m hatch has edges at d 350 and 470. Pocket geometry sits outside the moving sweep. Each panel moves at constant distance fraction given by 3t² − 2t³ for normalized elapsed travel t. Pause the fraction itself on obstruction, so no time debt forces a panel through a body.

Place the two clamp rails along negative d, towards the approaching pilot. Label “PULL” along the scratched part. Both clamps sit beside the rotor, outside its radius. Expose the two teeth independently even when lit by the same highlighted assembly. The handle is a separate target with a different silhouette. While the rotor is protected, hits on it spark against the cradle. When it floats free, retract the cradle into the back and extinguish the stripes. No countdown, invulnerable invisible wall or mandatory interaction key.

### Two legitimate recoveries

**The careful way.** Pull away sideways, turn back towards the mouth and let the component come into line behind the ship. On the return, the conveyor comes first. Stay near −42 until the cargo clears it, descend to −62 for the hanging motor, then rise after the rotor is entirely outside. The pilot sees the gap and a second small indicator showing where the load is. The wall scrapes and the mass of the rotor generate the difficulty. There is no special bonus for dragging it through the harder path.

**The clever way.** Pull the yellow handle. Reel the rotor to a manageable distance, position the ship in the centre of the open hatch and rise almost vertically. Centre the rotor in the hole before accelerating sideways. If the pilot shears straight across the roof while the rotor is still below, the Line runs over the rim and the rotor strikes its underside. The pilot can lower, recenter and try again. Opening the hatch has permanently made the wreck easier to enter. That physical change is the reward for noticing the mechanism.

**The unplanned way.** A player can shoot one clamp from the passage, drag the other with the Line, fling the free rotor through an already open hatch with telekinesis and catch it outside. Let this count. The successful action is delivery of a particular part with its history intact. Never require the sequence “enter, attach, exit” or a particular camera button to award it.

### Payment, loss and persistence

Extend the current Morrowglass expedition record with a separate optional service job. Give its cargo a stable key `drive_rotor_04`. Keep the primary recorder, optional reactor core and the original definition of expedition completion intact. The service wing is available on an accepted current or previously completed site. An existing completed record starts with its original rewards settled and the new wing untouched. Never reopen the main progress bar. After the original expedition ends, continue servicing the wing's own live bodies, hatch, return, save and payment while present. The optional job does not keep the old hazards running forever.

Use the current recovery receiver at wreck-local (−470, 180). A freed rotor becomes recovered once its centre is at least 15 m from the original cradle in three dimensions. Deposit the live rotor within 26 m of the receiver centre, total speed at most 10 m/s and the live player within 116 m. Require 2.5 continuous simulated seconds. Reset that dwell on any failed condition, unload or loss of presence. Preserve the receiver's existing maximum sample of 0.25 s. A fast fly-through, detached cargo drifting into the receiver while the pilot is elsewhere or a HUD marker over the receiver cannot deliver it.

| Rotor condition on delivery | Credits, paid once |
| --- | --- |
| Intact | 1,800 |
| 75% | 1,507 |
| 50% | 1,215 |
| 10% | 747 |
| Destroyed | 0. Record the loss. The main expedition continues. |

Use the current recovery formula, round down `1800 × (0.35 + 0.65 × integrity)` with integrity from zero to one. Keep hull as integer hundredths of starting integrity for the new part and calculate the payout with integer arithmetic to avoid an off-by-one at a boundary. A destroyed rotor is lost before payment. Show “Rotor secured · 1,507 credits” only after the existing economy accepts the award. A dropped or cut tow is still a recoverable physical object.

For a gentle scrape below 6 m/s normal impact speed, play the scrape without integrity loss. From 6 to below 15 remove 2 hull. From 15 to below 30 remove 8. At 30 or above remove 20. Apply once on contact onset, re-arm after 0.2 s of separation from that surface. Actual gun and explosion damage follow the normal combat owner. Replace a generic collision-damage call for this body if it would double-count the same impact. Keep pressure changes for existing objects as authored. This optional rotor adds no new pressure increments. The original run clock and mechanical hazards still advance while the main expedition is active.

**Recovery after interruption.** Save the room version, clamp states, latch, panel travel and warning progress, rotor identity and condition, position, velocity, paid or pending award, first-visit lines and the cutaway compartment. Restore live tethers through persistent body identities with their length and current load state, then reacquire any rim contacts from the restored geometry. Never attach to a recycled entity number. Rebuild the rendering from the recovered state.

Keep all bound inputs released after restoration. Rehydrate the same persistent door fraction, supports and bodies before the first playable frame, even if the saved pilot was underneath an opaque roof. A pre-wing save with a pilot or existing cargo inside the proposed slab must win over new scenery. In that exceptional case defer materializing the entire addition until the protected occupants leave its occupied shapes. Preserve the old mission and present the new invitation only when its geometry exists.

An intentional unload suspends the body so it can return. A destroyed or delivered rotor remains gone. A live body inexplicably missing is handled by the existing loss rule, never by spawning a replacement from the cradle. Award identity combines the stable site and cargo key. Restoring between a pending payment and an acknowledgement must settle it at most once. If the player dies, use ordinary Adventure recovery and the existing save boundary. Do not keep a second mission-specific copy of the inventory.

**Implementation anchors.** `src/features/derelictExpedition/site.js`, `layout.js`, `model.js`, `runtime.js`, `choreography.js`, `presentation.js` and `hud.js`. The current model stores planar points, has an explicit cargo list and derives the ending from that list. Extend its versioned data and load path deliberately. Simply appending an undelivered rotor to every existing terminal-condition loop breaks old saves. The existing layout caps its body rows at 40. Use one static compound for the wing shell, two leaves, two clamp targets, the handle and the rotor. Check the actual remaining rows. Give only moving or individually destructible parts separate persistent bodies. If the bound must increase, update generator, validation, runtime and save limits together. Do not silently discard original wreck pieces.

---

**Expansion ideas only.** No current implementation assignment.

## 13  Three places to take the idea next

Build Morrowglass as the first complete example. The following are later designs, deliberately separate from its implementation assignment. Each one gives the pilot a different reason to leave the tactical plane. Reuse the same physical heights, visibility, cargo, navigation and controls. There is no second flight game to load.

### Ceres · The counterweight district

**The discovery.** At the Shipbreaking Yard the player watches loaded freight sleds disappear underneath a ridge of cut hulls and empty sleds come out the other side. A courier above flies the long arc around the ridge. From chase the pilot sees that every third support has two nested openings. One takes a loaded sled, the other is a maintenance street.

**Build the street.** In a new adjacent yard parcel orient local distance along the freight run. Use a 720 m street, ordinary plane 0, broad maintenance centre −54. Reserve a 120 m wide main trench with floor −88 and closed bridge undersides at −24. Put crossings at 120, 340 and 580. Each bridge is 48 m deep. Give the first crossing an observation window and a stationary yellow cabinet so it can be recognised on the way back. The second crossing has a stopped freight lift. The third has a split street that rejoins at 680.

**The choice.** A delivery contract above asks for a 12 m-radius pressure drum to reach the yard scale. Quote the same 850 credit delivery either way. The overhead lane is 1,200 m long and stays accessible to bulky ships. The lower street is shorter and makes the delivery line more demanding. A pilot in a hurry can use the lower street. A pilot with a wide convoy has a reason to stay high. No separate time limit or camera bonus is needed.

**The machine.** The stalled lift at 340 occupies the full central 72 m. Its counterweight hangs in a side pocket 100 m towards the right. Pull it down 28 m and leave it seated in a toothed catch. The deck rises out of the lower lane and a blue pair of split arrows becomes visible on the overhead roof. A gun can break the retaining pin, allowing the weight to drop once gravity is locally applied to that machinery. The lift has one final open state regardless of how it got there.

**The world remembers.** When the first loaded sled can actually traverse the repaired segment, route later local yard traffic through that opening. The former detour visibly loses one stream. Reuse the existing freight's arrival and cargo transfer. Credit the first repair 600 once at arrival. A blocked sled waits or uses its old route. No imaginary throughput, free recurring money or player-only shortcut invisible to traffic. If traffic simulation cannot honour both routes yet, build the actual route choice before offering the repair.

### Vesta · The hollow bell

**The discovery.** A mining scan strikes a metallic asteroid twice. The second return is a lower note, 0.35 s later. The hidden seam is on the upper inner face. Its service cut is 40 m above the ordinary plane. This site teaches climbing. A general “drop down when switching view” rule would actively defeat the discovery.

**Build the object.** Use an irregular 420 m long fragment with an offset 96 m wide opening centred at height +46, bottom +24, top +68. Give it a 200 m clear approach. Inside, the passage opens to a 170 m diameter chamber. A split nickel rib divides a lower pocket at +32 from a broken circular crown at +92. A thin rib of ordinary ore crosses the side window. It is physically removable through the existing mining action.

**The choice.** Break the accessible ore for its normal yield and leave, or follow the second note, climb into the crown and attach the Line to a dense metallic tongue. Swinging it against the rib opens a second way out. Direct mining can accomplish the same opening, with time spent cutting. The tongue itself can then be towed out. Use a finite deposit. Two entrances lead to one stock of metal.

**The detail to remember.** Paint a crooked ring on the interior from actual exposed metal. Its two ends line up only when seen through both apertures. After cutting the window, the pilot can spot the glint from the ordinary overhead route. Persist the missing rib and the extracted stock. If a player cuts the window from outside first, honour it. The sound and silhouette change because the rock is now open.

**What to avoid.** The existing close-up asteroid work is a separate experience. This is a ship-sized physical cavern in Adventure space. Limit the surrounding physics to the portal shell, destructible rib, recoverable tongue and active local fragments. Avoid duplicating ore inventory or scaling the player down to a mining avatar.

### A carrier fight · Cut the lights

**The discovery.** A defending carrier paints three overlapping searchlight fans over a convoy route. From above, the player can see the advancing convoy, its escorts and the sweep pattern. From behind, the three beams lead back to articulated housings fed by a maintenance duct underneath the carrier. A broken row of yellow inspection lamps leads to one open door.

**The outside solution.** Destroy each exposed projector with ordinary gunfire, or break its aim by flinging a sufficiently massive wreck into it. Each projector has 120 effective hull, its own actual line of sight and a visible arm. When one fails, only its own fan disappears. The convoy recognises the real gap. The exterior combat remains a complete mission.

**The inside solution.** Give the carrier a 540 m underside channel. Mouth centre −60, height 60, width 104. At 120 m the channel forks around a generator. At 300 m the left route passes a reciprocating piston with 1.0 s warning, 0.4 s stroke, 0.8 s hold and 1.4 s open. The right route is longer by 150 m and clear for a medium tow. Keep a 120 m safe waiting pocket before the piston. A player who shoots the stop link while the piston is retracted can jam it open. A shot made while extended releases the stop and lets it retract before it latches. Never lock the exit by choosing the wrong moment.

**The payoff.** At the junction, a three-pin distributor is visible through a slotted guard. Destroying the pins kills the remaining lights. Pulling the intact distributor out with the Line disables the lights just as effectively and gives the player a valuable piece of cargo. The outside battle keeps running. Return to overhead and find a convoy already turning through the gap. The after-action screen names the method once. No reward duplication for destroying projector housings after the power is gone.

**The additional engineering this one needs.** Build it first on a moored carrier. A moving carrier requires local velocity at the entry point, including the rotation of the parent hull, moving collision surfaces, projectile velocity inheritance, saved local coordinates and a camera reference that can transition without introducing a second turn. On leaving, preserve the actual world velocity. A moving model sliding around a stationary invisible tunnel would ruin the entire effect.

### How these fit together

The map shows the economic or tactical problem. Street flight reveals a physical means of changing it. The change is visible again from the map. Specifically, a repaired lift reroutes a sled, a cut asteroid opens a permanent second aperture, a removed distributor ends a real searchlight sweep, and Morrowglass retains a visible hole in its roof. That is the minimum relationship between the two scales of play. A reward screen alone cannot stand in for the consequence.
