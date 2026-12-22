# The hit game · one fight people want to show

**What the player gets.** You start with a gun and a Rope. You swing a crate into a ship, the ship breaks and sticks to
it, and now you are swinging two. Half a minute later you are dragging eight dead ships round your own tail like a
wrecking ball, the whole crowd is backing away from you, and you have to decide: one more, or let go now. Let go and
it flies across the room, hits the big one and bursts. When you finally lose, Kiln reads out what you did and gives
you 412 years. You want to do it again, and you want somebody to see it.

**Files it touches.** This sheet touches no source. Its jobs name their own files: every group in
`plans/first-hour/fh2-jobs.json` whose id starts with `hit-`.

**Check in play.** Foundry, a new profile, rounds 1 to 6, once per landed batch. Five questions, yes or no: Did I find
my ship and the nearest enemy in one second? Did I grow a haul of three without being told how? Did letting go feel
like the best moment of the round? Did anything on the glass get in the way? Would I send that clip to a friend?

Written 21 December 2026 by the turnaround director. A review of seventeen areas, each checked by a second reader, and
a four-seat panel (publisher, producer, creative director, player) stand behind it. All four said the same thing: yes,
if there is one haul design and a person plays it before anything is built on top. Nobody has flown a haul. Feel is
unproven until someone does. Owner rulings win over anything here. **Where a job row and this sheet disagree about a
number, this sheet is right and the row is a mistake: use the sheet and say so in the receipt.**

Changed at 17:00 on 21 December after a last check against the code: fight distances (section 3), the pilot's launch and
the length of a let-go haul's flight, wrecks that cannot be damaged while they stick, the Rope at a round's start, guns
against the Maw, the deposit in thirds, the Arc Coil, where the house ball lands, and shops that sell in a fight.

---

## 1. Five milestones

A milestone ends when a person answers its question, never when its rows are done. Priority is the milestone.

| | Milestone | Priority | It ends when | If the answer is no |
|---|---|---|---|---|
| 1 | **The first swing** | 1 to 9 | the owner plays rounds 1 to 3 of a packaged build for ten minutes and is asked one thing: did you want another go? | Change once: a hit breaks at 30 WU/s instead of 45, and loose wrecks within 60 WU climb on. Play again. If it is still no by 15 January, Telekinesis becomes the pitch and the haul stays as a perk of the Rope |
| 2 | **Five strangers** | 10 to 19 | five people who have never seen it play the packaged build unhelped, one of them on a pad, and three start a second run without being asked | Two stopping at the same place outranks every row on the board |
| 3 | **The free ten rounds** | 20 to 39 | the store page is up (15 March 2027) and the free edition is public (15 May) | Move the festival, not the bar |
| 4 | **Swarm on sale** | 40 to 59 | three people take the finished box home for two evenings, and two of them start a run on the second evening without being asked | The two rounds where most of them stopped are recast and the sale moves a month. No new content |
| 5 | **Adventure's first shift** | 60 to 89 | a new pilot plays one evening in the world and comes back the next day | |

**Milestone 4 has two halves. 40 to 49 is in the box on the day it goes on sale. 50 to 59 is the first free update, about
two months later.** The box is three rooms with their thirty rounds in good order, five bosses that each fight their own
way, one of them with a Rope of its own that wants yours, the four starter hulls with a rule each, the main hand of cards, and everything the store and a stranger's computer
need. The update is the second helping: **Cellmates** (section 12), a bend for every power, the other hulls' rules, the work
ships, the Nightly.
A second wave of news sells a small game twice, and a smaller box that is finished beats a bigger one that is not. If the
first half is late, nothing in the second half may be started. Rooms two and three are flown once as a first version
(DIRECT-THE-OTHER-TWO-ROOMS) before their rounds are written. What is in them is on [the world pages](../../../design/overhaul/world/README.md).

90 and above: tidying that no player meets. Do it when a builder has nothing else that is free.

**The cap.** About forty open rows sit at 1 to 9 and under fifty at 10 to 19. The test for a row there is one
question: would the owner, or a stranger in their first ten minutes, meet it? If not, it is 20 or later. A new row enters
when one lands or leaves. A builder whose board has nothing free there takes the next lowest number. Nobody waits, and
nobody skips ahead.

