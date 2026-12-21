# The hit game · one fight people want to show

**What the player gets.** You start with a gun and a Rope. You swing one wreck into a ship, the ship breaks and
sticks to it, and now you are swinging two. Half a minute later you are dragging a dozen dead ships round your own
tail like a wrecking ball, and you have to decide: one more, or let go now. Let go and it flies across the room,
hits the big one, and bursts. You want to do it again, and you want somebody to see it.

**Files it touches.** This sheet touches no source. Its jobs name their own files: groups `hit-the-haul`,
`hit-first-run`, `hit-close-fight`, `hit-room-budget`, `hit-show-it`, `hit-style`.

**Check in play.** Foundry, a new profile, rounds 1 to 6, once per landed batch. Five questions, answered yes or no:
Did I find my ship and the nearest enemy in one second? Did I grow a haul of three or more without being told how?
Did letting go feel like the best moment of the round? Did anything on the glass get in the way? Would I send that
clip to a friend?

Written 21 December 2026 by the turnaround director, at the owner's request: tweak the plans until the work
described would make a hit, and fix any bad ideas. It is based on the captured frames of 14 to 21 December and on
the code. Nobody has flown this commit; feel is unproven until someone does. Owner rulings win over anything here.

---

## 1. The calls

| # | Call | What it costs |
|---|---|---|
| 1 | **One sentence sells the game: "Every ship you wreck sticks to your wrecking ball."** It is the owner's October direction (a flail of chained wrecks; what you can move grows) made into the base rule of the Rope. Today it exists only as late cards. | The Rope stops being one of eight equal tools. It is the star; the others feed it. |
| 2 | **Swarm is finished first and can be sold alone.** Adventure stays in the repo, keeps loading and keeps its plans, at a lower rank. Nothing is deleted. | Adventure's new content waits. Both doors still gain from the shared fight. |
| 3 | **A new pilot starts with three things: fly, shoot, Rope.** Telekinesis and the five powers arrive one per breath, finished by the breath after round 5, once per profile. | Amends R7 for the first run only. A returning pilot has every tool at once, as R7 says. |
| 4 | **The fight is seen from closer.** Swarm rests at 160 and the group fit stops at 200. It reaches about 335 today, which is why ships look like crumbs. | Less of the room shows. Edge arrows and sound carry what is off the glass. |
| 5 | **The number of materials in a room has a hard cap, and a check that fails above it.** | An artist must reuse a material before adding one. No art is removed and nothing gets plainer. |
| 6 | **Every run ends with something you can send.** The best moment is replayed and saved as a video file in one press. | One more button on Run Over. |
| 7 | **Strangers play it before it grows.** Five people who have never seen it, on the packaged build, watched and not helped. | It will hurt. It is the only test that finds what the team can no longer see. |

**Do not build:** more small rewards, letters, strangers, station faces or yard machines ahead of the jobs in this
sheet. They are good and they are kept. Nobody will see them if round 1 does not work.

## 2. The haul

**The rule.** While a body is on the pilot's Rope, a hostile ship it breaks sticks to it. Every body stuck on breaks
and sticks the same way. The whole lump is **the haul**. The player never reads the word "combo".

