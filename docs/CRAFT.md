# What good looks like here

Read the part for your kind of work and open its example before you build. [BUILD_RECIPES](BUILD_RECIPES.md) says
which files to touch. The newest [ruling](../design/overhaul/00_RULINGS.md) beats this page and any plan.

**The game.** A space brawler about weight. You fly a tug, rope things heavier than you are and throw them. Whatever
tries to kill you can become your ammunition. Your friend, an alien swarm of tiny machines, lives at your pointer.
Swarm is a short run: fight, die, buy something, go again. Adventure is a wide, quiet world that remembers, so empty
that each find matters.

**The look.** Neon clockwork: second-hand steel, hand-cut stencils, hazard paint, machines whose job you can read.
Punk, a little horror. Light and fine particles belong to the alien. Ships look like their owners. Robin, the owner,
has thrown out fans of coloured sticks, confetti, symbols drawn in space, bare boxes and rings, thin wireframe, and
powers that win the fight for you.

**Pictures.** `node scripts/ci/look.mjs <topic>` downloads the newest ones, for instance `hall`, and prints their
folder.

**Size on screen.** Judge from the live chase and overhead cameras. A hull that fills the hangar may be
only 70 to 110 pixels long in a crowd. Can you see which end can hurt you and where to hook it?
Check over the busiest floor and across a shadow before spending triangles on fine detail.

## A hull or machine

**Great:** the Gravity Core (`hall`, `gravity-core-near.png`; `tools/blender/forge/ships/gravity_core.py`). A slug too
heavy for its size, held by three screwed jaws. You can see where to hook the Rope.

1. Write one sentence: who built it, what it does all day, what went wrong with it.
2. Get the outline right from above as a black shape: one big mass, two medium, a few small.
3. Start with a dark recess, mid paint and a bare catching edge. Let ownership change the shape and finish.
   A courier can hide its seams. Give a breaker mismatched replacement jaws and one polished bite.
   Try quieting the floor behind a lost ship before adding light. Save glow for something hot or live.
4. Put wear where hands and collisions reach. [FORGE](../tools/blender/forge/FORGE.md) has the kit.

**Usual mistakes.** Detail spread evenly: squint, and no shape leads. Fine noise everywhere: steel looks like leather.
Parts that touch nothing: look from the side.
In code-built models give edges a bevel or a worn bright line; a bare box reads as unfinished. `mergeGeometries` returns
null when one part is indexed and another is not, so call `toNonIndexed()` first. When you throw a model away, free its
materials as well as its shapes.
**Check:** `node scripts/fleet-look.mjs --file=<preview .glb> --views=chase,close,inspect`. It waits for the game lock
by itself.
**Stop** when a stranger could say what it does from the `chase` picture.

## A place

**Great:** the Helios freight rail (`world`, `adv-helios-traffic.png`): a turntable gear, loaded cars, lamps and the
broken ring behind, with your ship tiny against them. Ward Nine (`holds`, `ward-nine-dive.png`) is a split hospital
ship you weave through.

1. Decide what the place does when you are not there, and build that machine first.
2. Give the ship one thing to do there: thread it, tow from it, hide behind it, knock it loose.
3. Work in three sizes: one landmark seen from far off, a few pieces bigger than the ship, and small human things such
   as a lit window or a tally scratched on a wall.
4. Light the way in and the prize, and leave the rest dark ([LOOK](visual-assets/LOOK.md)).
5. Keep gaps wider than the ship, and positions relative to the sector
   ([PLACE_REGISTRATION](../src/data/PLACE_REGISTRATION.md)).

**Usual mistakes.** Scattered pieces with no cause: ask what broke and which way it fell. An empty middle. Tried only
in Helios: its origin is (0,0), so it hides a wrong offset.
**Check:** `npm run check:atlas-integrity`. `scripts/foundry-bench.mjs` draws the Foundry and the holds, standing
still, without the game; the command is at its top.
**Stop** when it has one picture and one move you would tell a friend about.

## An effect