**Finished work goes in first.** Code that is written and sitting unsaved in the shared folder blocks every row that needs
its files, and no player can meet it. Rows named STRUCT-LAND-... review it and land it, one group at a time. They come
before anything new.

**Nothing is built on the haul until the owner says yes.** Its pay, its boss rule, its cards, its talk, its music and
its store pictures are milestone 2 and 3 rows for that reason.

## 2. The haul

One design. Every other version, in any file, is void.

**The rule.** The body on the pilot's Rope is the **core**. A hostile ship the core breaks sticks to it. So does any
loose wreck of a hostile ship it touches, whoever killed it or froze it. The whole lump is **the haul**. The player never reads the
words core, member or combo.

| Thing | Exactly |
|---|---|
| What sticks | the heaviest piece of a dead hostile ship. One seat per dead ship. A loose wreck must be 20 ticks old and weigh 4 or more |
| What never sticks | rocks, crates, shards, drones, bosses, and anything marked persistent, mission, cargo, or held by another tool (`CLAIM_MARKS`). A wreck that has just left a haul waits 120 ticks |
| Cap | 8. After milestone 1: +2 for each boss beaten this run and +2 for each rank of Long Reel, never above 20 |
| **One body** | The haul is one physical body. The core keeps its native body and gains one round collider per wreck. A stuck wreck keeps its picture and its entity and has no body of its own. No springs and no joints between them, so it cannot trail, rattle or drop to the deck |
| Seats | a wreck sits where it hit: the nearest distance along that direction at which it clears the core and every other wreck by 0.8 of their summed radii. Try the hit angle, then 30 and 60 degrees to either side; the closest seat wins, ties to the first tried. It eases into place over 6 ticks |
| Felt weight | `core + (max(core, 0.75 × pilot) - core) × min(count, 6) / 6`. The pilot is always the one swinging. A core heavier than that keeps its own mass and gains none |
| What it breaks | a hostile ship that is not a boss, when they close at 45 WU/s or more, the haul itself is moving at 45 or more, and the ship weighs no more than the haul's **strength** |
| Strength, on the Rope | the core's mass, never counted below 24 or above 40, plus **half** the living mass of every ship aboard |
| Strength, let go | the same core figure plus **all** of it |
| After a break | the haul keeps 0.85 of the speed it had. One swing clears a line |
| Its own pilot | takes no damage from it, on the Rope or for 90 ticks after. The bump stays |
| Picking up | a haul and a loose wreck that may stick to it never damage each other, and neither do two bodies of one haul. A stuck wreck cannot be damaged by anything until the burst. After it, it is an ordinary fragile wreck again |
| Cover | shots stop on it. In milestone 1 nothing can shoot a piece off |
| Knocks | on the Rope, meeting a wall, a machine, a boss or a ship too heavy for it at 90 WU/s or more shakes off the three outermost wrecks (one on Matinee, four on Late Show, five on No Refunds, from SIM-STAKES-KNOW-THE-HAUL), at most once every 30 ticks. Off a ship or a boss they scatter, and two seconds later they can be picked up again. **From round 3 a wall or a machine takes them for good**, and so does a lit Dart or a Lancer's shot: a third of a second later they break up and pay nothing |
| Letting go | F, always, at once. The haul leaves with the speed it has and takes its full true weight. The pilot gets the same small, capped launch as always, haul or no haul. Nothing is added to the haul's own speed, with one exception that is a law of one room: in Lagrange, let go while it goes round the core and the core slings it, along the way it was already moving |
| In flight | it breaks what its full strength allows and flies on |
| **The burst** | at the first of: a wall, a machine, a boss or a ship too heavy for it; **300 WU from the pilot to the side, or 190 above or below**, so it crosses the glass and still ends on it; 150 ticks. Test the pair with `Math.hypot(dx / 300, dz / 190) >= 1`. Every wreck leaves along its seat direction at the haul's speed plus 90 WU/s. On a hard contact use the speed from before the contact, so the pile carries on into what it hit |
| Between rounds | the haul stays on the Rope through the breath. You open the next round by throwing it. The Rope is cut at a round's start only when it is tied to the room or to something heavier than four pilots, because that held the ship still |
| Not kept | never saved. A cut, a new room or the end of the run drops it with no burst |

Live Swarm masses, read from the entity and never from `enemies.js`: Wasp 16, Dart 20, Lancer 24, Corsair 36, Reaver
60, Warden 96, Lawman 140, Bruiser 150 (lowered from 160), Anchor 420.

