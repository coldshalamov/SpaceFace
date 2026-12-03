# DIRECTOR-BRIEF: the game hiding in here, what is wrong with it today, and the order we fix it (2026-12-02)

**Who wrote this:** the director the owner brought in on 2026-12-02 to run the last stretch of development.
**Who it is for:** Codex and every other seat. **Standing:** where this page or a plan marked
`Director's cut · 2026-12-02` disagrees with an older plan in this library, this page and the marked plan win.
`design/overhaul/00_RULINGS.md` still overrides everything.

Read this page fully before picking work. It is short on purpose. The plans it names carry the detail.

---

## 1. What this game is when it is good

**A space brawler where everything has mass.** You are one small tug inside a huge working foundry. You cannot
out-shoot the pack. You **out-throw** it. You put a rope on something heavy, you swing it, you let go, and physics does
the killing: a Wasp bowled through its own formation, into a press that happened to be coming down.

The whole game is one sentence a stranger says out loud while watching: **"Did you see what that just did?"**

Everything a player loves about it comes from one loop, and every plan is judged by whether it makes this loop bigger:

| Beat | What the player feels | What must be on the glass |
|---|---|---|
| **Latch** | "Got it." It never refuses (R12). | The Line snaps taut in one frame. The body lights. One word: TOW, TUG or ANCHOR. |
| **Swing** | Weight on a rope. The load building. | The Line thickens and brightens with load. The towed body leaves a hot streak on the floor. The rope sound rises in pitch. |
| **Release** | A decision, at the right instant. | An arc on the floor shows where it will go. A clean release is heard. |
| **Impact** | "Oof." | The struck body flashes, deforms, spins end over end, sheds chunks. The floor is marked. Sound is low and long for heavy mass. |
| **Consequence** | "It kept going!" | The thrown body and the struck body are both still weapons. They hit a second thing, a wall, a machine. The room finishes the job. |
| **Payout** | "Again." | Scrap skitters across the floor and is drawn in. A chain count climbs. The house lights answer (CX-159). |

Two more things make it a game people show each other:

- **The room is a machine that kills.** A press bites what you throw into it. The furnace shoves. Freight runs through. A kill
  by the room pays more than a kill by a bullet, so a good player stops shooting and starts arranging accidents.
- **A host with taste.** Madame Kiln runs the Pit. Each round has a name that is a promise and a twist that is a joke
  with a punchline. She is dry, never loud, and never explains.

## 2. What is wrong today, from the real frames (2026-12-02, the owner's laptop, 1280×720)

These are not opinions. Each line names what the frame shows. Frames: `.devshots/play-route/source-720-d3d11-after-cook-receipt/`.

1. **You cannot see the actors.** In round 1 the player's ship is about 50 px long and a Wasp is about 25 px, on a
   1280×720 picture. The fight is specks on a floor. Cause: Swarm widens the camera by √1.6 on purpose
   (`src/render/tabletopPolicy.js:1571`). No plan owned size on screen. **CX-019 now does.**
2. **The Foundry's light flattens it.** The hall itself is right: enclosed, large, with authored racks, gantries and
   conveyors, and round 1's door on camera (the owner's directions of 2026-11-30, all kept). But every frame is one
   orange wash. On the owner's graphics chip the "light" on the floor is a set of soft round glowing discs laid over
   the plates (`src/render/arenaSets/foundrySet.js`), the machines and the floor sit at the same brightness, and the
   start pocket shows open floor with nothing that says press or danger. **CX-181 relights it and stages the start.**
3. **Nothing touches the floor.** No body casts a shadow. Ships and rocks read as stickers. **CX-181 §5.**
4. **The picture arrives twenty times a second.** Swarm's first fight: 20.1 pictures a second. Adventure's opening:
   15.6. The main thread spends 37 ms on each one. **CX-001 is rewritten around this.**
5. **The first boss cannot be beaten by a perfect robot.** Iron Maw only takes damage from a live Detonator Dart thrown
   into a circle 14 WU wide, during one window, and it spits anything else back at you. Codex's pilot: 8 latches,
   2 good throws, 0 feeds in 75 seconds. A stranger at a show will quit here. **CX-113 redesigns it.**
6. **The interface is strong in places and weak in four.** Every screen on the Swarm route was photographed from
   today's tree and its code read. Strong: the title's still picture, the Swarm setup screen, the "Pick one" cards,
   the Fatal blow panel on Run over, the HUD's design (the owner: "do NOT redesign: polish the same idea"). Weak:
   - the title replaces its good still, within seconds, with a nearly black top-down replay (CX-131);
   - the HUD's event plate lands on the chain chip, the player's ship can vanish under the instrument panel, and the
     screenshot bench could not see the HUD at all (CX-138);
   - Run over has an empty right half whenever the player did not die, including a win (CX-024);
   - the setup screen prints the word `level` where a stat's number belongs (CX-106).
   Each of those plans now ends in a **Director's review** that says what stays, what is weak, why, and the exact
   fix. Some 2026-12-01 plan text would have rebuilt good screens; those parts are marked void.