**Great:** the boost kick (`adventure`, `adventure-kick-1.png`; `presentKick` in `src/render/vfx/shipTrickVfx.js`).
One short thick burst leaves the jets that did the pushing, stays where it was fired and is gone in half a second.

1. Name the source (a jet, a torn edge, a hot barrel) and start the effect at its real position.
2. Give it the direction of the force, and let size follow power. A weak kick coughs.
3. Show it on the first frame, then let it fade: white-hot, the source's own colour, gone.
4. Let it light nearby hulls with a real light. Use the shared sparks (`spawnImpactSparks` in
   `src/render/vfx/combatContactVfx.js`), stay inside `vfxBudget.js` beside it, and check reduced motion yourself.

**Usual mistakes.** A ring or arc that touches nothing. Equal bars at equal angles. Brightness that hides what was
hit.
**Check:** copy `test/boost-picture.test.mjs`, which asks where the burst starts and which way it goes.
**Stop** when a still frame shows what pushed what, and which way.

## A hit

**Great:** the ram (`adventure`, `adventure-ram-1.png`; `presentRam`). The struck hull folds on the bow, its plates
fly on ahead, one light falls on both ships.

1. Move the struck thing first. To the eye the order is motion, sound, pause, debris, light.
2. Let mass decide. `COLLISION_CONSEQUENCE_LIMITS` in `src/combat/impulseKernel.js`: between ships, a speed change of
   3 staggers, 8 damages and 18 tumbles. A Wasp weighs 16, your Hitch 18, the Swarm's Iron Maw 1,200.
3. Leave the victim useful: a tumbling ship hits the next one, and its wreck can be thrown.
4. A ram into a ship holds time for 20 to 75 ms by weight (`src/render/timeBeats.js`); other hits do not. Keep pauses
   for rare, heavy blows.

**Usual mistakes.** A bigger flash in place of a bigger shove. A Wasp and a wall that hit alike. A pause on every
bullet, which feels like lag.
**Check:** a Node test that throws one body into another and reads speed, damage and credit.
**Stop** when light and heavy can be told apart with the numbers off.

## A flight or Rope change

**Great:** the kick in `src/core/flight/kick.js`. Each Shift press throws the ship where the keys point, now. The
Hitch cruises at 195, gains 195 from a full forward kick and carries three. An empty tank still bends the course.

1. Say which decision the pilot gains, such as saving a bad throw. If there is none, stop here.
2. Try the ship's card in `src/data/hullFeel.js` before the shared code. Light and heavy hulls should ask for
   different hands.
3. Answer on the press. Spread the recovery out, never the shove.
4. Give good timing more and bad timing less, never nothing. A sling within .034 s counts as perfect.
5. Try it with a load on the Rope, whose reach starts at 390 WU.

**Usual mistakes.** Smoothing the jolt until the press feels dead. Help that steers for the pilot. A change to one
hull that moves them all.
**Check:** `npm test -- flight`, then `node scripts/agent-loop.mjs sim flight-fixed-input --trace` before and after. A
good trace exits with code 4; read the `handling` file it writes under `.devshots/agent-loop/`.
**Stop** when the trace shows the difference you promised. Feel is judged later, by playing.

## An enemy or boss

**Great:** the Iron Maw (`world`, `boss-iron-maw-t800.png`; `src/data/encounters/capital-boss/iron-maw.js`). In Swarm
each broadside drops three shell cases, and then its mouth opens for you to throw them into.

1. Write its job (`ENEMY_JOBS`) and its answer (`ENEMY_TELLS`, such as "Step aside.") in `src/data/enemyJobs.js`. If
   the answer is "shoot it more", it is not finished.
2. Show the threat on its body before it acts: at least 36 ticks (60 are one second). A heavy blow gets 90, and its
   aim is locked before it lands.
3. Make the attack leave something: a mass, a gap, an exposed part.
4. Try it beside one enemy that changes the answer. For a boss, each phase changes what the pilot does.

**Usual mistakes.** An old enemy with more health. A warning on the floor while the ship looks asleep. A boss in a
room with nothing to throw.
**Check:** `npm run content:check`, and a Node fight with the answer and one without.
**Stop** when the answer works, ignoring it hurts, and a silly answer works too.