| Aboard | Breaks on the Rope | Breaks when let go |
|---|---|---|
| nothing, a crate | Wasp, Dart, Lancer | the same |
| 3 Wasps | Corsair | Reaver |
| 5 Wasps | Reaver | Warden |
| 8 Wasps | Reaver | Bruiser |
| heavier ships | each one aboard counts for its own weight, so a stuck Reaver is worth nearly four Wasps | |

**Swing length.** The Rope still reaches 390. In Swarm, a caught body of two pilot masses or less winds itself in to 90
WU at the winch's own 69 WU/s, unless the pilot touches reel in or out. It never lengthens a shorter line. The one ship with a different length is the Ranger, at 112. A haul of more than eight ships
pays the Rope out by 2.5 WU for each ship over eight, 30 at the most, so a big one swings wide and slow (SIM-HAUL-LONG-ARM).

**The other tools.** A held haul cannot be boxed, pulled, shoved, pinned or scooped by its own pilot, one exception: a
telekinesis box that touches it lets the Rope go and throws the whole lump as one body. A haul in flight is an ordinary
heavy body and every tool moves it.

**How it reads.** The lump is the meter. No bar, no number, no ring. A stencil word pops beside it for 0.8 s when it
grows, and the burst stamps the biggest word it earned, once. A haul let go that hits nothing gets no word, no big sound and no
beat: the party is for the hit. Each word is what the pilot would be charged with:

| Count | 3 | 5 | 8 | 12 |
|---|---|---|---|---|
| Word | LITTERING | LARCENY | PIRACY | ACT OF GOD |

Swarm only. In Adventure those are real offences, so the haul there says nothing.

**After the owner says yes**, in this order: letting go pays 3 × count × count Scrap, and ten times that in score (nothing under three, half when
the pilot did not choose it); on a boss a let-go haul piles in, one wreck after another; the cap grows; the enemy
starts to answer it (a lit Dart shakes three off from round 3, a Lancer shoots one off from round 7).

**Order of building.** What it breaks, then what sticks, then letting go, then keeping it through the breath. One
builder, one after another, because each moves replays. Test in the real Foundry with its floor and a free pilot. A test
in open space with the pilot pinned passes on a haul that is broken.

## 3. Seeing it

| Moment | Camera |
|---|---|
| Swarm at rest | 160 |
| Any living hostile within 260 WU | at least 200, and no more for a pack |
| Something on the Rope | up to 240; with three ships aboard or more up to 300, and only as far as the ball needs (about 250 for three Wasps, 290 for eight), so the whole ball stays in the picture all the way round; up to 330 with more than ten. The zoom goes by the length of the Rope and the size of the ball, never by where it is in its lap |
| From letting go until 0.4 s after the burst, and for the whole of a boss fight | up to 300. The frame holds the pilot and the lump together until it lands |
| Adventure, the wheel, the third-person view | unchanged |

- **The glass is wide and short, so every fight distance is a pair:** to the side, and above or below. At 200 a player
  sees 166 WU to each side, 112 up and 86 down. At 160 it is 133, 90 and 68. The simulation uses these fixed pairs and
  never reads the camera.

| In Swarm, measured from the pilot | To the side | Above or below |
|---|---|---|
| Wasps and other small ships wait here, and dive in from here | 120 (95 in rounds 1 and 2) | 70 |
| Small guns fire only inside | 150 | 80 |
| A small ship outside this for 3 s turns back | 180 | 110 |

- **The pack comes to the picture.** The hall stays its size. A pack enters as one clump no wider than 120 WU, by a door
  within 600 WU of the pilot. Snipers, Bruisers, Wardens and bosses keep their own ranges, and the edge arrows cover them.
  A bare crate on the Rope reaches 108. In rounds 1 and 2 the pack waits inside that on every side, so a new pilot's first
  full swing hits something. From round 3 it waits just outside it to the side. A full haul reaches 130 to 138, so a good one is
  paid in full.
- **Three things in every frame:** you are the one pale, cool ship. They are dark bodies with hot lights and hot rims.
  A dead one keeps its paint and loses its lights, so a haul reads as a pile of ships and not a pile of coal.
- **The picture test.** Any fight frame, shrunk to 320 pixels wide, still shows the pilot, the Rope and the nearest
  threat. If it does not, that is the next art job, ahead of any trim, decal or new model.