## 3. The idea that unlocks the rest: beauty and speed are the same move

The old plans treat "make it look better" and "make it faster" as a trade. For this game they are one job.

**Why the frame is slow.** The draw step costs the same 22.4 ms in a closed hall with ten Wasps as it does in open
space beside a station. So the cost is not how much is in the scene. It is how a frame is built: a general scene
walk over every object every frame, a readiness check wrapped around every single draw
(`unreadyDrawGuard`, `src/render/bloom.js:1789`), light computed per pixel at run time for lights that never move,
high-range colour targets and a stack of full-screen passes on a chip that shares its memory with the processor, and
a large web-page interface composited on top.

**Why good games run smooth on the same laptop.** They decide the room once, before the game runs. Light from
lamps that never move is stored in a texture. A room is a handful of large pre-joined meshes. Fifty ships of one kind
are one draw. The frame has two or three full-screen steps. None of that looks worse. It looks **better**, because
stored light can be as rich as the artist wants: soft bounce, long shadows, warm pools on worn steel, all free at run
time.

**So the rule for this run:** *compute at build time, not at frame time.* The lit Foundry of the reference pictures
(`OWNER-IMAGES.md`, and the three reference stills the lead keeps locally) is cheaper per frame than the grey box we
draw now. CX-181 (the room), CX-001 (the frame) and CX-182 (marks and shadows) are one piece of work seen from three
sides.

## 4. Seven promises for the first ten minutes

The owner will hand this to strangers. These are the bar. Each has an owner plan and a number.

