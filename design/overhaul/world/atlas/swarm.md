# Three pits, three towns, ninety fights

[Atlas](README.md) · [Round by round](#round-by-round) · [Props and powers](tools.md) · [Model list](models.md)

**Foundry remembers where you finished. Lagrange remembers what you fed it. Cryo remembers where you missed.** If the same opening move solves all three, make the consequence of releasing a load more different before adding a fourth enemy.

The upper row in each painting is a persistent Adventure district. The lower row is the Swarm room it supplies. Fly to a freight entrance, see the machinery in peacetime, leave with a paying job. Entering a scored run is a separate, explicit choice. Keep its loaned gear, damage and rewards out of the career. An exterior is a receiving building **over** a larger buried or enclosed arena. Never shrink a visible room, reset physics or load a run because someone changed camera.

## Rhea Cinder and the Foundry

[Hall plan](../blocks/foundry.md) · `sector_rhea_cinder` / `helios_core` · **Work → Duel → Port**

![Rhea's receiving mouth above, a hooked mass of wrecks and a falling press below](art/rhea-foundry.webp)

**Rhea, the night pour.** The Cinder Claim crews once used scrapped slag haulers to roof a spill. Now apprentices stencil the names of winners on the underside. From the claim (−640, 520), follow work lamps to a crescent of nine loose slag blocks outside the south intake (2300, −1490). Two loaders turn their heat shields toward every thump. A single salvage thief hangs back until a cart is full.

Above, Plow the crescent into the side bin to save the cart, or swing its counterweight to scare off the thief. Behind the ship, dive under the tilted hauler shield into a 160-clear receiving lane, grab a jammed brake shoe and come back through the lit side vent. A loaded cart uses the straight surface route. When the bin fills, the strip of red roof seams dies back, revealing the old stencils next shift. Keep both through-gates outside the spill. Look for a pilot using the receiving lane as cover on a second visit.

**Foundry, the inheritance.** Two banks and one open hook lane. The smallest working slice is the first swing with no extra machine competing. Then let the final blow in 10 pick a machine for the next floor. Show the dent, the seams opening, then the same machine still working below. Move the choice to after the danger. An overhead pilot can continue by confirming the descent. Chase is an optional four-second ride through steel. The machine's wear mark follows it to the wheel. If everyone picks the same machine, change the arrival strip and its trade-off. If nobody can name what fell, keep the marked machine in view longer.

## Proteus Well and Lagrange

[Core plan](../blocks/lagrange.md) · `sector_proteus_well` / `lagrange_crucible` · **Vista → Work → Duel**

![The rescue boom over the Funnel above, a sling through a broken warship and the outgoing wave below](art/proteus-lagrange.webp)

**Proteus, catch and release.** The Den sells rescue by the minute. Its crews used to cut a drifting ship in half to stop the meter. Now a long yellow boom at the Funnel (1120, 860) pays per pod with all three turquoise bars intact. A rival salvage skiff and a patient winch boat work opposite sides.

Three pods drift off a service deck in succession. Above, pick the tangent that sends the first into the boom. In chase duck underneath a missing plate, steady the last pod with a short line and come up in the lee. The open outer rim stays calm. Failure sends the pod to a lower catch shelf, increasing the flight back. One empty cradle remains for each delivery. The gap at (1900, −1800) leads to the arena tender beyond the Funnel. Its demonstration pulse has no force outside the ring. Success is an intentional hands-off delivery after the first direct tow.

**Lagrange, the held breath.** A wreck with two doors divides safe stock from the off-centre well. Hold at eleven lit lengths of twelve. Gather the pack beside the jaws, feed the last scrap and brace on a fixed post. The ring and far lamps agree, and the long tone cuts before the shove. Teach the anchor on a harmless outer pulse. Reward actual rim collisions. Count only pilot-fed matter once, allow a gunner to tip a piece with a power. Run a no-feed route too. Use overhead to line the orbit, chase to ride the front. If the shove fires as soon as possible every time, offer a better but riskier concentration a few seconds later.

## Haumea Rift and Cryo

[Ice plan](../blocks/cryo.md) · `sector_haumea_rift` / `cryo_drift` · **Vista → Passage → Work**

![Haumea's broken listening line above, Cryo ice and a resurfacing fighter below](art/haumea-cryo.webp)

**Haumea, the missing reply.** The observatory (420, −780) is listening to a second ship under the ice. The first sounder went through with the dish, still switched on. A pair of survey tugs holds the ends of a broken orange-collared string. From above match the nodes that answer out of order. Pin the loose end against the wind, drop through the existing fissure and pull the trapped third probe past the antenna hook. A flush of blue light shows the surface exit. If the cable snags, return a node to the rim and restart from there. The survey path leads toward the arena shaft at (−1250, 1850). Through traffic can stay on the surface.

On the next crossing, watch the repaired probes light one at a time. Far below, another row answers. No fight interrupts it. A pilot comparing those lights with the last round of Cryo has found the connection.

**Cryo, the return.** Start with one breakable patch beside one white safe band. Throw a two-wreck haul across it. Amber cracks, black water, bubbles and four seconds later a block carrying the last enemy. Pay once when the enemy sinks. The block is fresh ammunition with spent reward identity. Use ≤60 for a disrupted light, >60 through 150 for a hang, heavier for a bounce or boss response. White lanes never break. Preserve one continuous path to the shop and an exit on every moving plate layout. Above, cut two holes to force a narrow bridge. In chase, see the block rise and know where the next load will be. No pilot needs to dive under the ice in a scored fight. The next pickup is the test. Do people wait for their own miss to come back?

## Round by round

**Design targets, not a description of the current build.** Start with the [base course](../../../../src/data/swarmCourse.js), [room overrides](../../../../src/data/swarmRoomCourses.js), [casts](../../../../src/data/swarmCourseCast.js) and [hit sheet §§3–5](../../../../plans/first-hour/briefs/dir.hit-game.md). Keep the same base tools. Teach one at a time. Earlier block proposals swap bosses between rounds in the other two rooms. Here keep the common production order until the room rules work. Test those swaps later only if the repeat fights still feel alike.

Use the [room populations](../blocks/crowds.md), not a simultaneous spawn instruction. Try totals of 10, 16, 20 and 24 in 1–4, boss plus 17 in 5, 26–32 in 6–9, five aces plus 17 in 10. Move from roughly 30 to 40 across later ordinary rounds. Use the smaller champion escorts on each room sheet. Keep the [local window](research.md#starting-ranges) readable by shaping entrances. Let the pilot bring separate groups together. Give the big aftermath a quiet beat. Keep all rounds winnable without a specific card.

| Round and pressure | Foundry | Lagrange | Cryo |
|---|---|---|---|
| 01 · Wasps | One crate, one gate, room for a full swing. No extra press. | A loose stone bends toward a Wasp just outside the weak field. | A chunk slides through a line. Its reflection continues under a wreck. |
| 02 · Second helping | Box two stragglers into the growing haul. | Lift two stones on opposing paths and release on the same tangent. | Box a sliding pair and stop them against a warm keel. |
| 03 · Darts | Shove a Dart back. One spent plate tips away after the hit. | Return the Dart around the curve. Let the first shove open a lane. | Return a bomb into grey ice. Wait for the bubbles. |
| 04 · Bruiser | Pull the escort together beside its bare stern. Throw across the group. | Pull the escort to the mouth. The heavy is worth three segments. | Strand the heavy on a lip. The escort bunches to get around it. |
| 05 · Champion | Iron Maw opens after its broadside. Feed the mouth or fire into it. | Tidal Engine opens its two vanes. A well-timed pulse carries it to the teeth. | Manifold Warden freezes in a cold lane. Tow it to warm steel to crack the shell. |
| 06 · Charge | Stick a bomb on the charger and return it through the coil lane. | Bomb the outer charger. The curve brings it alongside the others. | A bomber sliding past the safe middle can't stop. Detonate behind it. |
| 07 · Lancers | Pin the far shooter. The post behind cover offers an optional return launch. | Pin one on a tangent and let its own moving cover drift away. | Pin at the warm end. Ride the long slide into the second sniper. |
| 08 · Jackals | Gather slag and fire it through the open flank of the mine line. | Scoop the rocks on the outer edge. Let the mines keep orbiting. | Fire a ridge of ice down the lane as the Jackals skate across. |
| 09 · Raiders | Lock the tug, drop weight into its line, lead the escaping hull. | Its line cuts across the pull. Release against it for a reverse sling. | Lose the tug by dragging it along a crack. Use the lock when it surfaces. |
| 10 · Corsair Wing | Catch five. Send the wing to a press and follow that press down. | Catch the wing as it rounds the two doors. Feed five or save the charge. | A frozen ace counts once. Complete the wing before the ice seals. |
| 11 · Warden | Catch the umbrella edge on the inherited machine. | Carry the shield bearer against the stream through a missing rib. | Cross from white east ice. Open a moat under the umbrella. |
| 12 · Delivery | Free a crate before the conveyor tips. Choose freight or bait. | Cut its line early to land inside the door. Late cargo feeds the core. | Slide it across the one whole strip while a thief cuts diagonally. |
| 13 · Lights out | Only kerb lamps and hot metal. The next lane lights on impact. | Read the ring by its echo on the rim. The safe door stays outlined. | Follow the footprints on frost back to the warm ship. |
| 14 · Pins | Use an enemy stake as a turn point beside the press. | Lose one captive rock and catch it after half an orbit. | Pin a floating block between two plates to hold a crossing. |
| 15 · Foreman | Let him steal a wreck. Return it off the bank. | His own load comes back around the well. Cut inside its arc. | The real line cuts a groove through frost. Attack its owner, ignore the decoy. |
| 16 · Traffic | Metal drains. Cars take the channels. Shove across both. | Loose turrets drift past the door. Shadow one through the stream. | West goes white. Draw a patrol into the long slide to the east. |
| 17 · Flak | Small throws die. Drive a heavy slab through the gap. | A fast outside sling outruns the tracking gun. | One heavy ice block shields the approach until it cracks. |
| 18 · Thieves | A thief steals scrap and catches a train. Cut ahead at the switch. | A thief runs against the pull. Send a loose turret the short way. | A thief drops a trail across the holes. Cut the next plate free. |
| 19 · Law | Run the light. Turn on pursuers who stop for it. | Patrol won't cross the rim line. Push the fight past it. | Police hold warm decks. Pull one into a cold lane. |
| 20 · Yardmaster | His hook turns traffic across him. Pick the second machine to fall. | His freight pulls off the rail as the core charges. Reverse it. | Break the crane's footing first. The next hook hauls him into the water. |
| 21 · Wall | Wheel takes the floor. Sling a Wasp past the shield wall's outer end. | Eight seconds without thrust or pull. Ride stored speed to the flank. | Drifting plates. Find a hidden wall by the frost gathering along it. |
| 22 · Pairs | Catch the inside partner. Spin both across the turning spokes. | Anchor one to the rim. The shove takes its partner. | Drag one across the seam and let the link tow the second in. |
| 23 · Choir | The singer crosses the furnace every lap. Hold for the crossing. | Follow counter-rotating pulses to the singer, interrupt before the shove. | The singer is the only warm wake. A block cuts the chorus in two. |
| 24 · Sale | Shop comes past on the wheel. Buy on the move or stay on the attack. | The cheap counter is on the far rim. Ride the shove or walk away. | The stall rides the widest plate past a dangerous shortcut. |
| 25 · Anvil | Rope its chain, use the revolving floor to walk it into the hub. | Build three outward pulses or hit its exposed coupling between feeds. | Pull the chain across a gap. Break the last narrow foot of ice. |
| 26 · Two shields | Paint the inside flank and bank into the highlighted gap. | Opposed patrol arcs. Draw the first across the second's boundary. | Six plates. Paint holds on the real shield after the ghost fades. |
| 27 · Tailgate | Ride behind a freight shield until the lamps go out. | Dead missiles become slingshot stock against the lead convoy. | Follow a sliding hull. Break its track just before the warm wreck. |
| 28 · Last orders | The last two lit shops cross. Use the empty one as a backstop. | Feed one side while a heavy column commits to the other. | Hot cargo opens the floor. Decide where the last cold bridge stays. |
| 29 · Quiet | Forty quiet seconds to stage a last swing. All gates open. | Place a rock near a nearly full core. The pack arrives from outside. | Read the huge outline underneath. Choose one white foothold. |
| 30 · Reckoning | Forge Regent on the crank. Hit its back with both inherited machines, finish the plates yourself. | The Tide returns with your old misses circling it. Steal them back one at a time or release the ring. | The deck rises. Chase the Boiler off steel, freeze it, drag it home to the hot seam. |

### What stops a run feeling like work

- **Rounds 1–5.** One new read at a time. Leave the first launch totem idle until after the Pin lesson in 7. If both compete, move the first live post to the break after 10. Every tool works before its lesson. Keep the plated weak spot, a stock throw and an exit visible together. Don't make a specific drop mandatory.
- **Rounds 10 and 20.** Deliver the spectacle, settle the cards, then let the pilot bank the earned third or stay. The free ten end at the gatehouse with a look down. In a full run let the pilot see the next danger before choosing. Preserve the same loss and deposit rules across rooms.
- **Rounds 11–29.** Each machine has a quieter shoulder for recovery. A crowd left at one third should break formation. Retreats resolve cleanly at the gate without rewarding a kill twice or making a pilot chase a last speck. No attacks during forced loss of control. No forced view switch on a boss.
- **The finish.** Show one physical consequence of an earlier choice, then give the pilot space to take it in before Kiln reads the sentence. Ask what they would set up differently. If it's “more damage” in all three, change the payoff for position.

The [current champion labels](../../../../src/data/arenaBossIdentities.js) and [round binder](../../../../src/data/swarmCourse.js) matter. Tide and Boiler are shorthand for Tidal Engine and Manifold Warden. The Furnace role is the Forge Regent. These proposed finales reuse their rigs. They need authored behaviour and round binding. Today's round-five substitution or a different line of dialogue cannot produce the finales. Keep staged rearrangements in the existing room tables, with one source of truth for counters, awards and the name on the death plate.
