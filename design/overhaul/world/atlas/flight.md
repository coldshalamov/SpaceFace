# Two hands, one ship and a living sight

[Atlas](README.md) · [The discovery](../blocks/pointer.md) · [Flight and floors](../blocks/ground.md) · [Launch post](../blocks/totem.md)

At Helios you pull a coil out of a wreck. Blue flecks run **up** your ordinary tow cable. For a second the power drops. Your aim dot keeps working in the dark. The flecks reappear **on the dot**. When you pick a scrapper they know where to go. Later, in a dark gallery, the same motes crawl out along your line to light a crack. The two of you learned to look together.

![Three moments of the bond, with a precise blue sight, a red under-hull marker and a filament to the selected hull](art/bond.webp)

The outer grains are enlarged here. The pin stays visible through all three actions. Adventure lets you find your partner. Swarm assumes the bond. The stolen moon is one possible explanation for its origin. Neither the discovery nor any ending may take a basic control away.

## What the player controls

The December 22 brief gives each hand a character. Use this as the target for these routes. The [December 11 pad layout](../../00_RULINGS.md) and the earlier chase scheme in the pointer block differ. Keep the familiar linked steering available as a named alternate preset. No silent remap on an existing profile.

| Intent | Mouse and keyboard | Pad | Touch |
|---|---|---|---|
| Fly | W/S thrust, A/D turn | Left stick steers and sets thrust | Left pad |
| Command the alien | Absolute mouse position, keyboard aim nudges available | Right stick controls sight independently, release holds last bearing | Right drag with offset sight above thumb, lift holds bearing |
| Select / leave | Tab cycles enemies, Shift-Tab cycles objects, separate clear action | Cycle by kind / clear actions | Tap contact / clear |
| Attach / release | F then F | Same remappable Rope action twice | Large persistent Rope pad twice |
| Change view | Wheel through the blend or view action | View action, reversible | View toggle or pinch outside controls |
| Rise / dive | Two bindable actions while in chase. **At speed they tip the nose, and you go where it points. Slow, they creep** | Separate rise / dive pair or held flight modifier + left vertical | Two hold zones reachable with steering and aim active |

These are action requirements. Check occupied bindings, including powers, boost and dodge, before picking defaults. Allow a toggle for any chord and discrete steps for zoom. Maintain steering, aim and release together. A settings preview shows who turns when only the right stick moves. In chase, hull yaw and pitch belong to flight controls. The sight may point off the nose. Show a mount stop if the gun cannot bear, never use the sight to drag the hull.

**One precise input sample.** Sample the current device and camera projection together. Draw the pin in screen space above the scene. Free aim is a thin broken blue bullseye with four unequal clock ticks and daylight through its centre. Give loose motes a wake of at most half the radius for roughly 60 ms to start. No spring, bob, inertia, idle orbit, camera-dependent drift or pointer hitbox on the grains. Idle curiosity lives in the outer ticks. Reduced motion leaves a steady pin and shape changes. In crowded play suppress the wake first.

**Tab is a designation.** The outer grains streak toward the selected contact and form a broken hostile red ellipse with opposed bites under its hull, or a smaller grey bracket for cargo. Direction ticks and silhouette carry the distinction without colour. The exact blue centre remains where the hand is. Show lead separately. Selection changes immediately even if a second Tab overtakes the streak. On deselect, death, loss of contact or a menu, cancel obsolete trails. No lock through an opaque roof. A remembered contact behind cover can keep a bearing, never an indicated clear shot.

**F is a promise.** Preview the reachable surface nearest the pointer in projected space, among legal candidates in the existing acquisition aperture. Resolve ties by visible depth, then stable ID. Use the same eligibility, obstruction, range and current projection on press. A pin on empty space mustn't silently grab a ship across the screen. Give the blocking lip a dull nick if it wins the ray. A distant Tab lock mustn't steal a deliberate local grab. The alien flashes to the bite point and a glass thread grows from the hull to that contact. Let simulation decide contact, tension, slack, break and release. Tension straightens the filament and sharpens its highlights. A slack line hangs exactly where the simulated line runs. **F while attached always drops now**, even mid-zoom, mid-charge or under a newer selection. Never reacquire on the same edge.

## One flight, two readings

