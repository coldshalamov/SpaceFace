# Enemies

### FOE-01 What is a swarm?

**Decision.** One creature with soft edges. It is born as a stream, arrives as a shape no wider than 120, circles, tightens, spreads to pinch and breaks when you go through it. You plow it and part it. You do not read a list of ships.

**Why.** The pilot can read a route through the crowd at a glance. A dangerous shot or a useful piece of equipment can still make one ship stand out.

**Check.** Freeze a round-8 fight. You can draw round the pack in one line.

**Now.** Partly — packs are live. Rows SIM-SWARM-FIGHTS-ON-THE-GLASS and SIM-PACK-BY-THE-NEAR-DOOR open.

**Picture.** Yes: P7

### FOE-02 Who are they and what is each worth on the ball?

**Decision.** The first roster was designed around the ball. Most ships can be simple. A change in formation or a loose object in their path may offer more ways to fight than another special enemy.

| Ship | First round | What it does | Worth on the ball |
|---|---|---|---|
| Wasp | 1 | Closes and pecks | 16: small, everywhere |
| Corsair | 2 | Slashes past, tries again | 36: the best early prize |
| Dart | 3 | Lit, aimed at your haul | 20: throw it back |
| Reaver | 3 | Bully, rams, leads | 60: break it let go |
| Bruiser | 4 | Plate in front, soft behind | 150: needs eight aboard |
| Lancer | 7 | Snipes one line, steals a ship from you | 24: a long spike that reaches further |
| Mine layer | 8 | Leaves mines on a clock | Throw the mines first |
| Warden | 11 | Holds a shield over others | 96: its shield runs 2 s after it sticks (start) |
| Lawman | 11 | Stops for lane lights. Bait it | 140 |
| Picket | 12 | Fires slow seekers | 30: send its own missile home first |

Round 9 borrows the tether raider, which hooks you. The Anchor (420) is a thing to swing from, never a thing to carry.

Zealot choirs join in round 23. Tug, Stamp, Scale and Welder arrive at 16, 18, 21 and 24 in the first update.

**Why.** Familiar enemies make a new trick easy to judge. The same rush can be swept aside, set alight or pulled into a knot.

**Check.** Say what each is for in five words after one fight.

**Now.** Partly — casts are live in `src/data/swarmCourseCast.js` with other debut rounds (Bruisers and a Zealot in 6). Rows CONTENT-ROUNDS-FOUNDRY-1-15 and CONTENT-PICKET-DEF open.

**Picture.** Yes: P7

### FOE-03 How many are there, and how many attack?

**Decision.** Round budgets 10, 16, 20, 24, then 18, 26, 28, 30, 32 and 22, rising to about 60 bodies late. There is no attack limit. Fairness comes from shape: at most two things need an urgent answer at once, by making the rest arrive, circle, regroup or already be committed.

**Why.** A horde that takes turns is not a horde. A horde nobody can read is noise.

**Check.** Round 8 paused at the worst second. You can name your two problems.

**Now.** Partly — no cap is live (owner ruling). Budgets for 1 to 10 change with SIM-SWARM-FIGHTS-ON-THE-GLASS.

**Picture.** Yes: P7

### FOE-04 How much warning does an attack give?

**Decision.** At least 36 ticks from the first sign to the first harm, heavy blows 90 with the aim locked for the last part. Body first (gun swings, engine flares, nose drops), then sound. A knocked ship loses its attack. Small ships fight inside your picture, measured from you:

| | To the side | Above or below |
|---|---|---|
| Wait and dive in from | 120 (95 in rounds 1 and 2) | 70 |
| Fire only inside | 150 | 80 |
| Turn back after 3 s outside | 180 | 110 |

Snipers, Bruisers, Wardens and bosses keep their own ranges, and the edge wedges (UI-02) cover them.

**Why.** If I died and could not have known, the game lied.

**Check.** Replay a death. The sign was on the glass for over half a second.

**Now.** Partly — ship-body tells landed, 7cde50c361. Row FX-THREATS-OFF-GLASS and SIM-SWARM-FIGHTS-ON-THE-GLASS open.

**Picture.** Yes: P7

