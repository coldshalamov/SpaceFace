# Fly deliberately above and below the normal plane

`fh2-refvid-08-vertical-flight-core` · Later · vertical-underdeck · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Later Adventure design.** Build with [09](fh2.refvid.09-lower-machinery-deck.md) as a single playable expedition. The pilot requests height changes explicitly. A camera switch alone never changes altitude. Plain aiming never pitches the ship into a wall. Preserve ordinary planar play outside the marked site. Controls below are proposed defaults subject to existing bindings and accessibility. Use the active save standard for all added state. Never ship altitude without matching shot, obstruction, Line and recovery behavior.

**Files:** `src/systems/flightV3.js`, `src/render/camera.js`, `src/render/cameraGlide.js`, `src/render/cameraClearanceGuard.js`, `src/systems/input.js`, `src/core/physics.js`, `src/core/projectileFlight.js`, `src/systems/weapons.js`, `src/systems/combat.js`, `src/ui/flightViewProjection.js` **Lane:** sim

**Check in play.** Switch without moving. Fly to sight and release. A rope catches the lip and an upper shot passes above a lower hull.

## 09  Flying below the ordinary plane

There are two independent choices. One changes the view. The other changes height. Keep them independent even when the best way to use them is together.

### What the pilot actually does

From overhead the pilot recognises a torn lip and a white hand. Switching to chase reveals the lower passage. The pilot deliberately aims down and engages **Fly to sight**. The nose dips, the ship acquires downward speed and the aperture rises into the forward sight. Releasing that control arrests vertical movement and holds the new height. The pilot is free to aim and shoot across the room without the ship diving after the cursor.

This separates shooting from flying. It also solves the particularly bad case where the pointer was sitting near the top of the screen when the camera changed and the ship unexpectedly shot upward.

| Action | Keyboard and mouse | Controller | Touch |
| --- | --- | --- | --- |
| Toggle view | Existing backslash binding | R3 | View button |
| Fly to sight in a depth-enabled location | Hold rebindable Fly to sight, default mouse side button 4. Keyboard fallback uses the two direct controls below. | Hold the new LB + RB chord and move the right stick vertically. Horizontal aim stays live. | Drag a vertical lift strip beside the movement thumb. Release to hold height. |
| Direct rise or descend | Page Up / Page Down, both remappable. Provide separate up/down controls in settings. | The same chord and stick. Offer individual remaps. | Upper or lower half of the lift strip. Accessible tap zones at its ends. |
| Gun, Line and powers | Existing bindings. Aiming alone does not alter altitude. | RT and LT stay available. A chord already held wins over its two individual actions. | Existing fire, Line and power controls remain reachable. |
| Hold present altitude | Release vertical input | Release chord or return stick to centre | Lift finger or return to centre |

These are proposed bindings. Use the normal input and settings system. Identify the side button as the browser's Back button (DOM button 3). Consume browser navigation only for the bound action while the game owns flight focus. Never bind the primary route solely to optional mouse hardware. Respect saved remaps, text entry, browser focus and access to menus. On a device lacking a side button the tutorial names Page Up and Page Down. Show glyphs from the live binding. Offer invert vertical separately from camera look.

**Pad arbitration.** In a depth-enabled approach, LB held first and then RB begins flight pitch. While LB is down defer its single Rig action until release if no chord claimed it. Consuming a chord cancels that deferred action. RB pressed first keeps existing boost or dash behaviour until released. R3 remains view, LB + R3 remains target cycling. Outside these approaches the established pad behaviour stays untouched. Height commands cannot inadvertently fire the Plow, boost or a second power when released. A power wheel or telekinesis owns the aim stick while open and requests altitude hold.

### Exact motion