| Thing | Exactly |
|---|---|
| Core | the body on the Rope (`state.player.tether.targetId`): a rock, a crate, a wreck or a live ship |
| Member | the heaviest piece of a hostile ship killed by the core or by a member. One member per kill; its other pieces fly off as they do today |
| Cap | 12 members. A thirteenth kill still kills; its pieces fly off |
| Seats | a member sits where it hit. Its angle is kept; its distance is the core's radius plus 0.8 of its own. If that spot is taken it takes the nearest free angle in steps of 30 degrees; if six are seated in ring one it goes to ring two, 1.6 radii further out |
| Hold | a clamped spring to the seat: acceleration up to 1,000 WU/s², damping 7.5 (the Gyre Snare's numbers). Seats turn with the core |
| Weight | the haul really is heavier, and **the pilot feels at most three times their own mass from the members**. The Rope core is the old technology: things near it weigh wrong. Without this cap a full haul would throw the pilot about |
| Strength | what decides whether a hit breaks a ship: 24, or the core's own mass if greater, plus the full living mass of every ship stuck on. The floor is there because the first crate weighs 10 and a Wasp 16 |
| Hitting | a ship met by the core or a member at 45 WU/s closing or more dies if its mass is no more than the haul's strength. A boss never dies this way; it takes the ordinary contact damage |
| Growing up | a bare crate (24) breaks a Wasp, a Dart or a Lancer. One Wasp on it (40) breaks a Corsair, three (72) a Bruiser, five (104) a Warden. **What you can break grows. No damage number goes up** |
| Knocking bits off | the haul hitting a wall, machine or boss at 90 WU/s or more shakes off its three outermost members, as thrown bodies |
| Letting go | F, always, at once. The haul flies on as one lump with the speed it had |
| The burst | a released haul bursts on the first wall, machine, boss or ship too heavy for it, or 1.5 s after release. Every member leaves along its seat direction at the lump's speed plus 90 WU/s, credited to the pilot for 4 s |
| Not kept | members are never saved. The Rope letting go for any reason but F (a cut, a sector change, a load) drops them with their own speed and no burst |

**Why a player lets go.** Holding gives reach and cover, since the lump stops bolts. It also makes the pilot slow to
turn, and it can be knocked apart by a wall. Letting go spends it all for the biggest hit in the game. That choice,
one more or now, is the game.

**How it reads.** The lump is the meter. No bar, no number, no ring. A stencil word pops beside it for 0.8 s when it
grows: **HANDFUL** at 3, **ARMFUL** at 5, **PILE-UP** at 8, **LAST CALL** at 12. The burst stamps the biggest word it
earned, once. Kiln speaks at 12 only, once a run: "Put that back where you found it."

**What feeds it.** Pull gathers ships in front of it. Pin holds a ship still to be hit. Shove throws a pack into it.
Telekinesis hands you a better core. A Bomb stuck to the core goes off when the haul bursts. No power needs new code
for this; the rounds and Kiln's lines should set it up.

**Three cards bend it** (one line each, all tier 2, branch `rigger`):

| Card | Line | What changes |
|---|---|---|
| Grapeshot | Let go, and your haul flies apart ahead of you. | It bursts on release, every member inside a 40 degree cone along the lump's travel, at +140 WU/s instead of +90 |
| Magnet Load | Loose wrecks near your haul climb on. | Any loose wreck within 160 WU drifts in and takes a seat |
| Runaway | A haul you let go keeps growing. | A released lump still picks up what it kills, and lasts 3 s |

## 3. The first run

| When | What the pilot has | What teaches it |
|---|---|---|
| Round 1 | fly, shoot, Rope | a crate on the pack's path. "F — rope the crate." then "Swing. F lets go." |
| Breath 1 | + Telekinesis | the tool's face alone on the glass: "Telekinesis. Hold RMB, box them, let go." |
| Round 2 | | today's box lesson, moved from round 1 |
| Breath 2, 3, 4 | + Pull, + Shove, + Bomb | one face each, one line each |
| Breath 5, after the first boss | + Pin and Plow | two faces |
| Second run on | everything already met | the lesson lines that are left |

- A tool that has not arrived is **absent**: no greyed slot, no padlock. The hotbar grows. Pressing its key plays the
  short refusal tick and nothing else.
- A tool is free. It never takes a card pick.
- Daily, weekly, ghost, shared-code and practice runs have every tool.
- Quit in round 3 and the next run starts with what had arrived. Nothing is taken back.
- No banner in the first 20 seconds is longer than five words.

**What good looks like, for the director's flight, not for tuning:** the first swung kill inside 45 seconds, a haul
of three inside round 2, dead or alive at round 5 in about seven minutes, and Again pressed without thinking.

## 4. The room budget

One cap for the Foundry at round 6, counted in Node with no game boot: **16 programs in the world pass, 24 in all;
24 material changes in the opaque queue.** The 21 December probe read 13 program switches and 54 material changes a
frame, 48 distinct lit materials, and 113 programs by the first playable frame. The launch spent 30 of its 35 s on
them. The load work already planned makes them compile sooner; this makes there be fewer. Fold data into vertex
colours and instance rows. Never add a branch per pixel, and never drop a prop, a light or an enemy.

| Share of the 24 | Hall | Props | Hulls | Pilot and articulated | Rocks | Pickups and the rest |
|---|---|---|---|---|---|---|
| material changes | 5 | 4 | 6 | 4 | 2 | 3 |

## 5. The style: neon clockwork, lived in

The owner's reference on 21 December: punk and edgy, loosely cyberpunk, mixed with *Firefly* and a little *Cowboy
Bebop*. House style stays neon clockwork and spray-smiley punk. These are the parts those shows add. Take the
principle, never a name, a line, a logo, a tune or a character.

| Principle | In the game |
|---|---|
| **Everything is second-hand.** Ships are homes with tape on them | Warm lamps in cold metal. Mismatched plates on the pilot's side, clean paint only on the law |
| **Cool is restraint** | Say less. After the biggest hit of a round the band drops out and one bass line walks for two bars |
| **Every episode has a title** | Each round opens on a title card: name, round number, one flat colour, hard cut. No fade, no glow |
| **A band, not a score** | `dir.score-brief.md` stands: tin-radio guitar, fuzz bass, harmonica, lap steel. Add brushes and a baritone sax for the title and Run Over only |
| **Losing is part of the job** | Run Over signs off with one dry line. No "defeat", no pity, no cheering |
| **Space is quiet and huge** | A held second of nothing before a boss. Silence is allowed |

Never: chrome-and-purple cyberpunk, rain-and-katakana wallpaper, cowboy hats, catchphrases, quips during a fight.

## 6. Showing it to people

1. **The clip.** Run Over already replays the best moment. It gains one button, Save clip: a video file, 1280 by 720
   (a picture on a machine whose video encoder is weak), with the round title at the head and the game's name on the last frame. It is written on the player's own machine
   and nothing is sent anywhere.
2. **The first strangers.** Five people, the packaged build, no help, screen recorded with their yes. Write down
   where they stopped, what they pressed, and what they said when they let go of the first haul. Two of five
   failing at the same place outranks every row on the board. Do this as soon as the haul, the close camera and the
   first run have landed. Do not wait for more content.
3. **The demo.** The Foundry through round 10, every tool, the clip button, no Adventure. It ends on one plate.
4. **The store page.** A capsule that shows the haul; a trailer whose first three seconds are a haul bursting; five
   moving pictures, no paragraph of lore. The page goes up when the demo's first minute survives the strangers. The
   demo goes out well before any festival it enters: a month early beats the same day.

**Owner's to decide, and nothing waits on them:** the store account and price (the director's advice is $10 to $15
for Swarm alone, with Adventure as the bigger thing later), real music in place of the synthesised score, and who
the five strangers are.

