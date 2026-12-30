# The first run

What a new pilot meets, from Launch to the first Run Over. Moments and timings are in [experience](../experience.md).

### OPEN-01 What is on screen before flying?

**Decision.** The ready ship fills the hangar. **Launch Round 1** has focus. **Choose ship & gun** is available from the first visit. A pilot can fly the Hitch immediately or swap to the Shiv or Mule and see the fitted weapon change. Save rooms, terms and bets for later runs. Keep the loading card to flying, firing and using the Rope.

**Why.** A new pilot can tell a plough from a racing wing before learning a single stat. Choosing can wait until the second run.

**Check.** Launch in two presses. From a fresh profile, also try picking the Mule, swapping guns, returning to the hangar and launching that exact fit.

**Now.** Quick launch and optional fitting share the first screen.

**Picture.** No

### OPEN-02 What is in the first frame?

**Decision.** Open above the hearth, looking through the ship toward the press. The gate stands on the right. See the first ammunition between them. A thin blue pulse leaves your hull as the targeting computer wakes. Keep the pilot in control from frame one. Descend on the same bearing into the fight, putting the 10 t crate on the right between ship and gate. Steering or firing brings the camera home sooner. Skip the move for reduced motion, chase flight and a pilot's chosen zoom.

**Why.** See how big the room is and where trouble will come from. When the gate leaves the frame its light and grind keep the warning on the right.

**Check.** On a fresh overhead launch the gatehouse, press throat, several loose stones and the hearth rim fit between the instruments. Hold forward immediately, then try waiting. Both arrive close enough to point at the ship's nose and the thing to grab. The first shot, steering and pointer work during the move.

**Now.** Live in the Foundry. The arrival framing supersedes the hard cut in PLAY-FIRST-FRAME-CLOSE. Keep its close combat distance.

**Picture.** Yes: P8

### OPEN-03 Where does the first pack wait?

**Decision.** Three Wasps come through the gate and hold round the pilot at about (−84, +33), (−55, +57) and (−69, −48) from the ship, inside a bare crate's reach of 108. They fly there; they are not placed. Your first shot or power releases them. Moving or roping gives about six seconds to learn. After 20 s they come anyway. The other seven are the second rush. Today's hold is 95 from the gate, which would leave a patient player looking at an empty floor.

**Why.** Both turning directions should offer a deliberate hit and leave room to miss.

**Check.** Try a deliberate catch clockwise, then restart and swing the other way. A well-aimed arc can reach a Wasp from either side. An early release should be able to miss. Also watch a hesitant pilot, one who fires straight away and one who misses the crate. Can each see trouble coming, steer clear and try again? Can they tell what *they* made happen? A chain reaction that wins the fight for them or kills them before they can respond fails either way. If the start drags, change the approach, the warning or the swing path first. Never add ships to meet a time-to-action target.

**Now.** Partly — a gate hold is live in `src/systems/foundryGate.js`. The hold round the pilot is not. SIM-SPILL-CRATE owns the round-one approach. SIM-PACK-BY-THE-NEAR-DOOR handles later packs. SIM-SWARM-FIGHTS-ON-THE-GLASS handles their fighting range.

**Picture.** No

### OPEN-04 What must be out of the way?

**Decision.** No loose thing within 130 of the start except the crate, and nothing solid within 112, which is just outside a bare crate's swing. The house ball (ROPE-22) starts at 114. Move the loose rocks now at (−30, 175) and (−60, 345), and keep the crane drop and Escapement clear of the swing.

**Why.** The rock at (−30, 175) is nearer the ship than the crate, so F could take the wrong thing first.

**Check.** From the start, F with the pointer off everything takes the crate.

**Now.** Not built — both rocks are in `src/data/foundryHall.js`.

**Picture.** No

### OPEN-05 Which words teach the Rope?

**Decision.** At 2 s: "{key} — rope the crate." Then "Swing it into them." At three aboard, once: "{key} lets go." If stuck: nothing hit after five seconds, "Turn hard. It whips round."; crate gone, "{key} — rope a wreck. Go again."; bounced off a ship that a let-go haul would break, "{key} lets go. Hits harder." Each once a run, then silence.

**Why.** Three Wasps go from 48 to 72. That is not double, and a taught falsehood costs trust.

**Check.** Five strangers. If two miss the swing, move the crate or the pack. Do not add a line.

**Now.** Yes — the three lines are in (`src/data/swarmTeaching.js`), and a pilot no ship has stuck to gets them again in rounds 2 and 3. Lagrange and Cryo have no crate, so there it is "{key} — rope it." The three "if stuck" lines are in: each at most once a run and never after the pilot has done it, "Go again." for one six-second read, "Hits harder." only when three are aboard again.

**Picture.** No

### OPEN-06 When does each tool appear?

**Decision.** Every tool works from the first second. Its slot shows in the round that needs it, or when you press its key: Rope 1, Telekinesis 2, Shove 3, Pull 4, none in 5, Bomb 6, Pin 7, Plow 8, target lock 9. One line each, beside the problem it solves, gone when you do it, never repeated on that profile.

| Round | Line |
|---|---|
| 2 | "Hold {key} — box them." |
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

**Decision.** One hand of three cards and nothing else: one gun card, one Rope card, one that keeps you alive. Extra levels wait for the next breath. No bet, no shop, no second hand. Make the choice apparent in the next relevant move. Place a chance to use it in the formation already coming.

**Why.** The first upgrade has to be felt, not read.

**Check.** Hide the text. A watcher matches the card to the next volley.

**Now.** First pick after five kills landed in `dc1a05c351`. The card still has to explain what you will be able to do in the next fight. See FX-CARD-MOMENT-WHOLE.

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