- Outside depth-enabled space, ordinary flight retains its plane. In a depth-enabled approach, chase exposes Fly to sight. The two direct rise/descend controls also work in the overhead cutaway. A player can use the accessible alternative to navigate the same physical passage. Never test a camera setting to decide whether a ship fits through solid geometry.
- For Fly to sight use vertical distance from the sight's neutral line at 50% viewport height. Up is positive. Ignore the central ±6% of height. Reach full effect at ±28%. Interpolate linearly in between. On pad and touch use a 0.15 dead zone, full effect at 0.90 throw. A direct key gives full command. Both keys together mean hold. Direct controls take precedence over analogue aim.
- At the instant Fly to sight engages, require the stick or pointer to come through neutral or make a fresh deliberate vertical movement of 3% of height, whichever comes first. Until then hold altitude. A direct key always works on the first press.
- Scale command to a requested vertical speed between −32 and +32 m/s. Move actual speed toward that at 64 m/s². On release brake vertical motion at 80 m/s². At full speed stopping takes 0.4 s and 6.4 m. Preserve sideways momentum. Pitch the visible body up to 24° to show the commanded climb or descent. Do not rotate the level horizon with it.
- The ship can rise while stationary, reverse under a lip and strafe through a wide room. This first version uses assisted vertical thrust. It has no roll controls, inverted flight, fuel charge, new stamina gauge or automatic dive. The maximum speed is a thrust target. Impacts, an attached engine and physical constraints can disturb it. They cannot be erased by writing the velocity back every frame.
- Hold the altitude reached after braking. Apply bounded correction for drift, with a 0.25 m tolerance. Do not force the ship through a ceiling or fight a taut cable to maintain a set point. When blocked let the current safe altitude become the new hold point. Focus loss or opening a menu neutralizes pending commands and requires a fresh engagement.
- Show a small relative height scale beside the sight only while the approach, cargo or nearby roof makes it useful. Show one white index for the craft, two short marks for the opening's passable centre interval, and a single corrective “Down 10 m” or “Up 6 m” if outside it. The correction is measured to the nearest safe centre accounting for the actual hull, rounded up to the next metre. Remove it immediately when aligned. A pilot need never read the absolute coordinate.

### Enter, look around and leave

The first site uses a local approach box defined in §10. Entering it merely exposes the controls. Switching view at rest, travelling across the roof, or chasing an enemy over the wreck leaves the flight path alone. Pitch changes only through deliberate input or a real physical force.

At a clear outward boundary, when the pilot has released height controls and is flying away, ease the hold target back to height 0 at up to 16 m/s, obeying the same acceleration rules. First sweep the path for ship, rope and cargo. If blocked, stay at the safe height and show the relevant clearance cue. A new command cancels levelling immediately. Stay in the three-dimensional simulation until all attached bodies and the line clear the volume and return safely to ordinary flight. A level crossing in the middle of a room cannot detach a body from the simulation.

If the player selects overhead underneath a roof, cut away only the connected roof over the current compartment plus the doorway being traversed. Draw a thin rim along the surviving opening. Cross-hatch a solid overhang with a downward tooth pattern and mark a raised sill with upward teeth. The same thing that blocks the ship in chase blocks it in overhead. A roof cutaway never grants targeting, vision of a sealed adjacent room or gunfire through steel.

## 12  The physical rules behind the trick

This section is for the people implementing the flight and physics. The purpose of all of it is simple. If you can see under a machine, a correctly aimed shot can go under it. If the rotor is still under that machine, it cannot follow you through steel.

### One world, local freedom to move vertically

The existing engine has native three-dimensional bodies, an ordinary planar flight constraint and a Foundry floor system that frees certain loose bodies. In `src/core/physics/floorLaw.js` those are deliberate choices. Do not enable Foundry gravity across Adventure. Add a local rule for admitted bodies at a depth-enabled site, retaining the same physical body, normal time step, collision groups, ownership and existing impulse path. Leave ordinary space and ordinary Foundry handling intact.