### FOE-05 Do they dodge?

**Decision.** Small ones never dodge the ball. Pilots with a name try, and lose something for it: a clamp drops, a wing opens. Nobody leaves your picture to become a chore. The last two always come to you.

**Why.** They are ammunition with opinions.

**Check.** Nobody in Swarm ever says "where is the last one?"

**Now.** Partly — round end calls stragglers in. Row SIM-ROUND-CLOSER open.

**Picture.** No

### FOE-06 Do they fight over the ball?

**Decision.** From round 3, yes. Darts light up when you have three aboard and dive at the haul. From 7 a Lancer aims at one wreck you can see marked, and takes it. From 11 a Lawman impounds. The Foreman takes the lot. Ordinary Wasps scatter a little when a ball of five or more swings by (start).

**Why.** Greed needs somebody else who wants it.

**Check.** "It was going for my ball" said without a prompt.

**Now.** Not built — row SIM-ENEMIES-CONTEST-THE-HAUL open, waits for the owner's yes.

**Picture.** Yes: P7

### FOE-07 How do enemies help each other?

**Decision.** With bodies, in the open. One feeds loose junk to a Hooker, a Warden shades three with one shield, a Tug drags a wall of plates. Break the link and it all falls. No hidden team bonus. At most two such pairs in a round. Two kinds that share a move are merged, not repainted.

**Why.** Combos you can see are combos you can break.

**Check.** Cut the clamp. The room changes shape.

**Now.** Partly — shield links, latches and hooks are live. Pair plans are in `src/ai/specialistPlans.js`.

**Picture.** No

### FOE-08 How smart are they?

**Decision.** Clever about position, honest about information. They see what a pilot there would see. Each kind has one habit you can use against it: the Corsair passes twice, the Reaver overshoots, the Bruiser turns slowly. The habit gets tighter late in a run. It never vanishes.

**Why.** Beating someone's habit feels like skill. Beating a cheat feels like luck.

**Check.** By round 9 a player baits a Corsair on purpose.

**Now.** Partly — doctrines are live in `src/ai/`. Five kinds still share one move: row PLAY-ENEMY-TELLS.

**Picture.** No

### FOE-09 Do they have names?

**Decision.** The course's leaders do: call sign and paint. A name lasts the run. If one kills you, it leads your next fight and you can take it back. In Adventure a named rival may survive and turn up with your dent in its hull. Small ones say nothing.

**Why.** One remembered face is worth thirty biographies.

**Check.** Tell someone who killed you, by name.

**Now.** Partly — rival and nemesis records are live in Adventure. No row yet for the Swarm half.

**Picture.** No

### FOE-10 What do kills give?

**Decision.** Scrap, experience and a wreck you recognise. One idea worth trying is a shield that sometimes survives its carrier. You saw what it stopped on the way in. Now you can grab it or leave it where it fell.

**Why.** The best drop in the game is the ship.

**Check.** Does the drop change where the pilot flies next? Could they tell why it was worth turning around?

**Now.** Partly — drops are live in `src/systems/swarmDrops.js`. The green repair spill from heavies was not confirmed.

**Picture.** No

### FOE-11 Where do they come from?

**Decision.** Through a door or gate you can see or hear, with a lamp a second before. Never out of the floor, never behind you in silence, never topped up quietly.

**Why.** Owner ruling R16. An ambush you could have heard is fair.

**Check.** Nothing ever appears on open floor.

**Now.** Partly — gates are live. Rows SIM-PACK-BY-THE-NEAR-DOOR and FX-THREATS-OFF-GLASS open.

**Picture.** No

### FOE-12 Can I hide from them?

**Decision.** In Adventure, yes. They notice inside 900, less behind something big, and call friends within 450. Lose them for 8 s and they go back to work. They search where they last saw you, not where you are. A cloak hides you until you fire. In the Pit nobody hides for long: Ghost cards buy seconds.

**Why.** Stealing is only fun when the guard is honest.

**Check.** Take the cargo without killing the guard. Watch him look in the wrong place.

**Now.** Partly — cloak and search are live, `docs/systems/enemies.md`. Tuned mostly by numbers.

**Picture.** No