The owner settled this on 22 December. **There are two views. Behind your ship you can fly up and down, anywhere in Adventure, and from above you can't.** It's never a prompt, a special move or a marked spot. **Climbing is pitch.** The planned 32 a second is a nine degree slope at cruise, and none of the dives on these pages work at that. Up to 45 degrees in half a second, vertical speed is your speed times the sine: 138 a second at 195. Keep 32 for hovering over a mouth. The numbers and the reasons are in [the shared rules](../blocks/ground.md). Build it on one open road and one cave in the same week, so nobody mistakes it for a cave feature. Older pages that say “hold sink from above” mean flying down behind your ship. Swarm keeps its shared fighting plane. Both cameras can be used to read it. This preserves the broadside throw that must connect with an entire row. No bonus damage, respawn or hidden second map on a camera change.

1. **See it first.** From above a pilot sees the route around a barrier, the shadow on it and at least two matching landmarks. A pair of staggered white rungs, a lamp below the rim and a moving example advertise depth. A solid cap has uninterrupted stripes. A crack means breakable. Never make every black patch a door.
2. **Turn the camera, leave the world alone.** Try a reversible 0.35 s blend with a stable horizon and continuous scale. Keep the hull, exit landmark and current line endpoint framed where possible. Obstruction shortens the camera boom before cutting a roof. Use a lower-motion short blend. Keep the old steering basis for a held direction until neutral, so a held turn stays a turn. A fresh sample uses the current view. Zooming back halfway must reverse from the current pose.
3. **Fly the change.** Only deliberate input, a real physical force, or wheeling out in open space changes height. Carry position, velocity, spin, gun cooldown, cargo, lock ID, attached IDs, line length and tension through the blend. Check the swept ship, load and line against the same floor, lip and moving doors used by shots, blast cover, AI and lamps. Display a solid target only on a valid ray. Keep the active contact while visible and legal, even if a different hull passes closer to the cursor. Reproject the free pin every frame without moving the screen point.
4. **Come back anywhere.** Under a roof, overhead holds the floor you are on. In open space it eases the ship back to the road's height over about two seconds, and only along a clear path. It never teleports. If the way is blocked it holds until it isn't. Show a cut roof over the current chamber, ghost the others and keep their targets out of the local pick set. Under a bridge you can go overhead immediately and throw sideways. To climb out, return to chase. An accessible assisted climb follows a visible, pilot-chosen path, stops on release or obstruction and obeys identical clearance.
5. **Leave a way back.** Before an irreversible descent, show a return lift, a through-light or a marked last turn. At a too-small opening show the trailing object's silhouette on the jamb. Offer a wider route, room to put down and retrieve, or a one-way job with a stated recovery. Never shrink a load to fit. Save/load and disconnect resume in the same safe volume with valid contacts, or recover the last safe berth and its load as one transaction. Migrate any new saved fields.

**The distinction worth protecting.** In overhead you can see the other side of a swinging load, direct a wide lateral sweep, predict a bank or place a yard wall against a grid. In chase you can fly under the return arc, spot a recess by parallax and pitch a shot into a deep seam. Avoid disabling F, Tab, a power or a gun just to force a change. Some things can only be reached by flying up or down, and the game doesn't announce them. A light or a shadow seen from above is enough. A paid job that needs it says so in its first line. In an open volume, flying over a wall is a valid solution. A mandatory gate needs a real roof, surrounding mass or a protected load that cannot make the climb.

## Three cuts to play before building more

| Piece | What a pilot tries | What invalidates the design |
|---|---|---|
| Ceres front mouth | With a small rock attached, enter from the Outpost, reverse the zoom midway, try again, go overhead just below the rim and break the first seam. Come back carrying ore. | The camera pulls the nose, an occluded target wins, the line clips the rim, ore needs a teleport, or a second press can't drop it. |
| Vesta bridge | A runner dives below one gate, reappears beside a pursuer, then banks a bolt from overhead. Try the dry bypass on the return. | Either route is a straight upgrade, a correct dive hits an unseen beam, or a camera cut is needed to tell what happened. |
| Triton open approach | Leave the groove, climb to see the watcher through its aperture, dive back beside a moving block and catch it. Compare with staying flat. | All heights produce identical choices, or leaving the plane makes every threat helpless. If that happens, teach the patrol to follow. Don't take the height away. |

If the player follows the moving example but can't repeat the maneuver, fix input or clearance. If they can repeat it yet never choose it, move the destination or improve the reward. Extra signage only helps the pilot who never found the mouth.
