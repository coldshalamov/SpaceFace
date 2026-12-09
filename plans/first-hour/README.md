# The first-hour plan of record

This folder is the one live plan for SpaceFace's first hour (Swarm and Adventure from the title to the
end of the first boss). It replaces every older queue and board as a source of orders; older planning
files are history, read for facts about the code only.

## How to run this plan (any agent, any brand; owner 2026-12-09)

1. **The job list** is [`fh2-jobs.json`](fh2-jobs.json). Each job has an id, a brief under `briefs/`, a lane
   (sim, render, screens, assets), a seat, the files it may touch, `dependsOn`, a budget, a wave, a player
   value 1–5 and a **risk tier 1–3**.
2. **Status comes from git.** A job is landed when a commit subject carries `[fh2:<id>]`. Run
   `node plans/first-hour/fh2-status.mjs` for counts and open jobs by wave, and `--open` for one line per job.
3. **Pick work** in wave order, highest player value first. Take only jobs whose `dependsOn` have all
   landed. Hold one writer per lane at a time, and never two jobs that share a file. The owner's focus is
   the experience: UX, stability and performance first, cosmetics after.
4. **Build to the brief.** The design call is already made there; do not reopen it. Land it switched on,
   on the ordinary route, with the code it replaces deleted. End the commit subject with `[fh2:<id>]`. In
   this shared folder, commit only your own change (`bash scripts/fleet/own-commit.sh begin|commit`).
5. **Check to the risk tier and stop.** See AGENTS.md, "How much checking a job gets":
   - tier 1 ships on its own tests;
   - tier 2 gets one reviewer and one fix round;
   - tier 3 adds `check:sim` and save migrations.

   Moved goldens are reported, not chased. Edge cases off the ordinary route get a note. Nits never
   block. The budget is hard.
6. **When a job fails twice,** stop. Write two lines in the brief under "Changed approach" and move to the
   next job. Never loop on one job.

## What we are making (read this before any brief)