## A card or reward

**Great:** the Bounce card: one bounce, then two, then "Three bounces, and each one turns toward a ship"
(`SWARM_RANK_STEPS` in `src/data/swarmRanks.js`). Its neighbours are in `screens`, `pilot-cards-deal.png`.

1. Start from a new thing the hand can do or the world will do. The last rank should change how you play.
2. Say it in one plain sentence. Show a true before and after.
3. Try it with a card it should combine with.
4. Draw one huge subject doing it, on one flat colour: a picture of its own in `SUBJECTS`
   (`src/ui/pilotCardPosters.js`) and a line in `press.prints` of `assets/ui/generated/card-posters/manifest.json`.
   `test/card-posters-hang.test.mjs` fails for a dealt card that has none.

**Usual mistakes.** "+10% damage". A row no system reads, so the card does nothing: search for the reader. A card that
plays the fight for you. Powers and the friend follow their own plan, `.devshots/companion-1231/PLAN.md`.
**Check:** a test that makes the same move with and without the card.
**Stop** when a player could tell which card they hold with the HUD hidden.

## A mission or a find

**Great:** the Candle Fleet (`src/data/encounters/585-candle-relighting.js`). A tender relights 24 lamps along a
memorial, and one stays dark. Nobody shoots. In `1206-the-fire-sale.js`, beside it, a hauler sells cargo its buyer no
longer wants, and the market screen agrees.

1. Start from a person with a problem and the object that proves it.
2. Make the key moment something the ship does: tow, shield, thread, cut, follow. Allow two ways to do it; two buttons
   in a menu do not count.
3. Let the pilot see it before any text explains it.
4. Use what the game already knows: prices, traffic, what the pilot did last time (`priorOutcome`). Leave a mark that
   is still there on return. [BEAT-STANDARD](worldbuilding/BEAT-STANDARD.md) has the full shape.

**Usual mistakes.** Fly there, press a key, read a paragraph. A mystery with no answer written down. Three finds in
place of one good one.
**Check:** copy `test/candle-relighting-procession.test.mjs`. Finish it both ways, and once fly past.
**Stop** when two sentences tell it and the player does the deed.

## A screen

**Great:** Run Over (`screens`, `crucible-results.png`; `src/ui/screens/crucible.js`): your real ship in a painted
bay, where the killing blow landed, the price of the next upgrade and one big Play Again.

1. Write the one question the screen answers and the one button most players want. Make those two the largest.
2. Use a real thing from the game as the picture.
3. Keep body text at 13 to 16 px, never under 12, with contrast of at least 4.5 to 1.
   [STATION_STANDARD](../design/frontend/STATION_STANDARD.md) has the rest.
4. Try it at 1280x720, 844x390 and 390x844 with the longest names you can find.

**Usual mistakes.** Rows of equal boxes. Panels inside panels. Long names that overflow because only short ones were
tried.
**Check:** `node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=<id> --walk`. The ids are in
`scripts/lib/uiBenchCatalog.mjs`.
**Stop** when two seconds find the answer and the button at every size.

## Words on screen

**Great:** Kiln, who calls the fight (`src/data/kilnLines.js`): "Big one down. Small one did it." Dry, and about
something you can see.

1. Know who is speaking and what they want. [REGISTERS](worldbuilding/REGISTERS.md) has each faction's voice.
2. Eight words or fewer in a fight. Put the thing first and the joke last.
3. Use the game's words: Rope, haul, wreck, crate, Scrap, burst, round, run.
4. Take key names from `controlPrompt` in `src/ui/controlPrompts.js`; players change keys.

**Usual mistakes.** Praise from the announcer. Words from our code or plans, such as entity or Massline. A line that
explains the picture.
**Check:** `npm run -s check:player-facing-labels`, then read it aloud.
**Stop** when no word can go.

## A simulation rule

**Great:** `src/systems/terrainAnchors.js` checks for room only near the fight. It once measured every solid on the
map, which changed a far-off wreck and broke nine tests.

