# The first run

What a new pilot meets, from Launch to the first Run Over. Moments and timings are in [experience](../experience.md).

### OPEN-01 What is on screen before flying?

**Decision.** The ready ship fills the hangar. **Launch Round 1** has focus. **Choose ship & gun** is available from the first visit. A pilot can fly the Hitch immediately or swap to the Shiv or Mule and see the fitted weapon change. Save rooms, terms and bets for later runs. Keep the loading card to flying, firing and using the Rope.

**Why.** A new pilot can tell a plough from a racing wing before learning a single stat. Choosing can wait until the second run.

**Check.** Launch in two presses. From a fresh profile, also try picking the Mule, swapping guns, returning to the hangar and launching that exact fit.

**Now.** Quick launch and optional fitting share the first screen.

**Picture.** No

### OPEN-02 What is in the first frame?

**Decision.** Open above the hearth, looking through the ship toward the press. The gate stands on the right. Put the 10 t crate and the glow of the Crucible between ship and gate. Give control from the first frame. Steering brings the camera down. Holding still to shoot steadies the drop long enough to point, fire and catch the same thing. Reduced motion, Chase and the pilot’s chosen zoom take precedence.

**Why.** See how big the room is and where trouble will come from. When the gate leaves the frame its light and grind keep the warning on the right.

**Check.** [Shoot twice and tap F](../../../test/foundry-opening-camera.test.mjs) at the melt without moving the pointer. Repeat halfway down and with the neighbouring crate in view. Try thrust, chosen zoom and sustained fire separately. The room should settle back into the fight, with the pointer still under the player’s hand.

**Now.** Live in the Foundry. The arrival framing supersedes the hard cut in PLAY-FIRST-FRAME-CLOSE. Keep its close combat distance.

**Picture.** Yes: P8

### OPEN-03 Where does the first pack wait?

**Decision.** Give the first three Wasps space to fly into a swing from either direction. The other seven gather behind. The [gate](../../../src/systems/foundryGate.js) handles the short hold. Gunfire, a power or leaving the pocket can end it early. Relaxing the hold and giving a ship permission to shoot at an idle pilot are separate choices.

**Why.** Both turning directions should offer a deliberate hit and leave room to miss.

**Check.** Try a deliberate catch clockwise, then restart and swing the other way. A well-aimed arc can reach a Wasp from either side. An early release should be able to miss. Also watch a hesitant pilot, one who fires straight away and one who misses the crate. Can each see trouble coming, steer clear and try again? Can they tell what *they* made happen? A chain reaction that wins the fight for them or kills them before they can respond fails either way. If the start drags, change the approach, the warning or the swing path first. Never add ships to meet a time-to-action target.