**The game.** You fly one small ship into a room full of mass: rocks, freight, wrecks, machinery,
enemies. You have guns, a rope and five powers. You rope a rock, whip around it like a hummingbird
nobody can hit, let go, and the rock goes through three Wasps. You box a pack with telekinesis while
time almost stops, drag the line, release, and they smash into each other and the furnace wall. A
cannon hits a fighter so hard he becomes the projectile. Twenty-five asteroids barrel into a carrier
because you ploughed them there. The room is the weapon, every gun trades damage for kick, and every
bit of chaos on screen is chaos *you* started. Swarm is that fight at full volume in a lit industrial
arena: fifteen minutes, three arenas, a build you can say out loud ("I orbit the big ones and they
can't touch me"). Adventure is the same fight in a living system where you start as hired labour and
end up owning the rocks that pay for the guns Swarm let you borrow. (The owner's own words:
`design/overhaul/01_THE_GAME.md` §9.)

**How it should look and feel.** Industrial machinery pushed to arcade energy, lit like a real place:
every glow has a source you can point at, light lands on hulls, rock faces and deck plate, space is
deep blue-black, impact shows on the thing that was hit, never as a shaking screen. Sharp at any size.
Sixty frames a second on the owner's laptop, no hitch you can feel, nothing popping in. The punk
spray-tag mark (the X-eyed smiley) is the attitude: loud, a bit dangerous, hand-made.

**Where it is tonight: what is great, what is weak (look before you plan).** Each place is judged against
its own identity, never against the title cards. "Does not match the concept art" is never a defect (owner,
12-08: "not ripped out and totally changed to a new prototype because it looks more like the concept art").
- *Great, keep and polish:* the Foundry is an enclosed factory hall (worn metal floor plates with grime,
  stacked plate crates, warm light shafts through the gate, lit trims) and the one place with downward
  gravity; the open-space arenas are open space, so the three places differ by design. The neon
  industrial look is the house style, and the punk spray-tag drifts it *slightly* (stencils, spray on metal),
  never reskins it. Adventure's nebula and ringed planet, the player ship model, the HUD's clean typographic
  voice, the title screen, and the three verbs (rope, telekinesis, target).
- *Weak, fix:* the frame is soft (a 720p canvas stretched by the browser); enemies are too small to read on
  the floor; round 1 repeats its instruction; a refusal label floats unasked; telekinesis bullet time has no
  look of its own; the HUD sits heavy on the bottom third (lighten it, no redesign); Adventure stations are
  flat-lit (richer materials in the Foundry's language, not new shapes).
- *Built but off:* the Foundry's floor gravity was built on 11-30 and never switched on; 31 such rows sit in
  `catalog/built-but-off.md`. Agents also scrubbed good ideas (the DIE LAUGHING stencil on the ship); the
  regression list is `catalog/regressions.md`.
The bar: a stranger watching over the owner's shoulder says *what is that, I want to play it*.

**The hit (owner, 12-08).** Swarm is an arcade dogfight brawler in a factory and in open space: distinctive enemies, huge
structures to use and dodge, tether and telekinesis that turn enemies into weapons, and anything pushed hard enough tumbles end
over end into a bowling ball. Its spine is a power curve that stacks and combines, like the games where "you upgrade your shots
bounce once, twice, three times and then the screen is filled with shots". A smart player takes a huge swarm, gets farther, and
"your powers get more and more insane until you're like GOD", while crazy enemies with crazy powers of their own push back.
Adventure spreads that rush into episodes and missions, and the god-tier build a player reached in Swarm becomes the thing to
climb toward in the real world. Both Swarm escalation switches (perks reaching the run, weapon levels on sale) are built and
OFF; the core-loop plan decides them first. The power-ups are stacking primitives (owner): pierce, bounce, double and
triple shot, flame, knockback and kin, each stacking by level, each composing with every other one and with rope, telekinesis
and tumble. "The fun comes from combining powerups." The combinations emerge from the primitives, never one-off authored combos.
Each level-up offers a random draft of 3 (owner): gun primitives with successive levels ("+1 Shot" adds a side-by-side
bullet, like a bow loaded with 3 arrows, and stacks), plus non-gun powers (more health, a shield, upgrades to rope and
telekinesis). Ship customization is the further avenue beyond the draft, natural in Adventure. "Whatever you think is most fun."

**An experience, not a loop (owner, 12-08).** "The global understanding of the value of cool and unique styling and just
making this game an 'experience' or a 'moment'." Diverse but thematic moments run through the whole game and are tied to skill
gain. Unlocks are explicit (powers and gear) and implicit: the player's growing mastery of the powers, the gear and the physics
opens new strategies, because the environment is a tool and a weapon ("sort of how Mortal Kombat would"). Every brief answers three
questions. What is this place's or moment's own feel within the theme? How does it mark skill gain? What does the environment let a
skilled player do here that a new one cannot?
The gold standard: interactions so obvious from physics and known game mechanics that cause and effect is clear and
solutions are intuitive, so an experienced player creates their own unscripted events ("better when its obvious and seems like it
comes from the player, not the developer"). Scripted or activatable set pieces are seasoning, used sparingly.

**Keep list (binding in every brief and every review).** The Foundry stays an enclosed factory hall with
downward gravity; each open-space arena keeps its own law; the worn-metal neon industrial look stays, punk
only as a slight drift; Adventure's backdrop, the ship model, the HUD's typographic voice, the title screen
and the three verbs stay. Polish adds to these; replacing one needs the owner.

**Done means on (owner, 12-08).** "Make sure it works right, and close the feature dev on that issue so we
can move forwards. That's what development progress looks like." A feature lands switched ON and wired into
the ordinary route, checked working, its switch deleted, or it does not land. The built-but-off list only
shrinks.

**How we build.** One system per idea, finished and switched on, the old one deleted in the same
change. Build what a studio shipping in 2026 would build, sized for this engine. If you are excited by
a better idea than the brief, say so in your report: the owner wants inspired work, not only correct
work.

## Global plan (advisor, 12-08 01:00): half rebuild, half polish

The owner: "equal parts roughly rebuilding and optimizing bad systems to do what we're doing better, and also adding
new features and polish to make this game seem more professional with a higher attention to detail." Inputs: the three
waste audits, `catalog/` (plan catalog, built-but-off, regressions), the five rebuild briefs with their critiques.
Every job below honours the keep list above. Only rows a verifier checked in code become jobs-v2 ops.

**Show day, before the 10:00 cut (nothing else lands in the candidate):**
1. Play builds and is pinned: gate fix, candidate from that exact commit, pin, one Play boot. Never without a pinned good build;
   every later promotion of the pin = candidate from that commit + one boot.
2. Push master (title Load guard landed; second gate review; mechanical push gate).
3. Sharp 720p and the 1080p setting (render). Frames opened at both show sizes.
4. Swarm round 1 says each thing once (screens): the telekinesis card stays until the first throw; the duplicate key chip and
   the repeated round title go; no refusal label unasked.
5. The Foundry's floor gravity ON, flip-only, golden and lock re-recorded in the same commit, only Foundry replays may move;
   judged in the 08:00 play (throws cross the hall, bodies tumble and settle, the ship unchanged); any doubt, revert before 10:00.
6. Tracks C, D and E flip-only (one-line reverts), judged in the 08:00 play.
7. One flight system (flight.js deleted, hash exact, lock 17/17) lands after the first pin, through the refuter, pin promoted
   only if a candidate from it builds and boots.
8. The 08:00 play is on the pinned candidate, never the dev tree.

**After the show: rebuild and optimise (ranked; the production-build bench re-take decides R3):**
- R1 AI core (brief A): critic fixes 1-5 binding (steer and write after flight; a two-steps-per-frame test; event-count gate vs
  HEAD; 1.5 ms expected, 2.0 ms kill line; 40-ship crowd gate).
- R2 One presentation feed (brief E rewritten): absorbs Track A, Track B, the renderer's inline lean feed and the five lean gates
  into one profile. The surviving table is chosen first (TARGET's one render table); nothing wires to a table being deleted.
- R3 Body authority (B) or system schedule (C), whichever the production bench shows larger; each rewritten against its critique,
  re-critiqued once; a second "unsound" means the lead writes the design call.
- R4 One particle engine (F4-VFX: the lean pool takes every family, vfx.js and quarks shrink).
- R5 Boot (D, rewritten after a cold-boot time on the pinned bundle): the en-US duplicate, the attract tape and the dev harness
  leave src.
- R6 Mechanical convergence (DeepSeek, one family per packet, hash exact): entity access, the index-read helper, the run gate,
  the ForBench purge, dead state and exports, the math/plain kit (honest 56/80/239/379 baselines).
- R7 The save worker one-sourced; the simCoreFlags legacy arms; the main-lane delete; the input ring wired.

**After the show: features and polish (O = owner's words; L = lead's reading, confirmed by one play or clip before a builder starts):**
- P1 (O) Sharp at 720p and 1080p. Judged by frame.
- P2 (O) The selection sigil on enemies, pointer VFX, camera framing. Clip.
- P3 (O) The Foundry polished as a factory: floor law, contact shadows, stencils and spray on plates and crates. Same-place before/after.
- P4 (O) DIE LAUGHING back on the ship; the regression list worked through (owner-named ideas restored at once, the rest as one
  short list to the owner with the lead's default). Frame.
- P5 (O) Arenas 2 and 3 each pushed toward their own law and hazard; hazard totems (Arc Coil, brazier) on. One frame and one throw each.
- P6 (L) The bullet-time look: the world visibly stops, the telekinesis zone as the owner's summoning circle, the audio ducks. Clip.
- P7 (L) Enemy size and silhouette on the floor, HUD weight (lighter, no redesign), station materials in the Foundry's language. One play first.
- P8 The impact chain (hitstop, tumble, spark, sound, score pop); death and restart; a sound beat for every verb. Clip.

**Rulings.** Heat: one door into heat (if the heat owner's comment says witnessed incidents only, heists file an incident, the four
`heat:add` emits go, tests assert heat moved). flightDynamics.js waits until `resolveFlightProfile` and `FLIGHT_TUNING` move. The
input ring after the show; never the input path on show day. Deletes of authored content (waste audit W2-F11, built-but-off rows
27, 29, 30, the discovery tables) wait for the regression pass: those are product calls.

**Quality checklist (what the reviewer swarm checks; how it is judged):**
- Look (frame): nothing stretched or soft at 720p/1080p; each place recognisable as itself in one frame and different from the
  others in law, light and hazard; nothing on the keep list missing in an after-frame; stations in the Foundry's material language;
  player and enemies identifiable at a glance.
- Readability (frame): each instruction on one surface; no label pointing at nothing; verb words identical everywhere (Rope).
- HUD (frame): the play area around the ship unobstructed; no overlap at phone and desktop sizes.
- Feel (one play each): a throw that hits has stop, tumble, sound and reward; bullet time unmistakable; every refusal says why.
- Sound (one play): every verb, hit, death and round change has a beat; no silent kill.
- Onboarding (one play from cold): first rope and first throw inside a minute without reading a card twice.
- Performance (headless, player build): sim step mean and p99 vs 16.7 ms; lagTicks and maxDrainMs on the pinned build; cold-boot seconds.
- Stability (headless): check:sim exact and the lock 17/17; every pinned commit builds and boots; no main-thread work from hidden
  screens during play.
- Saves (headless): old saves load; title Load and Continue agree with what exists.
- Done means on: no new default-off feature switch (`test/no-new-off-switches.test.mjs`); the built-but-off list only shrinks.

### Advisor call 1 (12-08 02:20): the core loop. Binding; plan-expand expands it, never overrules it.

**One escalation system.**
- **The spine:** the level-up hand of 3, dealt between rounds. Delete the `pilotPickAtOnce` path.
- **The in-run rule:** runs start equal, and all power is earned in the run. This replaces the 11-20 "options, never stats" rule for the in-run draft (see 00_RULINGS.md, ruling of 12-08).
- **Ranked primitives in the hand:**
  - Guns: +1 Shot (parallel side-by-side bolts, not a fan), Bounce, Pierce, Flame, Knockback, Rapid Fire (was gun_cycler).
  - Non-gun: Plating (was plated_hull), Shield, Strong Mind (walks the existing 5-row telekinesis table and replaces the dead Gravity Storm reference), Wide Mind, Long Reel.
- **Rank caps:** 3 for the show; 5 once the pooled projectile core lands.
- **Hand rule:** one slot ranks up something you hold, one is a partner, one is wild. The first hand always contains +1 Shot.
- **Legendaries:** the 7 room legendaries move into the hand as rare cards, at most one per hand, from about level 6.
- **The Bench sells gear only:** guns, hulls, heals and call-ins. Trait modules leave the shelf and become primitives. Forge and Taps stay on the Foundry floor.
- **Delete:** weapon levels, the perk loadout (fold chain_reactor and overclock in as cards), hangar rank code, and the 15 shelf recipes (2 of them orphans).
- **Kept:** the 5 two-branch pilot evolutions stay as capstones.
- **After the show:** primitives apply to every body you launch. Flame, bounce, pierce and knockback work on rope-thrown and telekinesis-thrown hulls through collisionConsequences. This is the part only this game has.

**Threat.**
- No flat stat soup in rounds 1-10.
- From round 6, one champion per round with a named affix: the swarmThreats affixes, on in the base course.
- Hull tiers after round 10. Before building them, check whether room-kill damage is absolute or relative to mass. If absolute, it scales on the same curve, so a throw never falls behind the gun.
- Mirrorjaw copies your primitive ranks, not only your gun.
- Space bosses get their own hull and a law-tied trick the player can turn on them (after the show).

**Camera and cursor (dossier 01).** One camera owner.
- A lock uses the Line's two-point fit, one code path. The ceiling is a minimum on-screen hull size, not a fixed zoom; past it, the off-screen arrow points.
- Only a lock frames; the free pointer does not pull the camera. Pointer travel stays as it is; spend the effort on contrast for the pointer and the gray ring.
- The sigil gets stencil-cut runes, never the smiley.
- The soft locked ball is deleted. A hard in-world lead glyph replaces the DOM pip and #aim-reticle.
- The telekinesis zone is a colour cut-out (full colour inside, grey outside) with corner brackets, never a ring. This corrects P6's wording.
- Bullet-time camera: widen 1.6x, grey, vignette, as now.
- Rope targets the selection; no diamond or pill while locked.
- Swarm's throw release: the thrown body becomes the frame's second point until impact. This waits for the single camera owner.

**Feel (dossier 06).**
- Hero beats: a whole-world stop of at most 60 ms through timeEffects, on all four section-6.3 beats, with a 0.8 s cooldown. R10's wording is amended.
- Slow time: a grey world, with your ship, the Tab target and boxed bodies in full colour; box edges are spray strokes.
- Tumble: add the smoke-and-spark trail, flickering running lights and a hot RCS burst on recovery, with no rim glow.
- Kills: today's chunks stay. Add a sound-only beat on the wreck split, cap live chunks, and add Foundry scorch decals after the show.
- Kill words are stencilled, shown only for multi-kills and hero beats.
- Sound: fill the silent verbs in the synth pipeline now; telekinesis:cast is wired first.

**Rooms (dossier 03).**
- Three rooms. The four law-only rooms and SF_SWARM_DOOR_ALL_ROOMS are deleted; revisit a room journey only once the space rooms have sets.
- A space room is one real landmark that is the hazard, plus drifting mass in reach of the start inside a physical rim.
- Room variants cover the roughly 8 place-bound rounds.
- Each space boss gets its own hull and a law-tied trick.
- One law-matched totem per space room.
- Gauntlet folds into Swarm.
- Foundry crates and walls in worn steel with stencils and spray tags (already launched).
- Enemy readability: try a tighter Swarm base zoom first (render only, two stills). Rescale hulls only if that fails.

**Density target, for call 4.** At most 400 live player projectiles, 30 hulls, 40 chunks and 6,000 GPU particles, with the sim at 12 ms a tick or less at that load (verify with bench-sim-fight). This needs a pooled projectile core with no entity per bullet. Past the cap, new shots fold into existing ones as damage.

**Before the 10:00 cut (hand-briefed, not plan-expand).**
- The sim lane runs in order: the pin, the flight commit, the floor law, then the slice.
- The slice: +1 Shot, Bounce, Pierce, Flame, Knockback, Plating and Strong Mind ranks (cap 3) in the level-up hand, with rank pips on the cards.
- Kill rule: committed and green by 06:30 and judged at 08:00, or the show ships the pin without it.
- Totems are flipped only after a towed-coil-under-floor-law replay runs twice identically.

### Advisor call 2 (12-08 02:45): look and world. Binding.

**One upgrade catalogue, two ways to earn it.**
- Adventure uses the same primitives, cards and rank pips as Swarm. Swarm drafts them per run; Adventure buys and fits them, persistently and slowly. The compiler already counts fitted copies plus run records, so this is one system.
- Ship customization is fitted primitive ranks at Shipworks.
- Every item has an Adventure-only path. Swarm progress only stocks it earlier.
- An Adventure episode is a composed fight using Swarm's encounter grammar at a world place, and the player chooses to enter it (R16).
- Hour one shows at most four factions.

**Look (dossier 02).**
- **DIE LAUGHING:** fine lettering stays for close views, plus one bold Hitch mark that reads at play zoom. No decal ever hides it.
- **Wear:** one directed-wear trim sheet for the player, raiders, wrecks and Foundry props. Helios civil hulls stay clean. Never noise.
- **Zoom:** a tighter Swarm base zoom, as call 1 ruled.
- **Enemy identity:** by job, not kind. Hostile trims stay in a warm family; cool colours are reserved for the player and friendlies. Each job gets its own tell (nine kinds share engine_flare today). Contact shadows in the Foundry only.
- **Foundry:** fix what exists and never rebuild props. The walls draw dark steel; the authored cargo pod carries its stencil and hazard band at LOD2.
- **Stations:** materials split by owner. Civil and institutional stations get clean painted plate with livery; yards and outlaws get the worn Foundry look.
- **Death:** small hulls die in one rupture; medium and larger get the long throwable death. This keeps the 40-chunk cap.
- **Rocks:** themed per arena after the show. The ghost-limb facet bug is fixed now.

**Adventure (dossier 04).**
- **The spine:** five beats (rope, raider, dock, the hull's ticket as the work lesson, free flight), built as ONE onboarding owner. The missing-three lines are deleted and the drills folded. After the show, because it moves the 47-A golden.
- **The 47-A sample:** a towed rock whose mass reads wrong on the rope gauge. A black-hulled ship ropes it and you tug for it; the two outcomes converge at the next beat. Before writing new AI, check whether the rope-contest raider's AI can latch a towed body.
- **The Hitch's first ticket:** laser-cut the iron, then rope one of the pinned heavy boulders in the claim.
- **The hour-one purchase:** a Line head at 5k or less by minute 20 with no Swarm gate, plus rank 1 of one primitive beside it. Each hull's identity job pays best for that hull; mining is never the lowest.
- **Docking at Helios:** switch on the existing berth window first (read e02ee47db13 and take one still before flipping), then polish that one bay system.
- **Friendly contacts:** three colours only. A hailable contact gets a glyph inside the blue sigil, and the lock frame holds ship and contact during a hail.
- **Helios's look:** painted plate, livery, berth floodlights, lane beacons, stencilled berth numbers. Tags stay in the service bays.

**Voice (dossier 08).**
- **F is Rope everywhere,** noun and verb (R17 amended). Display strings only, never ids.
- **The house voice:** registers by place, with graffiti as the accent.
  - The neutral announcer is deleted.
  - Kiln gets one round-1 line, plus the wager card and the Run Over line; the stat stays under her line.
  - The world speaks as a deadpan ledger, and the HUD stays plain.
- **The Pit:** Swarm is the colony's blood sport on Kiln's floor. Helios's dock stops being "the Pit", "Reach" becomes place names only, and the player Wasp gets a new display name while its id stays.
- **The punk mark** is the crews' X-eyed tag, two or three per place, never on HUD chrome.
- **The Hitch keeps a fixed personal mark;** deed decals go on a second panel and never erase it. Keep both mascots: the B.T. ghost is the Hitch's nose art, and the smiley is the crews' tag.
- **Kiln** hosts all three arenas as her circuit, with a portrait and room lines, text first (R8).
- **Who you are** is shown by the world (berth graffiti through the live comms surface, The Skim), plus one stencilled canon line on the New Game veil.

**Before the 10:00 cut.**
- Safe:
  - words only: Rope; the Kiln lines; the Pit dock string; the "u" unit; the veil line; Telekinesis on the veil's controls card;
  - the never-hidden mark (render);
  - the Foundry stencils and the wall fix;
  - Helios materials under the corrected brief.
- Not before the cut: onboarding, 47-A, economy numbers, the deed-decal overwrite in ships.js, the berth flip, and anything that changes save shape.
- For call 4: Helios's tick cost. Episodes need the 12 ms target inside a trafficked sector.

### Advisor call 3 (12-08 03:25): UI/UX and the converge queue

**The show line.** The show build is cut from one master commit at about 06:35. Every commit that lands before then goes into it. Until then, only pre-cut work lands: the Swarm slice, totems, the music fight line, reduced motion, the UI word fixes below, Helios materials and the Foundry light rebake. Plan lanes start after the cut, and a `show` ref is frozen at the candidate. Post-play fixes go onto that ref with the merge-tree plumbing.

**Pre-cut, found by the converge judge.**
- **Reduced motion is the top screens job.** Windows animations are off on the owner's PC, so `prefers-reduced-motion` is true there. About fifteen modules read the OS flag directly, which freezes the kill-cam, docked-bay traffic and panel motion even with Motion = Full. One owner: the game's Motion setting decides, CSS keys off a root attribute, and every direct read is deleted.
- **The Foundry light bake is stale** (its shipped test is red). A fresh machine waits up to 20 s for a lit hall. Rebake it as the last asset step after the final hall edit. The candidate gets one boot on a quiet machine, with seat starts paused.
- **Helios.** The berth flip stays after the cut (call 2). Helios materials may land pre-cut, but berth numerals land only if seen right in a still.
- **Music.** The fight track waits for the player to get hurt. If one threshold fixes it, it lands pre-cut and is judged by ear at 08:00.
- **The Swarm setup screen** must not sell Rerolls or a Perks loadout the run ignores. One still after the slice.

**UI/UX rulings.** Judge on fresh stills: dossier 05's frames predate the lean HUD, CAS and Rope.
1. **Pointer:** the comet as built. The job is to make it read (size, tail, red, gray, blue), judged by one clip. No ballistic arc and no spray stroke.
2. **Camera:** widen on a lock, as built. A short accent as the sweep lands is allowed only as tuning of the existing ease. Never frame the free pointer.
3. **Telekinesis on the HUD:** a lead socket on the power row, with readiness as its fill (R17's "on the power's tile"), showing the LB+X chord glyph. Gyre and Cloak leave the adapter. It is pre-cut only if it is a table row plus an icon and a still passes.
4. **Bottom third:** speed is never the largest type (now). Dim the cluster in calm after the show. Never fold the readouts into the hull silhouette.
5. **F is Rope:** done. The last "NO LINE FORMED" refusals are swept.
6. **Punk:** one stencil display face from one source for round titles, Run Over and station names, after the show.
7. **Station hub:** keep the painting and the four doors, and remove the triplicate hull read-out. Restyle the strips in each station's own material, never another place's.
8. **Pad:** the LB+X chord stays; the new socket shows its glyph.
- **Pre-cut words and CSS,** each with a still: the unasked "CAN'T ROPE THIS" refusal, the Load card's dev words, and Adventure's doubled opening objective.

**Converge rulings.**
- **Heist recovery (#29):** ON, then delete the flag, after the show.
- **Shipworks read-outs (#27):** DELETE, keeping stopDistanceEstimate.
- **Momentum-inherited shots (#30):** DELETE. They fight lead aim.
- **hudMeta:** not first-hour, so it is left alone.
- **The converge planning area** is section 2 plus the Finish rows on the first-hour route, about 25 rows ranked by its "five things" list. The other Finish rows are not expanded.
- **Section 3 deletes** go to the deepseek seat as packets. Catalog-regenerating ones run one at a time. Switch deletes (floor law, totems, Tracks C/D/E) wait until the 08:00 play keeps each flip.

**Pipeline rules.**
- The Swarm curve jobs wait for the hand slice, then get diffed against it: delivered ones are marked, and the rest are rewritten as deltas.
- Only one sim writer may move replay goldens at a time. A second sim writer takes only replay-exact jobs.
- A reverted job stays open, so its dependents wait for its new approach.

### Advisor call 4 (12-08 04:00): the engine plan

**Evidence:**
- The production sim bench on the T4 at b4fde745950. Mean step: swarm6 17.8 ms, swarm12 19.9 ms, adventure 20.3 ms. p99 is 43-49 ms; the max is 128 ms.
- The waste register in design/program/waste (20 reports). 09-ui-core-orrery.md is linked but was never written.
- The Swarm slice's cost check for a god build (+1 Shot 2, Bounce 3, Pierce 3): about three times the kills. Physics went from 11.8 to 21.8 ms on a loaded machine.

**1. Hitches first.**
- Every bucket's max is 10-25 times its own p95. That is a pause landing on whichever system is running, not one system spiking.
- **Job zero** (scripts only, safe for the show): the bench counts steps over 33 ms and marks GC pauses, from one --trace-gc run.
- **If the pauses line up with the long steps,** build the allocation list from the register:
  - the run-envelope clones per kill in runSession (about 1,000 kills a run);
  - the survivalWave String(id) mints;
  - the per-tick Sets in collisionConsequences and rockCore;
  - the combat trace canonicalising with the digest off.
- **If they don't,** the long steps are spawn and death bursts: build pooling. The god build triples kills, so this matters more as the curve lands.
- These jobs are replay-exact and small, so they are the only engine work eligible for the 10:00 cut.
- The runSession clone fix runs after the slice and before the swarm-curve chain, because they share the file.

**2. Mean.** These are replay-moving, so lanes and master only, never show.
- **AI:** continue the core port that PR 1365 began on its lane. No JS trimming.
- **Physics:** one batched sync for awake dynamic bodies.
  - At swarm12, Rapier's own step is 3.0 of physics' 5.0 ms. About 2 ms is the JS wrap, for 94 dynamic bodies out of 393.
  - The brief writer checks whether the roughly 300 non-dynamic bodies are written every tick, and what sg02.worldStep is.
  - A second world stepping every tick becomes a merge job.
- **The ~6.4 ms spread:** one per-mode system set in the manifest, not dormancy checks inside each system. Verify first that the manifest lacks one.

**3. Tail** (3.1 ms in no bucket).
- The engine-sim reader first reads, at HEAD, what the bench counts as tail.
- **If it is bench-only,** swarm6 is already under budget on the mean, and ruling 2 loses urgency.
- **If it is snapshot or diff publish,** it is the third-largest cost and gets its own job.

**4. Scope.**
- Engine plans take only runtime-waste and save/load findings on the Swarm and first-hour route.
- Accessor sprawl, dead exports and ForBench seams move no milliseconds; they go to the converge queue.
- Every job names its files, 30 or fewer.

**5. Two numbers in the 06:35 quiet window.**
- **Boot:** per-stage load-card times in the one Play boot. The boot plan-expand waits for them; the only number so far is 60-90 s on a busy machine.
- **Sim:** one production `bench-sim-fight --scene=swarm6 --profile` through game-lock on this PC. If the mean is comfortably under 16.7 ms and p99 is under budget, no engine work goes onto show.
- `check:sim` runs on pure HEAD at the candidate sha.

**6. Render and save.**
- **Render:** the render lane's next packet is the next TARGET.md structure after PR 1364. GPU ms are taken per batch on the T4.
- **Save:** joins the hitch list only if an autosave fires mid-flight in the first hour. Otherwise it waits until after the show.

**7. The missing UI-core/orrery report** blocks planning for that area only, not engine-sim.

**Job zero result (12-08 04:30, design/program/waste/24-hitch-gc.md, 3f1741d0996).** One production swarm6 run with GC marks, on the busy machine.
- **Long steps:** 2123 of 3600 steps ran over 33 ms. Only 96 of them (4.5%) contain a GC pause of 5 ms or more.
- **Verdict: BURSTS.** The long-step mass is real work bursts in physics, fields, tacticalAI and actions. Spawn and death bursts get the pooling / time-slicing job (ruling 1, second branch). It goes first, ahead of +1 Shot rank 3 (job 26b).
- **The worst spikes still sit on GC pauses.** Churn is 1624 KiB a tick, so an allocation owner job for that churn stays (ruling 1's list), second.
- **Tail = the production worker's reply residual,** from projectSimulationTurn in laneSimulationService.js: entity-vitals collection, aux and domain diff construction (the diff publish), event drain and spawn/ack assembly. It is not bench bookkeeping, so per ruling 3 it gets its own job.

**Show cut result (12-08 05:50, show = pin = 5b4310f8a9c, build/rc-5b4310f8a9ca).** check:sim exact (5d8d588f), deterministic over 20 repeats. Both title doors pass with no console errors, on a busy machine with seats running.
- **Boot is the worst player-felt number tonight.**
  - Swarm loading veil lifts at 102.5 s and Adventure at 56.6 s (play-route, working tree).
  - The candidate's own player-bundle boot: Swarm cold 119 s, Swarm Again in the same session 20 s.
  - So roughly 100 s of a cold Swarm start is first-time work that a warm session skips: program link and pipeline warm-up, asset decode and upload, and sector cook. A released game pays that work once and keeps it:
    - a persistent shader/pipeline cache;
    - assets cooked and compressed at build time;
    - streaming behind a playable first frame;
    - never on the critical path of every launch.
  - The probe logs only the total. The first boot job instruments the per-stage loading-card times (one line per stage with seconds), so every later boot job names the stage it cuts.
- **Sim, production swarm6:** mean 28.25 ms/step, p50 23.2, p95 59.1, p99 102.4, max 228.
  - 21.3% of steps run over 33 ms.
  - Top systems: tacticalAI 7.4, physics 5.79 (physics.authority 4.34), fields 1.70.
  - GC overlaps 6.1% of steps.
  - This confirms job zero: bursts first (fh2-engine-sim-45), then the allocation owner, then the reply residual.

## Owner ledger: the 24-hour push (12-07 morning → the 12-08 evening show)

Every owner statement becomes a row the moment he says it: his words, what it became, who holds it,
status. Every heartbeat starts here, and a row with no holder is the first work. The lead calls the
advisor at each beat, at every change of scope and before dispatching any architecture step.

The game in one line (owner + advisor): **F ropes it, right mouse stops time and throws the room at it,
Tab picks who, the guns just follow** — a superpower physics playground. Pillars: F-tether, RMB
telekinesis UX, Tab/Shift-Tab selection with power invocation, UI/UX, performance, intentionally
designed enemies, cool Swarm levels, ships, powers and guns.

| # | Owner said (12-07) | Became | Held by | Status |
|---|---|---|---|---|
| 1 | "wipe" draw-to-fly, "never really worked" | `briefs/sel.targeting.md` S6: commit A (bindings, settings, HUD, help, onboarding), commit B (kernel, flight files) | input lane; screens did the Help/Settings rows | A partly in (screens); B open |
| 2 | Tab selects enemies, Shift-Tab objects; guns track "where the enemy will be" | S2/S3: one selection, one aim point with lead; every picker moved, private pickers deleted | targeting lane → input lane (selection edges) | 82e3e703418, a0350df6c79, Line latch 6c27527fe63, powers aim e0d54a4a1bc, whole-route test 48f0c3e2bd8 in. VM 09:00: no lock on the boot (Swarm Tab was still the scoreboard there; selection also gated on window focus) → input lane; Tab locks during the freeze (S-2, lead yes); dead `ui:cycleTarget` route → screens |
| 3 | red 3D "cyberpunk transmutation/summoning circle" under enemies, smaller gray under objects | S4: the pointer becomes the selection sigil (owner exception to no-rings, `00_RULINGS.md`) | render lane | pointer fc8ce86d146 in; sigil look to be judged on lab stills (agy + lead) |
| 4 | pointer = "dynamic energy particle pointer", sweeps to the unit, red/gray/"sometimes blue" (game focus) | S4 free reticle, sweep, colour states; blue = lesson/objective focus | render lane | in; blue = the training focus body (flybyFocus), Tab lock wins |
| 5 | "can't unselect enemies too easily ... drag a bit ... not break loose unless moved off its base a lot" | S1 elastic leash (one exported table), render lean | input + render | select edges + pointer leash cf071e6689c in (pad LB+R3 / LB+L3); render lean open |
| 6 | "the camera has to expand to encompass the pointer" | S5 framing; telekinesis aim-entry push moved to render | render lane | lock framing 9e544183794, telekinesis aim ease-out in (12-07 10:00) |
| 7 | telekinesis "almost like a freeze", snaps back fast | `briefs/tk.telekinesis.md` §3 | telekinesis sim | cast ff88d6bb573, tap pull 1577faff6e4, leftovers deleted 3f823880223. VM 09:00: Backspace mid-cast left the world frozen (stuck freeze) → tk-sim first; box not drawn → render lane |
| 8 | the main screen's "2 little underwhelming cards" → a designer's use of the space | big door panels with art, promise, verbs, best/save state | screens lane | done: panels e59aed6aeef; VM 09:00: no flight HUD over title/setup |
| 9 | "advisor makes the plans ... pass them down to deepseeks or sonnets or devins ... pipeline all the development" | seat roles (below); advisor at each beat | lead | running |
| 10 | DeepSeek on HIS OpenCode Go account, "maxing it out", "subagent swarms on each thread" | fleet `deepseek` = his account, ≤6 in-process subagents per run | fleet | 1165174ae00 in; feed from packet-writer |
| 11 | savant free on his account, 4M context, ~2000 tok/s, "not great at reasoning" | savant = batch linker check at each beat (diff + importers → stale callers, dead listeners), Sonnet confirms | lead | moved to his account; first batch check at the next beat |
| 12 | "keep everything busy especially the cloud lanes", and agy-fleet | lane queues `queue-lane1/2.txt` (≥3 items each), lane-keeper lands PRs the same hour; agy = vision judge of stills | lane-keeper; neon1 (agy) on Swarm rounds; zcode on phone rows | lanes fed 08:50; SWARM-VERB-ROUNDS-1 + FH1-PHONE-B-ROWS queued 09:05 |
| 13 | "intentionally bringing together workstreams ... minimizing drift and unmerged leftovers" | thin playable slices committed within 60 min; shared files by own hunks; orphan sweep each heartbeat; packets archived | every lane; sweeper | 69 packets archived (10257f0f94c, 0ee5c5560f9); orphan test files listed, not yet resolved |
| 14 | the draw/camera/pointer/selection/powers system is "close-knit" → build it as unified systems, "2x or 3x", later "5x" | `briefs/uf.unified-frame.md` (5fae4e74ea0): one frame record (clock, presented reader, subject, lead, camera, cursor); pre-show R1-1, R2-1, R1-2, S-1, R2-2, R1-3, DS-1, S-2; batched bodies after the show | R1 render lane, R2 bodies lane (new 09:30), tk-sim (S-1) | dispatched 09:30; frame estimate 1.6-2.6x, 3x only with the hull cook merge (after the show); R2-1 needs a VM clip before the 14:00 push. In: R1-1 d17c3d3e91b, S-2 c256ac2a92e/c493a866a82, S-1 72e6f4711a4, DS-1 de30f63b440, R2-1 afe0ad2a7e0, R2-2 82bbbf66063, R1-2 6b8f9682616 (circle on the drawn hull, targetContour.js deleted). R1-3 cut to after the show (lead 10:20): camera.js resolveChaseComposition also feeds the gyre snare release, the flyby focus lease and group-fit, so no camera feel change without a play |
| 15 | "should never be hitching and freezing with my GPU at 25%" | requirement on #14: per hitch class (compile, upload, GC, sim catch-up, worker stall), what removes it and which VM number proves it | lead + cloud lanes | open |
| 16 | "writing down and making plans out of everything I say ... consulting the advisor" | this ledger | lead | in |
| 17 | "3 tabs open ... 2 servers of the game live, managing resources ... is key" | no local game boots; boots only on the cloud VMs; heavy checks (check:sim, benches) one at a time under the machine lock, a 2-repeat hash instead of 20; a shed DeepSeek job now really stops (oc-reap, aa8c25aeb7e) | lead | done (09:00 four sims at once and an orphaned DeepSeek job starved the machine; fixed) |
| 18 | the game said "BOOT SIM WORKER UNAVAILABLE" | a cloud lane boots committed HEAD to tell a broken HEAD from a starved machine | lane-keeper → lane 1 | done: not on the committed build (T4 boot clean, round 1 in flight in 46-64 s); it was this machine out of memory. Master pushed 48f0c3e2bd8 |
| 19 | "this game shouldn't be nearly as heavy as it is, I bet you could get a 5x speedup" | folded into #14/#15 as the target | lead | open |
| 20 | (morning real-camera review, 9 B rows) the fight doesn't read: labels wash out on the bright floor, rope a 1 px hairline, both sides' bolts look alike; phone panels cut | Swarm HUD backing rule; FH1-FIGHT-READ-1 (rope 2.5 px floor, warm enemy fire / cool player fire, one hue rule); phone rows after the show | screens lane; DeepSeek | 10:15: screens lane building the Swarm HUD backing rule (score/contacts/target label/markers on the tan floor, death-panel words, Help/Settings fold); FIGHT-READ-1 resumed after the reaper fault; phone rows on zcode |
| 21 | "intentionally designed and configured" enemies, "cool swarm levels" | SWARM-VERB-ROUNDS-1: rounds 1-5 a one-verb ladder (telekinesis pack, Tab-lock strafer, rope, heavy only thrown mass hurts, ace in the chaff) | neon1 | queued 09:05 |
| 22 | (VM boot 09:00, issue #1355) the three verbs don't work end to end on the real route: no Tab lock, TK box not drawn, Backspace leaves the freeze, F release doesn't throw, "LOADING..." stays in combat | five fixes, one per lane; lane 1 replays a 5-check verb play on every push until 5/5 | input, render, tk-sim, rope, screens; lane 1 | routed 09:25 |
| 23 | (12-07 10:14) "the advisor should be instructing you on the taste of how to balance all these things and identify the highest ROI workflows" | the advisor ranks the work at every beat and on every lane report that changes the picture; the lead runs what it ranks first, not what is merely next in a queue | lead | in from 10:15 |
| 24 | (12-07 10:18) "how best to use the next 24 hours for building the game experience we are envisioning, globally across the game ... cover this entire game and upgrade everything to a consistent level of high quality from a game design principles perspective" | a whole-game review by design principle (every place and system, graded from existing frames, rows and code), ranked by the advisor into one 24-hour plan across every lane and seat; the verbs at 0/5 stay first | lead + advisor | in progress 10:18 |
| 25 | (12-07 10:20) "which definitely includes how to actually utilize the hardware in playing the game so it is not bottlenecked, which large architectural changes would probably unlock stuff like that" | the 24-hour plan carries a hardware section: where a frame waits today (main thread, worker sim, GPU, compile, upload), the large architectural changes that put the idle cores and GPU to work, each with what it unlocks, its cost and whether it lands before or after the show | lead + advisor; VM lane 2 measures | in progress 10:20 |
| 26 | (12-07 10:21) "performance is still a huge problem but needs to be considered among game-wide coverage and consideration" | performance is ranked in the same list as every other quality gap (by what the player feels), not run as a separate program | lead + advisor | in progress 10:21 |
| 27 | (12-07 10:23) "some of these things might require multi step workflows that will prepare the code so you can make a difference at all and then implement the optimizations, so get creative how to get the performance gains we want" | performance is planned as staged programs: the enabling restructure first (the step that makes the gain possible), then the optimization, each step landing wired in; a judge panel of independent approaches picks the program from the whole-game hardware findings | lead + advisor; render, bodies, sim lanes; VM lane 2 measures | in progress 10:23 |
| 28 | (12-07 10:34) "you shouldn't really be changing your running workflows much ... your overall task has always been to prepare the game for the [show] and find the highest ROI tasks to actually make real progress in the next 24 hours ... all I've been saying is only feedback and notes about that ... by no means exhaustive ... whole-game reviews and whole-game coverage ... have all agents paying attention for a checklist of wonkyness and weirdness and feeding that into the advisor for a global solution set so nothing is stepping on anything's toes, the most efficient way" | owner notes are feedback into one plan, not new programs; running work is not re-steered per note. ONE wonkiness checklist: every builder, seat and VM lane appends anything weird it sees outside its own job (sweep-0107/rows/wonky.jsonl; VM lanes on #1355) and does not fix it itself; at each beat the advisor turns the whole-game review plus that checklist into one global solution set, one owner per file | every agent; lead + advisor | in from 10:35 |
| 29 | (12-07 ~10:40) "devin has full usage on devin local again and the account dies completely tomorrow so we have to use that / The best model ... is the \"fusion\" model with Gemini Neon as the parent model and SWE-2.1 at the highest reasoning ... as the child model ... when you get the plans back from the advisor blast a whole agentic pipeline" | local Devin seats run Fusion (Gemini 4 Neon XHigh + SWE-2.1 sidekick; Medium is the highest sidekick Devin offers) on the one account that has it (acct3); fleet seats fusion1..fusion6 through the safe queue; the advisor's order is the packet list | lead | fusion1 canary started 10:51 (SWARM-VERB-ROUNDS-1); five more packets written |
| 30 | (12-07 ~10:45) "DO NOT dispatch any cloud VM lanes in devin with any model besides just plain SWE-2.1 ... only dispatch local", corrected (~10:50) "just use the same current 2 VM lanes, don't dispatch NEW ones I meant" | exactly the two existing cloud lanes, plain SWE-2.1 only; never a third cloud session or VM | lane keeper | in force; keeper switched sends to plain swe-2-1 |
| 31 | (12-07 ~10:55) "there are 2 cloud sessions currently, that wont hit rate limits, more might, so just use 2, but those 2 are important to constantly redline / local agents run fusion" | both lanes busy every minute: the next order is ready before the current one ends; lanes carry the live checks (Tab circle, telekinesis in the owner's grammar, F rope) on named commits | lane keeper; lead | in force from 10:56 |

| 32 | (12-07 ~22:15) seats sit idle; Neon/Fusion for taste work, DeepSeek for bulk; "identify all the weak areas ... globally attack ... make sure neon, fusion, or opus reviews work before merging" | every seat has a run and the next packet queued; the Opus refute gate runs on every range before a push | lead | in. Neon (Gemini) is out until 12-13; Fusion's weekly quota is out |
| 33 | (~22:35) "agy cannot reliably run opus" | never run a Claude model through agy; the Opus gate is Claude Code Opus subagents | lead | in force |
| 34 | (~23:00) the backend is still spaghetti; stop tuning; "3x faster game, 5x faster boot times, 1000x less hitches and freezes and pop ins" | five replacements: A AI core, B body authority, C system schedule, D boot, E presentation. Each lands with the old code deleted and one number measured on his laptop. If stage 1 misses its multiple, the approach changes | lead + advisor; Opus designers + critics (workflow wf_309bc7da-687) | briefs being written to `briefs/rebuild.*.md` |
| 35 | (~23:10) "why would anything be finished and not switched on? Either it works or it doesn't" | Switch-on stream: every default-off switch, unwired module and second path becomes ON or DELETE. Sweep wf_e15f60cd-fc3 with an Opus judge. The lean render tracks B-E (bodies, passes, HUD, effects) go first | lead | sweep running. The 23:20 lean on/off pair is void: both arms died at worker init on a loaded machine |
| 36 | (~23:20) "there could [not] be a single thing that's higher ROI than simply switching something on" | row 35 is ranked first among the engine streams | lead | in |
| 37 | (~23:30) three waste sweeps; report 1 saved at `.devshots/waste-audit-2-2026-12-07.md` | each finding is filed under the replacement that removes it. The replacement designers' second pass reads all three reports. Mechanical convergence runs as one codemod script after the show | lead | report 1 filed (flight second path F13: builder running); reports 2 and 3 awaited |
| 38 | (~23:40) "don't save anything to random folders and assume it's going to magically create the value" | every packet and brief names the files it must read; this README is the one board | lead | in |
| 39 | (~23:45) "manage all these research streams and feed them into work streams" | the stream table below | lead | in |
| 40 | (~23:50) "collect the information and call the advisor ... you don't have a coherent global plan" | the advisor wrote the plan below (23:55); the lead calls it at every beat and on every report that changes the picture | lead + advisor | in |
| 41 | (~23:20) a new logo: the white spray-painted punk smiley with X eyes; "a cool stenciled look" for the game icon, the transparent version "in some places" for a punk vibe; it "helps define the direction": tie UI, UX, play and speed into one experience and polish the weakest points | the logo is the app icon (dark backing at small sizes); in the game it is a tag beside the title wordmark, the emblem of the Run Over screen and a spray-in on the loading veil. The spray-tag punk look is the brand voice when screens are judged | Sonnet builder (Screens) | building |
| 42 | (~23:30) waste report #2 pasted (`.devshots/waste-audit-3-2026-12-07.md`, W2-F1..F15); report #3 (more detailed) coming. "Lay out the plans in a unified system built to be fired off by parallel agents", first hour vs later, old plans mined for creativity; wait for report 3 before the advisor plans | workflow wf_241e511b-8fe mines every plan source (build_map, design/overhaul, codex, owner vision, the three audits, the five rebuild briefs) into `plans/first-hour/catalog/` with code-verified states (unbuilt / partial / built-off / on). When report 3 lands, the advisor turns the catalog + report 3 into the unified plan as jobs-v2 ops. Tonight the deepseek swarm takes only work that cannot touch the player (W2-DEAD-DELETES-1) | lead + advisor | mining |
| 43 | (~23:35) "the game looks blurry a lot"; 720p internal so it does not bog the machine, a 1080p setting, "filters or effects" that make it look and feel awesome; pointer VFX, the enemy selection marker, camera framing; "the swarm mode with those 3 levels could be totally awesome" | blur cause: the canvas drawing buffer itself is 720p and the browser stretches it; the vendored FidelityFX CAS pass is off in every preset. Fix: display-size buffer, scene at 720p/1080p/native internal, CAS upscale + sharpen, HUD native; Render resolution setting 720p / 1080p / Native (render builder, 23:40). The rest is the look-and-feel stream in the unified plan | render builder; lead + advisor | building |

## Show checklist (advisor, 12-07 23:55). Every packet names its row.

| Row | Ready means | Last verified (commit, how) | Open reds | Stream |
|---|---|---|---|---|
| 1 Launch & boot | Play desktop: title, then Swarm round 1 and Adventure flight, cold, with no error | 5eb670d1017: Electron dev New Game reaches flight (local). 9089292ac4c: T4 6/6 cold Swarm boots, lean on; lane 1 two cold boots, no console errors | **The player build has failed its boot-diet gate since 7ee4a93b014 (12-06 21:12): the title reaches src/render/loadSession.js and hitchClassifier.js, so Play desktop cannot build a fresh player version** (builder moving both leaf modules to src/core, 23:20). Worst lean drain 234 ms at first flight (lane 1) | Show build |
| 2 Swarm rounds 1-4 | every round reads, plays and ends clean | lane 1 order 22:50 (ten worst moments) | the same telekinesis instruction shows three times at once (card, banner, left panel); Wasps are about 30 px on a busy floor; telekinesis box edge (fix ready, below) | Verbs, Screens |
| 3 Adventure to first job | rope lesson, dock at Helios, take a job, hail the cutter | 7350af28959 rope-lesson arrow | ember trace (23:05): Alt and the HAIL chip pick the nearest answering ship; Mark first iron needs the Hitch ticket and 900 m; the chip is painted out in teach/fight. Design call: with the ticket, the cutter is the hail target anywhere in hail range and offers Mark first iron there; the chip shows when a ticket points at it (builder, 23:15) | Verbs |
| 4 Verbs | F ropes what you picked; RMB box catches what is inside it on screen; Tab/Shift-Tab pick; guns lead | refusal words, reach ring, Shift-Tab fixes on master | the telekinesis box is built with two cameras (fix uncommitted; check:sim passes); lane 1 re-test on HEAD | Verbs |
| 5 Frame pace & pop-in | no frame over 50 ms in rounds 1-4; nothing pops in the first 10 s | T4 worst frames 162-299 ms; 4 meshless required ships at +1.2 s (Electron dev) | sim 24.65 ms per tick in swarm12 (taken under load: retake quiet with swarm6, swarm12 and adventure as the baseline) | Switch-on, Rebuild |
| 6 Show-size screens | 1536x864 and 1280x720 read right | FH1-SHOW-SIZE-SCREENS-1 (zcode) | in-flight and Swarm states: FH1-SHOW-SIZE-SCREENS-2 queued | Screens |
| 7 Save/load | Save, Main Menu, title Load, resume | lane 2, 9089292ac4c: save, Main Menu, title Load, resume PASS | lane 1, same commit: after Save and Main Menu the title Load stayed disabled ("No save found yet"): a race between the save write and the title (builder, test first, 23:15). Tracked job and arrow after a load at dock-done (reader-side); docked returns in flight (after the show) | Screens, Verbs |
| 8 Sound | the first hour has its cues and no silence where a beat lands | none tonight | no evidence | Playtests |
| 9 Death & restart | death, Run Over, restart, both doors | none tonight | no evidence | Playtests |
| 10 Show build | a release candidate cut from the commit played at 08:00 and selected by 10:00 | none | 5eb670d1017 candidate stopped at the boot-diet gate (row 1), not the time limit. No build/player-release.json exists, so Play rebuilds from the working tree. Rebuild from the gate-fix commit | Show build |

## Streams (one writer each). Cutoffs: sim and save changes land tonight or after the show; 08:00 the lead plays the whole first hour on master; 10:00 the final candidate is cut from that commit; after that only words and screens change. The multiples start tonight on master and land after the show.

| Stream | Writer | Now | Next |
|---|---|---|---|
| Show build & pin | lead | gate fault found (row 1); builder moving the two modules, then proving it with a candidate from its commit | select that candidate in build/player-release.json; boot Play desktop on it once (driver ready: scratchpad show-boot.mjs); record the pin. Then make the boot-diet rule a node test so the next break shows in seconds, not at release |
| Verbs (sim/input) | integrator (TK camera fix, bloom drain, rope words, nine perf deletes) + Sonnet builder (hail the cutter; F on an out-of-reach pick always says TOO FAR · FLY CLOSER, test first) | lane 1 reds on HEAD after the integrator lands; the save reader-side pair only if a test shows it red |
| Switch-on (render) | one builder | void on/off pair | on a quiet machine, one clean on/off pair per lean track (frames over 50 ms, sim ticks per wall second, a matching still); then flip it and delete the old branch in one change, or delete the track |
| Second paths (sim) | Sonnet builder | delete flight.js and its selector (lands only hash-exact and 17/17) | the sweep judge's ON/DELETE list in rank order; floor gravity is the owner's call: one clip |
| Rebuild | Opus designers, then one builder | five briefs and five critiques being written | retake the quiet bench; build stage 1 of the one replacement the player feels most in rounds 1-4 and the Adventure opening; second designer pass over all three waste reports |
| Screens | Sonnet builders: title Load race (row 7); the punk logo (row 41). zcode FH1-SHOW-SIZE-SCREENS-2 queued (waits for free memory) | the three-times instruction; Wasp readability on the floor |
| Playtests | cloud lanes 1 and 2 on #1355 | lane 1 at 9089292ac4c: far denial silent (routed), quick-save not loadable from title (routed), round 4 never reached (harness); lane 2: save round-trip PASS, six cold boots worst frames 162-299 ms, none over 500 ms | sound (row 8), death and restart (row 9), Play desktop into a round on the pinned build |
| Bulk | DeepSeek | none (the perf deletes and the helper convergence were pulled at 23:55) | stale test reds, each checked against HEAD first: three worker tests ("lean transport unavailable"), four in handline-inference-senses |
| Gate | Opus refute subagent | tonight's six commits reviewed: OK, with four leftovers (fixed, uncommitted) | every range before a push |

**Seat roles.** Sonnet lanes: judgment and design-bearing builds (targeting, input, render, screens,
telekinesis). DeepSeek (his account): ≤2 h build packets with the design call made, split into
in-process subagents. Savant: whole-area reading and batch linker checks; never design. Devin cloud
VMs: everything that boots or measures on a GPU, plus fixes outside locally held files. agy (Gemini):
judging stills. The machine boots nothing.

**Beats** (the lead plays or a VM plays at each; each ends in a push): 10:00 telekinesis; 11:00
selection skeleton; 14:00 the three verbs together; 14:00-18:00 Swarm rounds composed around the verbs,
teaching, perf; 18:00 both doors played; 22:00 mechanics freeze; 12-08 10:00 text freeze. Cut order if
late: new ships/guns → telekinesis fire/shatter/freeze → pad selection parity → draw-to-fly commit B.

## Read

- `schedule-v2.md`: what is building now and the next waves, one job per lane per wave.
- `briefs/<job id>.md`: the build brief for a job. A builder's brief is its whole assignment.
- `jobs-v2.json`: every job (id, lane, files, intent, dependsOn, movesSim, priority, status). Search by id.
- Architecture law: [`design/program/engine/INVARIANTS.md`](../../design/program/engine/INVARIANTS.md),
  beside [`TARGET.md`](../../design/program/engine/TARGET.md). `design/decision-memo.md` is why the
  structure was chosen; `design/neon-*.md` are the designs two jobs are built from.

## Change

The plan is data. Never hand-edit `jobs-v2.json`, `waves-v2.json` or `schedule-v2.md`.

1. Add an op to `ops-v2.json` under the `lead` source (`edit` a job's fields such as `status` and
   `landedIn`, `add` a job, `removeDep` / `addDep`), with a `reason`.
2. `node plans/first-hour/apply-ops.mjs` (rebuilds `jobs-v2.json` from `jobs-merged.json` plus the ops).
3. `node plans/first-hour/reorder.mjs` (rebuilds `waves-v2.json` and `schedule-v2.md`).
4. Commit the four files together.

Scheduling rules the tools enforce: one writer per lane per wave (SIM, RENDER, SCREENS, SAVE, AUDIO,
ASSETS); at most one job that moves the simulation golden per wave; a job whose files collide with
another stays out of its wave; landed jobs leave the schedule.

Lead and Neon decide the architecture; the lead writes the design call into every brief.
