# The Rope and the haul

The body on your Rope is the core. The lump it grows into is the haul. The [fight sheet](../../../plans/first-hour/briefs/dir.hit-game.md) describes the wrecking ball. A [different load](weapons.md#wpn-12-what-are-hazard-totems) could reward towing in a straight line, keeping the line short or letting go early.

### ROPE-01 What does F do?

**Decision.** One press attaches. The next lets go on that simulation step, even mid-hit, mid-roll or inside a telekinesis box. A press during a world stop counts on the first live step. A menu press stays in the menu. A separate power could charge the load while you fly and leave you free to let go whenever you like.

**Why.** You choose the instant. A delay here takes the shot away from you.

**Check.** Double-press fast, press on a dead target, press during a stop. The line is gone in the next picture each time.

**Now.** `src/systems/tetherGameplay.js` handles the press and immediate release. Keep deliberate release and re-grab separate from a broken line.

**Picture.** No

### ROPE-02 What can the Rope hold, and what if it is too heavy?

**Decision.** Weight changes the move. At or below the pilot’s mass the load swings. Between one and three times that mass both bodies move. At three times the mass or above, or when bolted down, the load acts as an anchor. Try 390 units of reach with clear sight and 0.6 seconds of warning before an overloaded line slips and pays out. The pilot should have time to act before losing the load.

**Why.** One rule about weight teaches the whole universe.

**Check.** With a 35 t Hitch, try a 10 t crate, a 60 t Reaver, a 150 t Bruiser and a wall. Expect TOW, TUG, ANCHOR and ANCHOR.

**Now.** [The shared mass comparison](../../../src/core/flight/lineRelation.js) informs handling, camera and accessible labels. The overload and refusal work landed in PLAY-ROPE-NO-SILENT-NO-SLIP and PLAY-ROPE-NO-SILENT-NO-WORDS.

**Picture.** No

### ROPE-03 Which body does F pick?

**Decision.** Take the object under the presented pointer. Forgive a near miss or a recent crossing on empty space. A new direct hit wins even under a stationary pointer. A small mark shows the candidate. Keep it on the same body through the press or explain why it is gone. A gun lock can stay elsewhere.

**Why.** Give a hand that is a moment late a chance to catch up. A key prompt on every rock makes a free move look scripted.

**Check.** Ten grabs in a round-8 crowd. Every wrong pick is a bug.

**Now.** Use the 48 CSS pixel edge in `src/systems/tetherAcquisition.js` and the short crossing history in `src/ui/worldObjectInteraction.js`. Test the moving pack through the worker before tightening either.

**Picture.** Yes: P4

### ROPE-04 What if there is nothing to catch?

**Decision.** A dry click, the drum kicks and settles, and the tag says why ("Too far" only when it was too far). No fake line flies out.

**Why.** A silent no feels like a broken key.

**Check.** Press F at empty floor, muted. You can see that it heard you.

**Now.** `src/ui/masslineHud.js` displays a denial at the attempted catch. Check the reason with sound muted.

**Picture.** No

### ROPE-05 How long is the swing?

**Starting point.** Swarm winds a moving load of up to two pilot masses in or out to 90 WU at 69 WU/s. One touch of the reel takes over for the rest of that catch. Adventure leaves the length to the pilot.

**Why.** A familiar radius helps the first swing. A rock caught at 35 used to circle the ship just out of reach of every enemy. With the Crucible the distance is the decision. It keeps its caught length. On a pilot blast or a held pot, 132 WU between centres is the start of the safe part of the shock wave. A bowed cable can still leave you inside the burn. In [the starting room](../../../test/first-crucible-flight.test.mjs) Hitch can shoot until the crack, catch just outside the rim, hold forward and left and cut a second later. The dashed path should show the exit even when another body is touching the load and falling behind. A crossing or a return can still hit it.

**Check.** Compare [the short and long catches](../../../test/rope-swing-length.test.mjs). The pot stays at 74 or 160 WU while the crate moves to swinging length. A long, loaded cut can throw the pilot as well as the load. A slack cut can be exactly the right time to let go. Look at the [cable](../../../test/massline-cable-surface-live.test.mjs) and [feel the difference on a pad](../../../test/gamepad-hero-rumble.test.mjs).

**Now.** `_windFor` and `_windIn` live in [tetherGameplay](../../../src/systems/tetherGameplay.js). Ranger reach and extra payout for large hauls are tuning ideas.

**Picture.** No

### ROPE-06 What sticks?

**Decision.** The ordinary haul takes the heaviest piece of each dead hostile ship, one seat a ship. It sticks when the haul breaks the ship, or when the haul touches a loose wreck that is at least 20 ticks old and weighs 4 or more, whoever killed it. Rocks, crates, shards, drones, bosses, mission or cargo bodies and anything another tool holds are excluded. A wreck that just left a haul waits 120 ticks.

**Why.** Recognising the ships that came for you makes the ball personal. The [Gravity Core](../../../test/gravity-haul.test.mjs) draws their wrecks from 160 WU and keeps a 90-tonne tow. Its pull grows by up to half. A loaded throw takes the inner well along. A nearby ship bends inward. The ball keeps the course the pilot gave it, and a solid hit can carry through a second ship. On a miss the wrecks leave with the core’s velocity.

**Check.** A gun kill and a frozen kill both stick. A crate can start a ball and never joins one. Try an empty and a loaded core at the same speed. Check a hit by an outer wreck as well as a hit down the middle. In Big Swarm, the towed Gravity Core can also take one actual wreck fragment per step on contact, after the pilot's catch and full hulls. Each piece needs 20 ticks and 4 t. It buys only its own mass, pays no second kill and waits 120 ticks after shedding. Tiny fragments and protected cargo stay loose.

**Now.** SIM-HAUL-STICK owns pickup. SIM-HAUL-HITS supplied the contact it needs.

**Picture.** Yes: P2

### ROPE-07 How is the lump built?

**Decision.** One physical body. The core gains one round collider per wreck. No joints, springs or second bodies. A wreck sits at the nearest distance along its hit direction that clears everything aboard by 0.8 of their summed radii. Try the hit angle, then 30 and 60 degrees either side. The closest seat wins, ties to the first tried. It eases in over 6 ticks and keeps its own picture, paint and scars.

**Why.** Joints trail, rattle and cost time. A lopsided fist of real ships is the look.

**Check.** Eight aboard dragged past a crane pillar: no jitter, nothing left behind. Follow one broken fin through a full lap.

**Now.** The seat search is in `src/data/haul.js`. `src/systems/haul.js` rebuilds the compound body and keeps each wreck in its seat.

**Picture.** Yes: P2

### ROPE-08 How heavy does it feel?

**Decision.** Felt mass is `core + (max(core, 0.75 × pilot) − core) × min(count, 6) / 6`. A 10 t crate on a 35 t Hitch feels 10, 18.125 and 26.25 t at zero, three and six aboard. A heavier core keeps its own mass. Preserve engine authority as the load grows.

**Why.** The pilot can feel a growing load and still steer. A pair of Wasp wrecks leaves the Gravity Core at 90 t on the line, with its original turning inertia. The same core flies at 110.8 t on release. At 155 WU/s the empty one leaves a Reaver alive. The loaded one breaks two in succession.

**Check.** The owner's hands at one, four and eight. If eight feels like four, change sway and sound before mass.

**Now.** `haulFeltMass` in `src/data/haul.js` uses the pilot’s live mass. Judge it during the turn and again as the weight comes off.

**Picture.** No

### ROPE-09 What does it break?

**Decision.** A hostile that is not a boss, when they close at 45 or more, the haul moves at 45 or more, and the ship weighs no more than the haul's strength. Strength is the core, counted between 24 and 40, plus the living mass of every ship aboard: half of it on the Rope, all of it let go.

| Aboard | On the Rope | Let go | What it teaches |
|---|---|---|---|
| Nothing, a crate | 24 | 24 | Breaks Wasps, Darts and Lancers. A Corsair bounces it. |
| Two Wasps | 40 | 56 | Breaks a Corsair while held. |
| Three Wasps | 48 | 72 | A Reaver (60) holds. Let go and it breaks. |
| Corsair and two Wasps | 58 | 92 | Two short of a Reaver on the Rope. |
| Eight Wasps | 88 | 152 | A Bruiser (150) breaks, but only let go. |

**Why.** Letting go is stronger, so the best moment is also the best move. It is never exactly double.

**Check.** The Corsair, Reaver and Bruiser at the ends of rounds 2, 3 and 4 each teach one line of the table without words.

**Now.** SIM-HAUL-HITS landed the contact rule. A calculation alone cannot show how the impact feels.

**Picture.** No

### ROPE-10 What do ships weigh?

**Decision.** Swarm weights in `src/data/swarmCharacter.js` include Wasp 16, Dart 20, Lancer 24, Corsair 36, Reaver 60, Warden 96, Lawman 140, Bruiser 150 and Anchor 420. The haul needs a chance to break a Bruiser before the general collision rule treats 150 and over as a wall. Changing that threshold globally would also affect ordinary collisions.

**Why.** At 160 the advertised trick against the Bruiser fails by eight tonnes.

**Check.** Spawn round 4's Bruiser, read its mass, hit it with eight aboard.

**Now.** `src/data/swarmCharacter.js` has a 20 t Dart and 150 t Bruiser.

**Picture.** No

### ROPE-11 How much speed does it keep after a break?

**Decision.** On the Rope, 0.85 of its speed each time. Let go, the larger of 0.85 and its own true mass divided by its mass plus the ship it hit. Start with 0.85 in both cases. Introduce the released rule after the owner tries the first swing.

**Why.** Under a flat 0.85 a throw at 150 breaks eight ships whether it carries three or twenty, and the wider ball stops sooner. Greed must pay at the moment it is cashed. By arithmetic the new rule gives about 8, 11, 16 and 26 breaks at 3, 8, 12 and 20 Wasps aboard.

**Check.** Throw three, then twelve, into the same crowd at the same speed. The twelve goes visibly further.

**Now.** SIM-HAUL-HITS uses 0.85. SIM-HAUL-RETENTION owns the second half.

**Picture.** No

### ROPE-12 What does greed cost?

**Decision.** On the Rope, meeting a machine, boss or too-heavy ship at 90 or more shakes off the three outermost wrecks: one on Matinee, four on Late Show, five on No Refunds. A wall is everywhere you swing, so it takes only one ship for every three aboard and never strips a haul of one or two (23 Dec: the first real flight lost every small haul to a scrape). At most once every 30 ticks. Off a ship or boss they scatter and can be caught again. From round 3 a wall, a machine or a lit Dart takes them for good, and from round 7 a Lancer's shot takes one: they break up 20 ticks later and pay nothing.

**Why.** The loss is always the pieces you can see hanging furthest out.

**Check.** The player winces before the wall, not after.

**Now.** Partly — three come off on every stake, or a third of them at a wall, and a wall or a machine takes them for good from round 3 (SIM-HAUL-KNOCKS). The other counts come with SIM-STAKES-KNOW-THE-HAUL. The Dart and Lancer half waits for the owner's yes (row SIM-ENEMIES-CONTEST-THE-HAUL).

**Picture.** No

### ROPE-13 What happens when I let go?

**Decision.** The haul leaves along its own path and hits with its full weight. You can catch it again with F. A small launch along your ship's own path can make the moment you lose the load feel good, even if the load misses.

**Why.** The world does the throwing, so a hit is yours. A miss is a pass to yourself.

**Check.** Try a slack drop, a hard straight tow and a fast swing. Draw both paths just before release. Did the pilot gain room to escape? Did the load keep going where they sent it? Try a second quick catch to see if tapping F buys free speed.

**Now.** `_launchOffLine` in `src/systems/tetherGameplay.js` uses angular speed. At the standard multiplier the cap is the smaller of 45% of ship speed and 130, scaled from a quarter to full after half a lap. A straight tow can pay zero at cruise. A small boost for sustained towing is worth comparing. The load's flight and recapture live in `src/systems/haul.js`.

**Picture.** No

### ROPE-14 When does it burst?

**Decision.** At the first of: a wall, machine, boss or ship too heavy for it; on its way out, 300 to the side or 190 above or below the pilot, tested as `Math.hypot(dx / 300, dz / 190) >= 1` (let go further out than that and flying in, it keeps its flight); 150 ticks; or, once it has broken at least one ship, the moment it drops under break speed. **A throw of two or more goes off among the enemy instead:** after its first 12 ticks, once nobody is left ahead for the whole of it to run into, it bursts at the spot on its path from which its ships reach the most enemies soonest. Every ship within reach of an enemy goes for that enemy, one each, at the haul's speed plus 150, leading it as it moves and turning at most 60 degrees off its seat. The others leave along their seats at the haul's speed plus 90. All of it uses the speed from before a hard contact. Use the current threshold even if it is tuned down to 30. A slow miss gets the ordinary flight.

**Why.** Without it, a good throw goes harmless in about a second and drifts. Plow, plow, plow, spray is the ending the throw earned. Bursting only at the edge of the picture sprayed empty floor: over 18 flown throws the ships of the burst broke one enemy between them.

**Check.** Throw left, right, up, down and diagonally. Every burst lands inside the picture.

**Now.** Live — `_fly` and `_burst` in `src/systems/haul.js`, numbers in `src/data/haul.js`. A burst of three or more that has hit a ship also holds the world for a breath (`src/systems/heroBeat.js`).

**Picture.** Yes: P3

### ROPE-15 How big can it get?

**Decision.** Eight. After the owner's yes: two more for each boss beaten this run and two more for each rank of Long Reel, never above 20. At the cap the ratchet hits a stop, and the next ship is flung away instead of sticking.

**Why.** A full ball stops collecting and starts bowling. The player hears it is full.

**Check.** Ask "is it full?" with no number on screen.

**Now.** `haulCap` returns eight. Growth waits for the owner’s swing decision.

**Picture.** No

### ROPE-16 What protects me, and what does it block?

**Decision.** Your own haul never damages you, on the Rope or for 90 ticks after. The bump stays. Shots stop on the first wreck they meet, and pass through real gaps. Stuck wrecks cannot be damaged until the burst. A haul and a wreck that may stick to it never hurt each other. Your own shots leave through your haul.

**Why.** A shield you built, with holes you can see.

**Check.** Hide from a Lancer behind five aboard, then turn the gap toward it.

**Now.** Partly — impact (SIM-HAUL-HITS), shots and all other damage (SIM-HAUL-KNOCKS). A beam stops on the core only and passes through what is stuck to it.

**Picture.** No

### ROPE-17 What can the other tools do to it?

**Decision.** Your own box, Pull, Shove, Pin and Plow do nothing to a held haul. One exception: a telekinesis throw that touches it lets the Rope go and throws the whole lump as one body. A flying haul is an ordinary heavy body that every tool moves.

**Why.** Tools should never take the ball apart by accident.

**Check.** Box half a haul and throw: all of it goes, once.

**Now.** `test/haul-tools.test.mjs` covers a held haul, a bare crate and a boxed outer wreck. The Flail pair keeps the load on the Rope.

**Picture.** No

### ROPE-18 What does it keep between rounds?

**Decision.** The haul stays on the Rope through the breath, and you open the next round by throwing it. The round-start cut applies only to a line tied to the room or to something heavier than four pilots. A real cut, a new room or the end of the run drops it with no burst. It is never saved. A resumed run says "Rope starts clear."

**Why.** The best opening shot is the one you built last round.

**Check.** Carry five through a card pick. Same ships, same seats, same paint.

**Now.** `test/haul-carries-over.test.mjs` exercises the next round and the release.

**Picture.** No

### ROPE-19 How does it read?

**Decision.** The lump is the meter. No bar, number or ring, and nothing is ever drawn over it: the pointer's grip stays on the Rope, just short of the lump. Every hull aboard, and the core once it carries one, wears the Plow's amber edge, so dead dark ships still read on a dark floor. At 3, 5, 8 and 12 aboard a stencil word stamps beside it for 0.8 s: LITTERING, LARCENY, PIRACY, ACT OF GOD. A burst that hits stamps the biggest word it earned, once. A throw that hits nothing gets no word, no big sound and no stop. No words in Adventure, where those are real crimes.

**Why.** Each word is what the pilot would be charged with, and it comes back on the sheet.

**Check.** Freeze at two, three and five aboard. A stranger can say which is biggest without the words.

**Now.** Built: `src/ui/swarmJuiceHud.js` draws the word, `src/systems/survivalAnnounce.js` gives Madame Kiln her line on eight or more. The edge is `wearHaulRims` in `src/render/haulPresentation.js`, the claw `placeGrip` in `src/render/livingPointer.js`. Not judged in play.

**Picture.** Yes: P2

### ROPE-20 What does letting go pay?

**Decision.** 3 × count² Scrap and ten times that in score, for three or more unpaid wrecks, if the throw hits a hostile within 240 ticks. Half if you did not choose to let go. One claim a release. Catching it again cancels the open claim. A wreck pays once. So 3, 5 and 8 pay 27, 75 and 192.

**Why.** The square is the temptation, in money.

**Check.** Reuse six paid wrecks plus two new ones: no pay.

**Now.** Not built — row SIM-HAUL-PAYS open, waits for the owner's yes.

**Picture.** No

### ROPE-21 What happens when it hits something it cannot break?

**Decision.** The wrecks pile in one after another, nearest first, one every 3 ticks. A boss loses 4 % for each, 30 % at most and never past its current stage. A big ordinary ship loses strength divided by mass: 72 into a Bruiser is 48 %. The Maw's open mouth and the Wing have their own rules (BOSS-03, BOSS-04).

**Why.** A train hitting a wall, carriage by carriage. Two throws of three leave the Bruiser on 4 % and one shot finishes the joke.

**Check.** Eight aboard into a boss: eight separate blows, one world stop.

**Now.** Not built — row SIM-HAUL-PILES-IN open, waits for the owner's yes.

**Picture.** No

### ROPE-22 What is the house ball?

**Decision.** In the Foundry a ball of dead ships hangs by a chain from the roof near the start. Centre (142, 199) (start: move it if it meets a machine or a lane), radius 40, solid. Three links. Each let-go haul of three or more that hits it breaks one. On the third it drops 60 from you, away from the nearest wall, with eight aboard. F takes it. Once a run. Kiln: "That's mine. That's coming off the deposit." The near edge is about 114 WU from the start. Keep it outside the 108 WU first swing.

**Why.** At (104, 188) its near edge is 86 from the start and the first swing reaches 108, so the trophy would hit the lesson. At (142, 199) the edge is 114.

**Check.** From the start, swing a crate at 90 both ways with no contact. Then reach for it on purpose.

**Now.** Not built — rows FX-HOUSE-BALL and SIM-HOUSE-BALL open, wait for the owner's yes.

**Picture.** Yes: P8

### ROPE-23 Whose ships are in it?

**Decision.** Yours. The ball is made of the last eight ships you lost, newest on the side you can see from the start. The right hull first; the right paint if a small paint key is stored. Same strength for everyone.

**Why.** After ten runs the thing hanging from the roof is your own history.

**Check.** A player on run three points at their own wreck.

**Now.** Not built — row CONTENT-BALL-IS-YOURS open.

**Picture.** No

### ROPE-24 Does the haul work in Adventure?

**Decision.** Yes, the same law without the words. In the Pit you throw it. Out here you also drag it home and a dock buys it: hostile wrecks sell off the lump, and the mission crate stays yours. A sector jump drops the lump. The core crosses.

**Why.** Same hand, new reason. Being slow, visible and rich is the risk.

**Check.** Tow three wrecks and a crate into dock. Two kinds of pay on one slip.

**Now.** `test/haul-adventure.test.mjs` and `test/haul-home.test.mjs` exercise carrying and sale.

**Picture.** Yes: P20

### ROPE-25 What happens to the old rope systems?

**Decision.** One owner keeps the seats and settles a haul impact. Preserve independent Plow rocks, plain crates and the velocity of a released wreck.

**Why.** Two ideas of "wrecks on the Rope" would settle one hit twice.

**Check.** One place in code answers "what is aboard?"

**Now.** `src/systems/haul.js` owns membership. `src/combat/ploughFlight.js` still has work for independent projectiles.

**Picture.** No

### ROPE-26 Does anything help me aim a throw?

**Decision.** A dotted line, 4 on and 4 off at 35 %, starts at the load and shows where it leaves if you let go now. A ship that throw would really break warms at the rim. Below break speed there is no line. It never bends the throw, and shortens when a wall is in the way. If it looks like clutter in play, it goes.

**Why.** Orbiting and letting go is a judgement you can learn, not a timing exam or an autopilot.

**Check.** Let go wide on purpose. Follow the main body and then the fragments. If something dies, could the pilot tell what reached it and repeat the shot?

**Now.** The preview shows the direct path (`test/throw-aim-read.test.mjs`). The burst in ROPE-14 can choose both the moment to scatter and targets for individual wrecks. Compare the same release with the fragments flying straight out from their seats. A visible area effect could also reward a near miss.

**Picture.** Yes: P1