- **State.** Track actual height and vertical velocity with the existing body position and velocity. Maintain a site or volume association, commanded attitude and hold height for the pilot. Default absent old-save values to the normal plane with zero vertical velocity. The ordinary position sent to the HUD, camera, aim, save and effects must describe the same physical instant. Publish the swept bounds needed for visibility. Derive cues on the display side, never movement.
- **Admission.** Before a swept path reaches a portal, include the craft, attached load, relevant projectiles, free cargo and physically participating nearby bodies. Resolve the whole attached group together. A fast round crossing both sides in one step must still hit the first occupied surface. An object already displaced in height remains admitted until safely outside and settled. Keep existing nonparticipating distant ships on the ordinary plane.
- **Shape.** Use real compound collision or conservative swept envelopes for the clamped body orientation, including wings. Never let a cosmetic bank silently reduce protected hull size. The visible wall, ceiling, hatch and gate opening come from the same dimensions as the collision geometry. Use one static shell with separate surfaces, leaving negative space for gaps. No giant collision volume covering an entire hollow wreck.
- **Shots.** Resolve a camera ray to the actual visible surface or the current 3D target intercept. Cast from the physical muzzle towards that solution. If the camera sees over a lip but the gun is behind it, hit the lip and put a tiny x on the obstruction. A manual bullet still leaves the barrel. A beam ends at its first valid surface. Preserve the weapon's existing speed inheritance, ricochet and penetration properties. Distance and time to hit use all three coordinates in this volume.
- **Explosions and powers.** Check range in three dimensions. A solid deck blocks a blast, gravity effect or telekinetic grab between floors. A clear ray through the open hatch lets it through. For broad effects, sample the closest exposed point and centre of a body and apply the effect once if either is valid. Limit the check to candidates from the existing spatial query. A boxed silhouette through a roof cutaway cannot seize a different floor's contents.
- **Enemies.** A normal planar Wasp follows the pilot to the last unobstructed opening and circles clear of the mouth. It can fire through a real gap. It cannot target through the hull or teleport to another floor. A future three-dimensional pursuer must pass the same clearance check and navigation path as a pilot of that size. The first service room creates no surprise wave.
- **Cameras and prompts.** A room becomes current when the craft centre crosses its portal. Keep the previous room until the centre is 2 m across the threshold, with a reverse threshold 2 m the other way. This only stabilizes the cutaway and prompts. It never delays a physical collision or changes which side a projectile is on.
- **Targeting.** Filter candidates by unobstructed path, reach and eligibility before ranking by distance from the pointer. Use projected distance to visible target silhouette, then nearer hit distance, then stable object identity. For a Line press use the same preview identity, revalidated against current geometry. A stale preview may fail with “Blocked”. It cannot attach to a different Wasp or a buried rotor. For pad and touch use the same world query behind their aim controls.

### The Line and the lip

Run the existing tension calculation once along the real cable path. Each end of the Line gets its pull along the adjoining segment. The sum of segment lengths determines slack and tension. For two endpoints 30 m apart horizontally and 40 m apart vertically, a straight cable is 50 m long. Reeling 5 m of slack cannot transmit force until the slack is consumed.

Use the same physical sockets that the cable artwork reaches. At a solid rim treat the cable as having a 1 m clearance radius. For this first level use authored straight guide edges on the mouth, both stator lips, both conveyor lips and the four hatch edges. Find the shortest collision-free polyline around obstructing guide edges with up to four intermediate contacts. For a straight guide use the closest length-minimizing point along its segment, clamped to its ends. Check every proposed segment against the actual expanded solids. On equal lengths within 0.1 m prefer the existing path, then the lower stable edge ID. Remove a bend after a straight path clears by 1 m for two steps. No cable friction bonus and no free shortening.

**When jammed.** If the new configuration has no valid route, keep the last legal contact side, stop reeling inward and apply the existing overload response to the blocked pull. Show a striped red contact at the jam. Paying out, lowering the ship or reversing the move can restore a legal path. A real break uses the existing break strength and Line release. If a closing mechanism would sever the last valid cable route, stop that mechanism at first obstruction until the load or line clears. Never seek a route through the solid, weld the component to the player or move the cargo instantly to the ship's side. The manual cut always remains available.

**The tow cue.** During a constrained passage show an outlined second height tick for the load. If the hull has crossed and the rotor has not, place a short “Hold · rotor below” or “Hold · rotor behind” on the relevant rim. Remove it as the trailing surface clears. It is advice. The player may still deliberately swing, release, drop or collide.

**Technical starting points.** `src/core/physics.js`, `src/core/physicsAuthority.js`, `src/core/physics/bodyRecord.js`, `bodySave.js`, `floorLaw.js`, `attachmentSprings.js`, `src/core/physicsBodyTable.js`, `src/systems/flightV3.js`, `src/systems/tetherGameplay.js`, `src/systems/telekinesis.js` and `src/systems/weapons.js`. Keep one writer per body. Pass the same height through the live worker, displayed frame, picking, save and reload. Use deterministic contact order and simulation time. A separate visual altitude that is discarded on the next planar publication is a failed implementation.