| # | Promise | Number | Owner plan |
|---:|---|---|---|
| 1 | **The throw is the star.** | First throw within 20 s of first control. Through rounds 1-5, a kill by thrown mass or by the room at least every 10 s on average. Room-or-throw share of kills ≥ 50% (today: 0% by the scoreboard). | CX-106, CX-010, CX-012 |
| 2 | **You can see it.** | The player's hull never draws under 7.5% of the picture's height and is the easiest thing to find in any frame: lit trim, a work light, a shadow under it. Every body has a shadow on the floor. The frame is not tightened (CX-019's review). | CX-019, CX-015, CX-181, CX-182 |
| 3 | **The room is a real place and a weapon.** | Standing at the start, one screen shows: the furnace mouth, two presses, a door, and something to throw. Three different room kills are available within 700 WU of the start. | CX-181, CX-012 |
| 4 | **Sixty.** | 60 pictures a second at the default Video setting (1280×720, Balanced) on the owner's laptop through Swarm rounds 1-10. Never a picture later than 33 ms. | CX-001, CX-003 |
| 5 | **Every round is a joke with a punchline.** | Rounds 1-5 each teach one verb by making it the easiest way to win. A first-time player clears round 3 in ≥ 8 of 10 seeded bot runs with ordinary aim, and beats Iron Maw in ≥ 6 of 10. | CX-106, CX-114, CX-113 |
| 6 | **One more run.** | Run Over → control in ≤ 3 s. | CX-024 |
| 7 | **The interface is professional on every screen.** | Each screen's Director's review is applied: the named faults are gone, and nothing it lists as strong has changed. Every touched control is walked on keyboard, mouse, pad and touch. | CX-131, CX-138, CX-144, CX-024 |

## 5. New ideas this brief adds (decided; build them where their plan says)

Each is cheap for the frame and large for the feeling. None breaks a ruling: no screen shake, no time stop, no rings,
calm until touched, one world clock.

1. **The first kill makes the first ammunition.** A dead Wasp leaves a wreck you can rope. Round 1 teaches the throw
   with no words: shoot one, the prompt appears on its wreck, throw it at its friends. (CX-106 §Round 1.)
2. **The loaded Line.** Already shipped, and good: the rope runs cyan to amber to red with its load, hums higher as it
   loads, and turns pale gold while the release window is open. What is missing is a number for whether throws
   land. (CX-010.)
3. **The game helps you choose the moment, never the direction.** Shipped: a press near the right instant releases
   on it, and the aim target snaps to the nearest body. A thrown body goes where physics sends it. If the bot's
   numbers say throws miss, those two shipped windows widen on Easy; nothing ever steers. (CX-010.)
4. **The struck body carries the punctuation.** No frozen frames, no shaking camera. The flash, the sparks, the dust
   and the scar are shipped. The one thing missing is that nothing bends: a struck body squashes along the blow and
   springs back. (CX-018.)
5. **The floor remembers.** Scorch, scrape trails and dents stay for the whole run, in one draw. By round 5 the floor
   near the start tells the story of your fight. (CX-182.)
6. **The door reveal.** Before a pack arrives, the door lamps go red, the door grinds, and a long wedge of furnace
   light spills across the floor with the pack's shadows inside it. You see the shadows before you see the ships.
   (CX-181 §6, CX-106.)
7. **The house lights come up.** A run starts dark. Lamp banks switch on from the far wall toward you over 1.2 s. It is
   a show, and this is the curtain. (CX-106 §0, CX-159.)
8. **Kiln's tally board.** The gatehouse roof faces the camera and already carries a lit sign. Beside it, a lamp
   board shows the round number and one lamp for each enemy still owed. The HUD's round plate is unchanged. The
   owner's third reference is a game famous for putting its interface in the world. (CX-181 §7.)
9. **Iron Maw eats anything.** The first boss is a furnace door with engines. Feed it any thrown mass. Darts are the
   richest meal, not the only one. (CX-113.)
10. **The round ends with a vacuum.** On the last kill, every piece of scrap in the room streams to you with a rising
    tick. (CX-106 §Breath.)
11. **Picks never interrupt a fight.** The shipped "Pick one" screen already banks picks and offers "Later". Hold that
    as a rule: it never opens by itself mid-round, and the world never slows for it. (CX-144.)

## 5b. Strengths to protect (each was photographed or read on 2026-12-02)

| Thing | Why it stays |
|---|---|
| The title's still picture, logotype and two door cards | The best first picture the game has. CX-131 holds it |
| The Swarm setup screen | Gun, arena, difficulty, a turnable hull with a stat panel, one large Launch. One word fixed (CX-106) |
| The "Pick one" cards | Tags, tier badges, diagrams, re-roll, Later. No change to the face |
| The Fatal blow panel on Run over | It tells a player exactly why they lost |
| The HUD's design | The owner: polish the same idea, do not redesign. Three exact fixes (CX-138) |
| The enclosed Foundry hall, its layout, the gatehouse and round 1's door on camera | The owner's directions of 2026-11-30 |
| The Line's physics | Momentum is conserved, mass decides, the rope never refuses. Plans add what you see and hear |
| The five powers on 1-5, the round names, Kiln's voice and her shipped lines | Kept word for word |
| The Swarm frame | Sized so round 1's door and the Line's reach are on screen. Not tightened |
| The calm rule | Nothing attacks until touched |

If a plan in this library tells you to rebuild one of these, the plan is wrong. Say so in your receipt and do the
small version.

## 5c. The rule for replacing something that works

Two kinds of work are judged in two ways.

**Work a number can judge** (frame time, load time, a rule a test can state): climb the number. Record it before,
change one thing, record it after, keep what moves it, and never loosen the test to pass.

**Work only an eye can judge** (a camera, a screen, a light, a motion): a rewrite can pass every test and still be
worse. So before replacing a shipped system of this kind:
1. **Photograph the before.** The same seeded route, the same frames, saved in the receipt folder.
2. **List what must survive**: every behaviour of the old system a player could notice. Read the old file to find
   them. Put the list in the receipt.
3. **Build the change as an extension where you can.** A new file that replaces 700 lines of a file that worked
   needs a reason written down.
4. **Photograph the after** on the same route and lay the two strips side by side. **One capture path for both:**
   the same script, the same browser or Electron, the same graphics backend. A before from one path beside an
   after from another proves nothing.
5. **If the after is not clearly at least as good, it does not land.** Say so and keep the old code.

## 6. The order of work

`PRIORITIES.md` sets the order and wins over any "Track B, third" label in a plan's header. In one line: **two
tracks at once, and nothing below the line until both pass.**

- **Track A, work a number judges:** the frame, the tick, the wait (CX-001, CX-003, CX-004, CX-002).
- **Track B, work an eye judges:** the first route in the order a player meets it. The small exact fixes come
  first (the title, the setup screen, the HUD, Run over), then the Foundry, shadows, impact, the Line, the Iron Maw,
  the camera's proofs, and the scoring of rounds 1 to 5.
- **Below the line:** Adventure, the long game, phones, the web release, side modes. They are good plans. They wait.

## 7. How to work from a Director's-cut plan

1. **Shipped code is the starting point.** Each plan lists what already exists and where. Extend the owner file. Do
   not build a second system. **Shipped code is canon unless the plan names a real weakness in it.** If a plan and the
   code disagree and the plan does not say what is wrong with the shipped thing, the code stands and the plan is
   corrected (`LEAD-ANSWERS.md`). A `Director's review` that names a fault and gives a value is the exception: it wins.
2. **Measure with a command that exists, or build the measure first.** Every target names its command. Where none
   exists the plan's step 1 is "build the measure". A target with no measure is not done.
3. **Look at the frame.** Every visible change ends with you opening the PNG and writing one sentence per frame about
   what you see. A passing test is not a look.
4. **No new captures on a noisy machine are trusted alone.** Take three, report the median, and keep the game lock
   (`node scripts/fleet/game-lock.mjs run -- <command>`).
5. **Stop tuning the old frame.** Small trials on the present draw path have mostly been measured adverse and
   reverted (see `.devshots/converge/DAILY.md`). CX-001 says what replaces it. Do not spend another day on
   micro-trials.
6. **Questions.** `LEAD-ANSWERS.md` settles every `LEAD-QUESTION` written into this library so far. A new question
   goes into the plan's `## Open questions`; choose the plainest option that obeys the rulings, mark it `ASSUMED:`,
   and keep going.