- Nothing round is drawn on the glass except the selection marker.
- **The Rope is a thin blue line that turns red with stress** (the owner, 14 December). Never a beam, never white, never
  thick. It is drawn under the ships and the haul, so the haul is what you look at.
- **Nothing in a room stands as high as the lens.** At the closest view the camera is about 154 above the floor plane.
  Cranes, columns and signs that stood taller are lowered or moved to the walls, so nothing ever fills the glass.

## 4. The first run

**Every tool works from the first second** (R7). The glass introduces them; it does not lock them. A tool's slot is
absent until the round that teaches it, or until the pilot presses its key, whichever is first. Then it stamps on and
stays, for good, on that profile. No tool ever costs a card.

| Round | Slot | One line, once |
|---|---|---|
| 1 | Rope | "{key} — rope the crate." Then "Swing it into them." Then, the first time three are aboard: "{key} lets go." Three more wait for whoever gets stuck: nothing hit after five seconds, "Turn hard. It whips round."; the first one is gone, "{key} — rope a wreck. Go again."; it bounced off something big, "{key} at it. Thrown hits double." |
| 2 | Telekinesis | "Hold {key} — box them." |
| 3 | Shove | "{key} — send them back." Darts are coming at you |
| 4 | Pull | "{key} — bunch them." A crowd round a Bruiser |
| 5 | none | the first boss teaches itself |
| 6 | Bomb | "{key} — stick it. Press again." Something is charging in a straight line |
| 7 | Pin | "{key} — stake one." A sniper that will not come closer |
| 8 | Plow | "{key} — gather. Let it go." A floor full of mines |
| 9 | Target lock | "{key} — your guns lead it." |

- The crate sits at (-95, 248) in the hall, in the first frame, on the pack's way in. The first line comes 2 s after the
  picture is up.
- The Swarm door on a new profile is one picture, one line and Launch. Ship, room, terms and bet arrive on later runs.
- The loading card shows three keys: fly, shoot, Rope.
- Damage to a new pilot is gentle for three runs, counted in rounds reached, not in launches.
- The first breath shows one hand of three cards and nothing else.
- A round-1 banner is the round's name. No banner in the first 20 seconds is longer than five words.
- Space dodges, one press: a short roll toward the turn key you are holding, a quarter-second safe, and the Rope stays on.
  Space never skips a radio line in flight. Shift is speed only.
- On a pad, telekinesis is LB on its own. The haul is felt in the hands: a tick when something sticks, a knock when some
  tears off, one long hit when it bursts.
- The Arc Coil near the start of the Foundry arrives in round 6. On the Rope it kills small ships before you can hit them,
  and it would teach the wrong lesson first. From round 6 it is a core like any other, and wrecks stick to it.
- The shops on the floor sell during a fight. The pad you are over always opens its card: press once, fly across it,
  it is yours. The first time you can afford something out of sight, one amber tag at the edge of the glass points to it.
- If a launch fails, the message is the only thing on the screen, in plain words, with Try again.

## 5. The question, at three sizes

The whole game asks one thing: **one more, or let go?**

| Size | The choice | What greed can cost |
|---|---|---|
| Seconds | the haul: grow it or throw it | a wall or a machine takes three, and from round 3 they are gone for good |
| A round | Kiln's bet, on the ledge in the breath | the stake |
| A run | after rounds 10 and 20 Kiln opens the door: **walk out with your deposit so far, or stay on the floor** | die later and she keeps the last third |

The deposit is Kiln's own joke and already on her sheet. **Thirty rounds gets your deposit back.** It is three thirds, and
every ten rounds cleared earns one. Walk out and you keep every third you earned. Die on the floor and she keeps the last
one. What a run opens for good grows with what you kept: one thing for nothing kept, two for a third, four for two thirds, seven for all
of it. The steps grow so that walking out at ten is a good answer and never the best way to open everything:

| Die at 8 | Walk out at 10 | Die at 14 | Walk out at 20 | Die at 24 | Clear 30 |
|---|---|---|---|---|---|
| 1 | 2 | 1 | 4 | 2 | 7 |

Walking out is a win, with its own ending. Both keys say what they keep and what they open before you press them. From the fourth
run on, a death before three rounds are cleared opens nothing. The old "Bank half, keep
flying" key goes. The free edition ends at 10, where the only choice is the door.

