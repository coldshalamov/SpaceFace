# The first run

What a new pilot meets, from Launch to the first Run Over. Moments and timings are in [experience](../experience.md).

### OPEN-01 What is on screen before flying?

**Decision.** One picture, one line ("Thirty rounds. One Rope. No refunds.") and Launch. Ship, room, terms and bets arrive on later runs. The loading card shows three keys: fly, shoot, Rope. No name entry, no difficulty question. One small line says where the calm settings are.

**Why.** Nobody can choose a build in a game they have not touched.

**Check.** Two presses from the title to flying.

**Now.** Partly — the picture door landed (row PLAY-FIRST-DOOR, 5cbb7c7819). Row FX-LOADING-THREE-KEYS is open.

**Picture.** No

### OPEN-02 What is in the first frame?

**Decision.** Hard cut at camera height 160, ship at (0, 260). One 10 t crate at (−95, 248), which is on the right of the picture, on the pack's way in. The gate is out of view at x −280, so do not promise a visible door: its furnace light falls as a moving bar across the crate, and its grind is heard from the right.

**Why.** One pale ship, one loose thing, one warning. That is the whole game before a word.

**Check.** Freeze at one second. A stranger points at the ship, its nose and the thing to grab.

**Now.** Not built — rows SIM-SPILL-CRATE and PLAY-FIRST-FRAME-CLOSE open. The crate's model landed (FX-SPILL-CRATE-LOOK).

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

**Decision.** Damage taken starts at 35 %, 50 % and 70 % on the first, second and third run and climbs to nearly normal by round 4. Runs are counted by rounds reached, not launches. It is never announced. The other half of the kindness is placement (OPEN-03).

**Why.** A first death at 0:40 teaches nothing.

**Check.** Four new players in five last three minutes on run one.

**Now.** Built — row PLAY-GRACE-THREE-RUNS, 13a6b0e823, `src/data/swarmFeelProfile.js`.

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
