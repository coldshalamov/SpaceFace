# The first ten minutes, beat by beat (DIRECT-FIRST-TEN-MINUTES)

A fresh Swarm pilot gets a light crate, a hot engine and room to fly between them. A fresh Adventure pilot gets a heavy anchor and a paid destination. The first catch teaches opposite ends of the same move. With a crate the pilot swings the load. With a heavy rock the pilot swings the ship.

These are candidate moments for the [fight in the build map](../../../build_map.md#swarm-fight). The [owner's direction](../../../design/overhaul/00_RULINGS.md#current-direction--31-december-2026) leaves the first move to the player. Use the clocks for pacing. Firing straight away, missing and spending a while exploring are all useful ways through this brief.

## What is worth checking

- **Can someone tell what they changed?** Follow a single shot, catch or cut through the camera, the hull, the hit and the money. The [fight sheet](dir.hit-game.md) gives matched examples.
- **Could they have done something else?** Compare one choice at a time in the [opening controller](../../../test/helpers/swarmCrucible.mjs). The starter and an earned ship can need different shot counts. The chip over a catch uses the [active binding](../../../src/ui/controlPrompts.js).
- **When does the next idea help?** A held load, a hot casing or an incoming Dart can answer that better than a timer. Let a useful warning take the place of an old lesson. Give the pilot space to try the move.
- The [shared pictures and controller readouts](../../../docs/GAME_EVIDENCE.md) cover most comparisons. Save time with a player for questions like whether the spinning load, the visible risk and the reward made them want another pass.

## Swarm, 0:00 to 10:00

### The first three rounds

The pilot starts at (0, 260) in the Foundry. The 10 t spill crate rests at (−95, 248), between the starter and the gate. A Crucible sits beyond it at (−132, 307). From above, the player can point at either one as the camera descends. The first shot from a standing start steadies that descent briefly. Moving gives the pilot immediate control.

| Moment | A move to try | What answers it | What could spoil it |
|---|---|---|---|
| Launch | Take the ready ship, or open the fitting screen | The ship and its gun carry over to the first shot | A practice ship with a stronger gun gives a false shot count |
| The door grinds | Wait, tap thrust, then try F on the crate in another run | Three Wasps approach the swing. The rest gather behind them. The pot stays banked through all three choices | An idle hazard kills the pack before the player acts |
| Catch | Swing the crate through them, boost into one or shoot through the gap | A hard hit can add a wreck to the load. The ship can also break a fighter with its bow | A pin on one thing and a line on another teach the player to distrust the pointer |
| Heat | Shoot the glowing melt, then keep shooting or catch it | A split, a sound and a rising dial tell the pilot they can set it off. A hot tow trails fire | A fixed shot count ignores the gun. A parked engine and a live wake should look different |
| Let go | Cut on the way into the pack, cut early, or reel in and stay attached | The toss carries on along the tangent. A miss leaves a loose engine. A close blast spends shield and throws the pilot clear | A cut that turns toward a target steals the timing. A long line should buy the pilot safety |
| First hand | Pick Shot or Long Reel and try the same move again | Shot adds a bolt. Long Reel brings the light crate in sooner. The next pack can come from a second bearing | A new stat on a card that changes nothing on screen |
| Round two | Bring the Shield Bell close, fire through it, then let the line out | The blue guards close over the pilot or split as the tail peeks out. The pack also offers a Telekinesis throw | A bubble centred on the pilot for free gives line length no purpose |
| Round three | Tow the Gravity Core through wreckage, then let it go at a heavier ship | What sticks changes the blow while the tow still handles like 90 t. Shove can turn a live Dart back | An extra load that makes steering tedious, or a passive well that wins alone |

The [gate](../../../src/systems/foundryGate.js) controls the approach and the [wave director](../../../src/systems/survivalWave.js) schedules the arrivals. They have different clocks. The [lesson](../../../src/data/swarmTeaching.js) follows the pilot's actual catch. Use the glint of steel, engine flare, strain in the line and the clank of a wreck seating to explain the action. Silent wrecks leave room to hear the next threat.

### Further into the run

The remaining rows are pacing sketches. The next comparison is whether a choice from the first hand still matters when the first boss arrives.

| Time | On screen | Hands | Line | Sound | A stranger could misread | What in the scene prevents it |
|---|---|---|---|---|---|---|
| 3:05 | Round 4, one Bruiser and a crowd. **Pull** stamps on. Too heavy for anything but a full haul | Gather, grow, throw | "{key} — bunch them." | Bruiser grind | "I need more gun" | The Bruiser shrugs off three. Eight folds it |
| 4:05 | Round 5. The Iron Maw lights one bank of guns | Cross the bow, return a spent shell through the jaw | Its name and one line of billing | Battery bells | "I need more damage" | A returned shell opens the armor for gunfire |
| 6:00 | Its last mouthful. The hull splits and the jaw is yours for a round | Rope the jaw | Kiln, once | Its four notes, falling | "Is that it?" | The next round starts with the 40 t jaw in reach |
| 6:30 | Round 6, chargers. **Bomb** stamps on | Stick it to one, press again | "{key} — stick it. Press again." | Charge roar | "I must out-shoot them" | They come in straight lines, and a bomb on the haul goes off when it bursts |
| 7:25 | Round 7, Lancers, for the first time. **Pin** stamps on | Stake one, swing through it | "{key} — stake one." | Lancer whine | "Range beats me" | A Lancer aims at your haul before it aims at you |
| 8:20 | Round 8, mines. **Plow** stamps on | Gather rocks and let go | "{key} — gather. Let it go." | Mine chirp | "Mines are only traps" | The rocks can clear a path through the mines |
| 9:10 | Round 9, Raiders with Ropes of their own. Target lock's slot | Pull harder | "{key} — your guns lead it." | A lower Rope clack | "I'm stuck" | It is a fight of thrust the pilot can win |
| 10:00 | Round 10, **the Corsair Wing.** Five aces, one Rope | Catch them one at a time | "Full set." | Five engine notes, one fewer each time | "These are all the same" | One fewer engine enters the next pass |
| 11:00 | **Kiln opens the door.** Walk out with a third of the deposit, or stay on the floor and risk it | Choose | "Walk out" / "Stay on the floor" | The door's motor | "The game is over" | It says what each one keeps |
| any | **Death.** The charge sheet: what you did, "SENTENCE: 41 YEARS. SERVED: 4:12." | Again | One verdict | Stamp | "I lost everything" | It is funny, and Again is under the thumb |

## Adventure, 0:00 to 10:00

### What a fresh pilot can do now

The [first flight](../../../test/helpers/adventureFirstFlight.mjs) starts in Helios with the 47-A sample already tracked. In the [seed 73311 run](https://github.com/coldshalamov/SpaceFace/actions/runs/52978430631), the loose rock was 58 m away. One catch and a straight burn moved the pilot 116 world units and the rock just two. The rock did its job. It gave the pilot something to launch from. The [Rope cue](../../../src/onboarding/verbSpeech.js) changes with which end is heavier.

Try holding forward and turning before releasing. Then choose the sample in the Mission Log, catch it and fly to berth. A direct trip pays 450 credits. A pilot who leaves the opening rock behind can still make that trip. A separate trip to Freight Lift Apron lets them [dive under the crane](../../../test/flight-passage-chart.test.mjs), shoot the latch, surface with a clear path and make the next catch overhead.

### Optional story route

The Pit apron, the 7741 hull, the Lark and its dropped load are a longer story proposal. A pilot can help Orla on the way to the job or fly on. Check the first dock and the sample on both routes. The times below describe a pilot who takes the detour. They say nothing about how long someone should spend reading.

| Time | On screen | Hands | Line (voice, glyph) | Sound | A stranger could misread | What in the scene prevents it | Built by |
|---|---|---|---|---|---|---|---|
| 0:30 | The raid. A Claim Jumper is working over a hauler, the **Lark**, flown by **Orla Fenn**. A throw rock sits 150 WU past the raider, and the Jumper's wing is staged off the tow | Choose | "Rope the raider [F] or fly away." | Raider guns on the hauler | "I'm the target" | The raider faces the hauler, and the wing holds fire until the Rope latches | PLAY-ONE-OPENER; landed (`_spawnRaidCast`) |
| 0:50 | Latch the raider; swing it at the rock | [F], fly a curve, [F] | "Swing it at the rock. [F] again — let go." Wing: "Hands off his boat." | Rope strain, then the crunch | "I need guns" | The rock sits on the raider's release line | landed |
| 1:05 | The raid is over: the raider is dead or gone, and the pilot's Rope is free. The Lark runs, and a cargo pod tumbles off its stern | Look | (wing, if it breaks off: "Not for his cut. I'm gone.") | Pod clamp bang | "The pod is loot to shoot" | The pod has no hull bar, and its aim tag reads TOW and its name, `Orla's load` | NEW PLAY-DROPPED-POD |
| 1:11 | Orla on the radio, 6 s after the drop | Fly | ORLA FENN: "Cut it loose to run. Bring it to the arm and it's two hundred. Or don't." | Radio click | "A quest marker" | No marker is added; the pod and the dock are the only lit things | NEW PLAY-DROPPED-POD |
| 1:30 | **The seed.** The pilot ropes the pod, and it comes easily | [F] | KAEL: "It's not heavy. It's just not yours." | A light clack (a TOW latch) | "I'm stealing" | KAEL says it out loud; the choice is visibly the pilot's | NEW PLAY-DROPPED-POD |
| 2:00 | The choice, made by flying: toward Helios with the pod, or away with it | Fly | Rail: "Dock at Helios Station." | Engine bed | "Only one answer" | Both are flyable, and nothing stops the pilot keeping the pod | CONTENT-HELIOS-WANTS (scene 1; see changes) |
| 2:30 | The run in. Helios grows, and the Tower's rows light one by one like a ledger being filled; the Lantern mirror glints | Fly; the pod swings behind on the Rope | none | Sector bed swells | "Empty space" | The pod's swing answers every turn, so the flight itself is the Rope | FX-HELIOS-FIRST-FRAME; FX-SECTOR-WONDER |
| 3:30 | Traffic crosses the apron: haulers in lanes, one of them flashing its lamps at the 7741 hull | Fly through or around | none | Passing engines | "I'll be attacked" | The traffic keeps its lanes and fires nothing | landed (sector traffic) |
| 5:00 | The dock arm swings out of the station face | Fly to the marker | none | Arm servos | "I'll crash" | The approach is skippable, 3 s at most, and the clamps take the ship | FX-DOCK-APPROACH (priority raised, see changes) |
| 6:00 | **The seed.** The clamps close and a stamp lands. Wex at Bay 7 speaks without looking up | Nothing | WEX, Bay 7: "Tessera. Bay 7. Filed before you got here." | Clamps clack, then the stamp | "I'm welcome here" | He names the ship, not the pilot; the bay was filed before the pilot arrived, so the paperwork is ahead of you | NEW CONTENT-FIRST-CLERK |
| 6:10 | If the pod came, the arm takes it: a receipt for 200 cr | Nothing | Receipt: "Orla's load. 200 cr." | Coin drop | "Quest reward" | The receipt is a dock form, not a banner | CONTENT-HELIOS-WANTS |
| 6:20 | Kessler on the radio names the 47-A leg the pilot already carries (450 cr) | Nothing; the berth strip names Jobs | KESSLER: "It'll weigh twelve-four. Bring it anyway." | Radio click | "A fetch quest" | Kessler states the weight before you lift anything, so the number is the hook | PLAY-ONE-OPENER (see changes) |
| 6:40 | Undock at walking pace; the 47-A marker rock is on the chart | Fly | none | Clamps open | "Where now?" | There is one marker and one job | landed |
| 7:30 | The marker rock: a pale stone with a sealed canister bolted to it, stencilled VALE-ALA-47A, a spray tag over the seal | Fly there | none | Wind of the apron, the canister's faint tick | "A pickup" | It is bolted on, and its aim tag is already lit | landed (47-A install) |
| 9:00 | The pilot ropes the 47-A sample | [F] | none | Clack, then a cable groan | "Small means light" | The aim tag reads **TUG**, not TOW: the sample is 22.3 t live against the 12.4 t on the ticket and the Hitch's 18 t | landed (`missions.js` 1.8x spawn; `src/core/flight/lineRelation.js`) |
| 10:00 | The ship leans on the cable and the sample drags its own way | Fly home | none | Strain hum | "My ship is broken" | KAEL and Kessler both named the weight, the tag says TUG, and the pilot wants the scale | CONTENT-STORY-PAYS (the weigh-in) |

## Where to look next

The spill crate, the first catch and the [working lessons](../../../src/ui/swarmTeaching.js) already exist. Look at what the player saw before adding a prompt. The [short list](dir.hit-game.md#the-short-list) picks comparisons across the old assignments.

For the story detour, **PLAY-DROPPED-POD** covers Orla Fenn and her load. **CONTENT-FIRST-CLERK** covers the dock. **CONTENT-DOOR-WORDS** covers the launch wording. Check the [board](../fh2-jobs.json) before assuming any of the narrative proposals are in the build.

## One clerk at the berth

- 05_ADVENTURE §9A.2 says one clerk at 5 to 10 minutes. Wex is the clerk at the berth and Kessler speaks
  only on the radio as the 47-A contact, so the counter still has one face.

## Proposed story connections

- **CONTENT-HELIOS-WANTS**: scene 1's load is the pod that PLAY-DROPPED-POD drops (`data.raidRole === 'pod'`),
  and its hauler is Orla Fenn of the Lark.
  - Pay 200 cr when the pod reaches the Helios dock arm, with the receipt "Orla's load. 200 cr."
  - Keeping the pod stays legal.
  - Reuse Orla’s pod for this scene.
- **FX-DOCK-APPROACH**: priority 27 becomes 14. It is the 5:00 beat of the first ten minutes.
- **PLAY-ONE-OPENER**: Kessler's radio line naming 47-A at the first dock becomes
  "It'll weigh twelve-four. Bring it anyway." (speaker KESSLER, category personal).