**Rounds 1 to 10** each have one job for the haul. The heaviest ship of a round arrives last, by name, when ten are
left (not in 8, which ends on a clock), and in the first four rounds it is one size bigger each time, so the whole question is learned by round 3 and without a
word of explanation. Round 2 is fodder in clumps, so a haul of five happens, and then one **Corsair**: a bare crate bounces off it, two dead
Wasps aboard break it. Round 3 ends with one **Reaver**: a haul of three bounces off it on the Rope and breaks it when you let go. Round
4's **Bruiser** needs eight, let go. Round 7 brings the Lancers.

**Round 5, the Iron Maw.** It is big enough to be frightening and it eats. It breathes in; you feed it a haul. Three
aboard opens its jaw, three more breaks its teeth, five ends it. Its hull is three parts, ending at 68 percent, 30 percent
and nothing. A mouthful finishes a part. Guns do half damage and can finish a part too, and damage never carries over into
the next. Feeding it is much the faster way; a pilot who only shoots can still win. Its jaw is the spoil: a heavy core for
the next round.

**Round 10, the Corsair Wing.** Five aces in formation. Catch them one at a time on one Rope. When the fifth sticks:
"Full set."

## 6. The house ball

Something to want from the first frame. In the Foundry a ball of dead ships hangs on a chain from the roof, beside the
start, taller than any ship in the room, with a smiley sprayed on it. It shows what the game is before a word is read.

- It is solid. Anything knocked into it hurts itself. It does not move.
- It hangs by three links. **A haul of three or more, let go into it, breaks one link.** The link falls and rings.
- On the third it drops to the deck 60 WU from you, on the side away from the nearest wall. F ropes it, like anything else.
  It is a full haul, eight aboard, once a run.
- Kiln, once: "That's mine. That's coming off the deposit."
- Lagrange and Cryo get their own answer later. It does not have to be a ball.

## 7. Who talks

| Voice | How much |
|---|---|
| **Kiln** | She opens a round with one line and reacts to one deed in it. Never explains, never cheers. Her face, cut to a three-tone stencil, is at the Swarm door and beside her verdict on Run Over. Never during a round |
| **The freight: gone** | The owner, 22 December: "Nobody really cares about these squawk things or pilot names." Pilots stuck to a haul say nothing, and there is no squawk. What this row used to say: The pilots stuck to your haul. Short, human, put out. One line at a time beside the lump, at most one every 6 s, never over a lesson, a warning or Kiln. They have names. "Is that Dez?" "Hi, Dez." / "That's a press. That's a PRESS." / "I think I live here now." |
| Everyone else | Silent in the Pit. No cargo demands, no taunts, no patrol talk |

Nobody dies in the Pit. They are cross, and they will be back. No machine reads anything aloud, and Kiln is silent until a human records her.

**The gallery watches.** Lamps along the crane rails are the crowd (`04_SWARM.md` already has them). They lean in as
the haul grows, stamp in time with the band from five aboard, and throw their light about when it lands.

**The band is conducted by the haul.** One aboard brings in the bass, three the drums, five the guitar. When it bursts,
everything stops for two bars but the bass. The music is what greed sounds like.

## 8. After the run

**Your score is your sentence.** The pilot went to prison for moving things. Swarm's score is shown everywhere as
**years**. "What did you get?" "Four hundred and twelve."

Run Over becomes the charge sheet, in the frame it already has: the ship in its cradle is the booking photo.

> KILN: "The wall is undefeated."
> LARCENY ×3 · PIRACY on the Iron Maw · Assault with a deadly crate · Discharging a firearm indoors ×31 · Feeding the animals
> **SENTENCE: 412 YEARS.** SERVED: 4:12.
> KNOWN ASSOCIATES: Dez, Marge, Little Dez and five others.
> Deposit: forfeit.

The last line is one of: "Deposit: forfeit." "Deposit: a third, returned." "Deposit: two thirds, returned." "Deposit:
returned in full."

- At most five charges, the heaviest first, each from something that really happened, with its count. The first three
  runs show two.
- One press saves the sheet as a picture, with the run code on it, so a friend can fly the same thirty rounds.
- One press saves the best moment as a video, tall by default, with its sound. It is written on the player's own machine
  and nothing is sent anywhere.