**Now.** On [seed 4242](https://github.com/coldshalamov/SpaceFace/actions/runs/52978430631) the front three reached (−62, −47), (−84, +32) and (−76, −28) relative to the start at tick 384. A movement tap left the same ten ships as waiting did. The parked pot cost them no health. The live positions can vary as they dodge or bump each other.

**Picture.** No

### OPEN-04 What must be out of the way?

**Decision.** Keep a bare crate’s first swing clear and the second catch within the same view. Check the path with an actual hull. In the current layout the crate sits about 96 WU away and the engine about 140. The crane, rocks and house ball can frame that space without spoiling the first arc.

**Why.** A crate the player can find by feel is a good starting point. A marked engine, rock or fighter under the pointer deserves the same reliable catch.

**Check.** Try F at the start, then [aim explicitly at the engine](../../../test/first-crucible-flight.test.mjs). Switch aim between engine and crate. A distant gun lock should leave both moves available.

**Now.** The [spill crate](../../../src/data/foundryArenaPlan.js) is live. The [first engine](../../../src/systems/hazardTotems.js) waits until a catch, a crack or a knock of one radius. The [matched runs](../../../test/helpers/swarmCrucible.mjs) include a plain throw, a clean miss and a blast inside the safety margin.

**Picture.** No

### OPEN-05 Which words teach the Rope?

**Decision.** Offer a line by the crate after two seconds if useful. Follow what the player actually points at or holds. A crate can teach a swing and a loaded release. A hot engine can teach cracking, trailing fire and blast distance. A warning that the line is too short takes the same space as the throw cue.

**Why.** A prompt about the crate while the pilot is towing a bomb teaches them to ignore advice. A hard throw earns its force from speed and load. Let the impact show how much.

**Check.** Turn hints off for one approach, then watch a fresh pilot with them on. If the swing is hard to find, compare where the crate, the ship and the pack sit before adding more words.

**Now.** The [lesson table](../../../src/data/swarmTeaching.js) gives each object a turn at the same pin. [The display](../../../src/ui/swarmTeaching.js) reads the live catch, held tool and controls. A late Rope lesson can come back in rounds two and three. An incoming lesson Dart gets priority.

**Picture.** No

### OPEN-06 When does each tool appear?

**Decision.** Every tool works from the first second. Its slot shows in the round that needs it, or when you press its key: Rope 1, Telekinesis 2, Shove 3, Pull 4, none in 5, Bomb 6, Pin 7, Plow 8, target lock 9. One line each, beside the problem it solves, gone when you do it, never repeated on that profile.

| Round | Line |
|---|---|
| 2 | "Drag {key} — box them." on mouse. "Tap {key} — box them." on pad or touch. |
| 3 | "{key} — send them back." |
| 4 | "{key} — bunch them." |
| 6 | "{key} — stick it. Press again." |
| 7 | "{key} — stake one." |
| 8 | "{key} — gather. Let it go." |
| 9 | "{key} — your guns lead it." |

**Why.** Hidden, never locked. The round is the lesson.

**Check.** Press 5 in round 1. The Plow works and its slot stamps on for good.

**Now.** Yes — slots by round (SIM-TOOLS-ARRIVE) and these lines (`src/data/swarmTeaching.js`), each gone for good once done. Until the Rope has latched once, it keeps rounds 2 and 3. Telekinesis waits 12 s and for an empty Rope.

**Picture.** No

### OPEN-07 How is a new pilot protected?

**Decision.** Damage taken starts at 35 %, 45 %, 55 %, 70 % and 85 % on the first five runs and climbs to nearly normal by round 4. A bought hull step is worth about one run of that fade. Runs are counted by rounds reached, not launches. It is never announced. The other half of the kindness is placement (OPEN-03).

**Why.** A first death at 0:40 teaches nothing.

**Check.** Four new players in five last three minutes on run one.

**Now.** Built — `src/data/swarmFeelProfile.js`.

**Picture.** No

### OPEN-08 How long may a banner be?

**Decision.** Nothing over five words in the first 20 seconds. A round-1 banner is the round's name. A line that no longer matches the scene disappears.

**Why.** The player is flying.

**Check.** Read every word shown in the first 20 seconds aloud: under five seconds.

**Now.** Partly — round names are live in `src/data/swarmCourse.js`. Row PLAY-OPEN-QUIET open.

**Picture.** No

### OPEN-09 What does the first breath show?

**Decision.** The first earned hand gives a new pilot three ways to approach the next pack. Offer the gun, Long Reel and a Mind card. Bank extra levels for later. The purchased Extra Card grants a second hand at the first break.

**Why.** The first upgrade has to be felt, not read.

**Check.** Hide the text. A watcher matches the card to the next volley.

**Now.** `runSession._drawPilotCards` deals the hand. Check the real break with `test/swarm-first-hand.test.mjs` and what changes when the selected card reaches combat.

**Picture.** No

### OPEN-10 What if launch fails?

**Decision.** The message is the only thing on screen, in plain words, with Try again. A second failure offers the last breath's checkpoint and Quit.

**Why.** A stranger gives a broken launch one chance.

**Check.** Break a file on purpose. One readable sentence, one key.

**Now.** Not built — row PLAY-FAILED-LAUNCH-READS open.

**Picture.** No

### OPEN-11 How does Adventure teach?

**Decision.** By handing you a job that needs the thing. At most three key hints in the first ten minutes. A pilot who already knows the Rope from Swarm gets none.

**Why.** The first shift is work, not school.

**Check.** Start Adventure after five Swarm runs. No Rope hint appears.

**Now.** Partly — the opening job is live. Shared "you know this" memory is per profile verb in `src/data/swarmTeaching.js` only.

**Picture.** No