1. Find the one writer of the value: `node scripts/sf.mjs where <name>`. Change it there.
2. Use `state.rng` and `state.simTime`. Never the clock, `Math.random` or anything from the page.
3. Look only at what is near or awake. A read that fills in defaults is a write.
4. A changed save format needs a migration.
5. Heat, how wanted you are, runs from 0 to 1, and a pilot is wanted from 0.15. Adding 1 is the worst crime there is.
6. What pays once needs a flag that is saved, or a reload pays it again.

**Usual mistakes.** A second writer that wins on some ticks. A fix for the one id in the test. A new recorded
reference to turn a check green: only Robin approves those.
**Check:** the nearest test by name, then `npm run -s check:sim:quick`. Say in the commit if a replay moved, and why.
**Stop** when the rule holds for a neighbour you did not write it for.

## A speed change

**Great:** commit `51336e52e6`. It stopped asking the room's steel a question only loose bodies can answer. Swarm came
out about 8% cheaper on GitHub.

1. Choose from a GitHub time profile. Guesses here were 3 to 30 times too high. [AGENT_FAST_LOOP](AGENT_FAST_LOOP.md)
   has the commands.
2. Remove work: ask less often, of fewer things, or not at all.
3. Prove the output is the same, then confirm the gain on GitHub.

**Usual mistakes.** Timing on this busy laptop. A cache that costs more to check than it saves. Fewer enemies, dimmer
rooms or shorter effects called a speed-up.
**Check:** the same replay with the same result, plus a count of the work removed.
**Stop** if GitHub sees no gain. It misses anything under about 5%; keep such a change only if the code is also
simpler.

## A test

**Great:** `test/first-foundry-throws.test.mjs`. It flies the real throw, then the careless one that hurts you and the
one that misses.

1. Name it after what the player does, and drive it through input or the real system with real data.
2. Include the miss, the weak try and the neighbour that must not change.
3. Break the code on purpose once and see the test fail.

**Usual mistakes.** Setting the result by hand, then asserting it. Pinning a number that tuning will change. Ten tests
for one rule.
**Check:** `npm test -- test/<name>.test.mjs`.
**Stop** at one test for each way a player would notice it broken. Then compare your result with the example you
opened first: a passing test does not finish the job.

## Being creative inside a plan

The plan fixes the purpose and the limits. The rest is yours.

Plans go stale. Search for the name it gives; line numbers drift. If a fact it relies on is missing from the code, leave
that part out and say so. Never invent a field or a number to fill the gap. When you replace a stand-in, change the old
tests that named it in the same commit.

1. Write what the hand does and what the eye sees in the first second. Build that second first.
2. Take one real machine or animal and copy how it works: a log grapple, a railway turntable, an anglerfish. "Sci-fi
   reactor" gives you nothing.
3. Change one thing so that it surprises, as the Maw's shells do when you throw them back.
4. Cut one thing that nobody would miss.

Jot down three ideas and distrust the first: everybody has that one. If a better idea serves the same purpose in the
same files, build it and say so in the commit. Ask before you remove a feature, change a key or alter the story.

## Working in this checkout

- Others are editing the same folder. Run `git status --short -- <file>` first. If it shows edits, use `bash
  scripts/fleet/own-commit.sh begin --as=<job> <file>`, and the same script with `commit --as=<job> "<message>"
  <file>` at the end.
- Otherwise commit with `git commit -m "<message>" -- <paths>`, after `git add <path>` for a new file. Never reset,
  stash, switch branch, fetch or clean the tree. If `.git/index.lock` exists, wait.
- Always give `npm test` a name. The full suite can crash this laptop.
- Anything that opens the game or a browser goes through `node scripts/fleet/game-lock.mjs run -- <command>`. Most
  jobs need none. Do not wait in that queue; hand over when your Node check passes.
- Picture tools have no `--help`; they start drawing. Read the top of the script.
- Python's `open(path, 'w')` changes every line ending here. Pass `newline=''`. If `git diff --stat -- <file>` shows
  hundreds of lines for a small edit, that is why.
- If a change seems to do nothing, see [COMMON_BUGS](COMMON_BUGS.md), number 1.
- Finish with what changed, what you saw and what you could not check.