- Again is under the thumb and takes 3 seconds or less.
- Every run moves one thing closer: a new hull, a new card, a door in the hall. One at a time, named before the run.

**Chat on the Rope.** A streamer types a channel name in Settings. People in that chat become the pilots: their names
are on the ships, on the haul and under Known Associates. Read only, no log-in, off until typed.

## 9. The bar

Measured on a packaged build on the owner's laptop with nothing else running. A miss outranks cards, bosses and sound.

| | Strangers | Free edition |
|---|---|---|
| Launch to control | 20 s | 15 s |
| Again to control | 3 s | 3 s |
| Round 6, nineteen frames in twenty | under 33 ms | under 22 ms |
| Longest gap during an eight-ship burst | 100 ms | 50 ms |
| It opens on a computer that never had it, from a folder with spaces in its name | yes | yes |

- **One owner of frame time: the director.** Once per batch the seats finish and go quiet, the package is flown to round
  6 with the log on, and at most two building jobs are written, each against the largest measured cost.
- **The count of materials in a room is capped** so it cannot creep back: 16 programs in the world pass, 24 in all, 24
  material changes in the opaque queue. This keeps launches short. It is not the plan for frame rate.
- **One release candidate per landed batch.** A failed one is the next first job and holds nothing else up.
- Every batch ends with a package somebody could be handed.

## 10. The style: neon clockwork, lived in

Punk and edgy, loosely cyberpunk, mixed with *Firefly* and a little *Cowboy Bebop*. House style stays neon clockwork
and spray-smiley punk. Take the principle from those shows, never a name, a line, a logo, a tune or a character.

| Principle | In the game |
|---|---|
| **The Pit is a gig in a scrapyard** | a hall, a band, a crowd on the rails, a promoter who keeps the deposits |
| **Everything is second-hand.** Ships are homes with tape on them | warm lamps in cold metal, mismatched plates on the pilot's side, clean paint only on the law |
| **Every official sign has been answered** | stencil says NO LIFTING. Spray says WATCH ME |
| **Cool is restraint** | after the biggest hit of a round, one bass line |
| **Every episode has a title** | each round opens on a card: name, number, one flat colour, hard cut |
| **Losing is part of the job** | no "defeat", no pity. A sentence, a joke, Again |

Never: chrome-and-purple cyberpunk, rain-and-katakana wallpaper, cowboy hats, catchphrases, Kiln making quips in a fight.

**The house print** (settled on 21 December, after the painted rooms and the card posters went up). Everything outside the fight
looks like a gig poster pasted up in a scrapyard:

- **A screen is a room.** A painted place, dark on the side where the words stand, and stencil letters straight on bare steel.
  No boxes, no cards, no panels round them.
- **A card is a poster.** One ink, a coarse halftone, one huge joke of a picture, no words in it. It hangs from the crane. The ink
  says which branch it is: amber Guns, coral red Bruiser, cyan Rope, violet Powers, acid green Ram, steel blue Ghost, tangerine legendary.
- **What a player sends to a friend is a poster too, and it shows the ball.** The saved charge sheet is your sentence in huge letters
  and, under it, your own ship dragging the biggest ball of wrecks you had, made of the very ships that were in it. The store picture is
  the same scene with the name. Both are renders of the game's own ships in four flat inks, drawn by one script; none of it is generated.
- The recipe, the references and the tools are in `tools/art/house-prints/README.md`. New pictures follow it. Nothing new is
  drawn as a line diagram, a glowing icon or a dark rounded box.
- **Two sheets of rules for each screen.** The desktop look is in `pitDoorLayouts.js`, `runOverSheetLayouts.js`,
  `frontDoorLayouts.js` (all in `src/ui/orrery/`) and `src/ui/pilotCardsHang.js`. The older layout files serve phones and short
  windows. A change to one of these screens is made in both and looked at in both.

## 11. Selling it

- **The line, everywhere, word for word: "Every wreck sticks to your wrecking ball."** Under it, where there is room:
  a second line that is still to be written. "They complain the whole way" went on 22 December, when the talk did.
- The first picture on the store and the first three seconds of the trailer are a haul bursting. Real footage only. The small
  store picture is a ship dragging a ball of dead ships, printed in the house inks on flat orange, with the name: on a shelf of dark blue
  space games it is the one that is seen, and it says what the game is at the width of a thumbnail. It is made and waiting
  (`tools/art/house-prints/refs/store.webp`).