## 7. Order

1. What breaks: launch failures, the giant green slab.
2. The close camera, the haul and the room cap, side by side. They share no files.
3. The first run. Then fly it.
4. Feel, sound and words for the haul; the tells of the first ten rounds; the bosses at 5 and 10.
5. The clip, then the strangers. Fix what they find.
6. Cards, unlocks between runs, the other two rooms, the demo.
7. Adventure, starting with its first shift.

## Changes to existing rows

| Row | Change |
|---|---|
| PLAY-R-BREAK-CARRY | The Rope already moves to the surviving piece (`tetherGameplay.carryWreckSocket`). Only its test is missing. Ranked up: the haul stands on it |
| PLAY-SPILL-CRATE-LESSON | Replaced by PLAY-ROPE-FIRST-LESSON: the crate is roped, not boxed |
| SIM-SPILL-CRATE | Stays. The crate is the first core |
| PLAY-FIRST-DART | Stays. Telekinesis has arrived by round 3 |
| FX-SHIPS-READ-ON-THE-DECK | Dark hulls with hot lights is the one rule. It owns hostile body value; the 0.85 rim stays. Its light scale reads the new default zoom |
| CONTENT-CARDSET-POWER-CARDS and bends | A card for a tool that has not arrived is never dealt |
| Freight Train | The base rule now does what it did. It loses the weight limit instead: a haul breaks a ship of any weight except a boss |
| `dir.first-ten-minutes.md` | Swarm rows 0:24 to 0:42 are replaced by section 3 above |