- **Swarm is sold first, alone.** The director's advice is $9.99. The page says nothing about Adventure until Adventure
  is worth an evening. Advice, for the owner to decide when it is: Adventure is sold as a paid addition to the same game,
  about $29.99 on top of $9.99, which together is their $40. One page, one set of reviews, and the saves carry over. Swarm's
  own price is not raised to get there, and nobody buys it twice.
- **People see it before there is anything to buy.** From the week the haul looks right, three short clips a week go out
  (DIRECT-CLIP-A-WEEK). The owner posts them. A small game that nobody has heard of by June is not heard of in June.
- **The store page goes up first, public by 15 March 2027 at the latest,** as soon as five strangers have said yes and its pictures
  are real, and on 1 February without them if the owner has said yes. Every week it is up, people can ask to be told when the game
  is out.
- **Valve's own queue is the slowest thing in the plan.** A page or a build waits up to twelve working days, a refused one waits
  again, and a new account waits longer. So: account and fee in January; the page to Valve by 15 February; the first build of the
  free edition to Valve by 15 April; the June 2027 festival (14 to 21 June) registered by 25 April; the free edition public by
  15 May, a month before the festival and not saved for it.
- **Go or no-go on 7 June:** 2,000 people have asked to be told, and no crash is open. Then Swarm goes on sale in September. If
  not, the October festival and a sale in November. The 2,000 is a judgement, not a law.
- The free edition is never called a demo in player-facing words.
- The store account is the owner's to open, after a ten-minute look at whether the name is free.
- **The link.** The game already runs in a browser, and no plan used that. A small free edition anyone can play from a link,
  Foundry only, is the cheapest way for a stranger to try the haul. Every charge sheet can be sent as a link: "Beat my
  sentence." It opens on the same room and the same run. It points at the store page and is never better than the game you
  buy. It is built at 31 to 36, after five strangers have said yes. The owner picks the host and says when it goes public.

**Owner's to decide, and nothing waits on them:** the store account; whether the smiley is redrawn, since it is close to
a famous band's (an answer by 1 February saves drawing the store pictures twice); Swarm alone and at what price; where the browser
edition is hosted and when it goes public; whether and where clips are posted; a bundle of recorded sounds; whether one human print artist makes the dealt card posters and the two key rooms, and one short real
record for the Foundry (DIRECT-HUMAN-HANDS, an answer by 1 February);
an actor for Kiln; a Chinese typeface and a reader who grew up with the language.

## 12. What waits

| Waits for | What |
|---|---|
| the owner's yes | haul pay, boss pile-in, haul cards, the house ball, the band following the haul, trailer |
| five strangers | new work in Adventure, the yard, relics, strangers' scenes. Its door keeps opening, its saves keep loading, its crashes are fixed |
| the free edition | rooms two and three, bosses after round 10, the round shuffle, four new enemy kinds, the Nightly |
| nobody asked for it | sheets, banks of lines and reviews beyond this one |

**Cellmates is the headline of the free update.** Two ships, two Ropes, one iron ball between them, one hull and one
sentence. "Two ships. One sentence." A second pad joins at the Swarm door. One lets go and the haul whips round the other.
Local only, one screen; friends far away use the store's play-together streaming, so there is no net code. The second ship
is an ally flown by a pad, never a second player: about 3,600 places in the simulation mean one pilot. Its jobs are written,
at 50 to 52, so nobody loses it and nobody starts it before the box is finished. It is judged by one evening with two
people: did you two laugh? If not, it is deleted.

## 13. Corrections to older words

| Where | What is true now |
|---|---|
| HANDFUL, ARMFUL, PILE-UP, LAST CALL | LITTERING, LARCENY, PIRACY, ACT OF GOD |
| Seat springs, `feltMassMult`, rings of seats | gone. One body |
| Tools that are locked until a breath | tools are hidden, never locked. Section 4 |
| "Kiln has your ship's papers" | the deposit |
| `dir.first-ten-minutes.md`, Swarm rows 0:00 to 0:42 | section 4 |
| `dir.bosses.md` B1 | the Maw eats hauls. Section 5 |
| Freight Train | "Your haul breaks a ship of any size." Never a boss |
| Kiln's 320-line bank | thirteen kept rows, one deed line a round |
| The 0.85 hostile rim, dark hulls with hot lights | stand |
