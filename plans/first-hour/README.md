# The first-hour plan: the front door

SpaceFace's first hour (Swarm and Adventure, from the title to the end of the first boss). This page is the
only plan. Everything else is the job list, a build brief, standing direction, reference (`docs/`, which explains
code) or history (git). Old plans give facts about the code, never orders.

## What we are making

**The game.** You fly one small ship into a room full of mass: rocks, freight, wrecks, machinery, enemies. You
have guns, a rope and five powers. You rope a rock, whip around it, let go, and it goes through three Wasps. You
box a pack with telekinesis while time almost stops, drag the line, release, and they smash into each other and
the furnace wall. The room is the weapon, every gun trades damage for kick, and every bit of chaos on screen is
chaos you started. Swarm is that fight at full volume in a lit industrial arena: fifteen minutes, three arenas,
a build you can say out loud. Adventure is the same fight in a living system where you start as hired labour and
end up owning the rocks that pay for the guns. (Owner's words: `design/overhaul/01_THE_GAME.md`.)

**Look and feel.** Industrial machinery pushed to arcade energy, lit like a real place: every glow has a source,
space is deep blue-black, impact shows on the thing hit, never as a shaking screen. Sharp at any size, 60 fps on
the owner's laptop, nothing popping in. The punk spray-tag (X-eyed smiley) is the attitude, a slight drift on the
neon-clockwork industrial house style, never a reskin. The bar: a stranger over the owner's shoulder says *what is
that, I want to play it*.

**The hit (owner).** Swarm is an arcade dogfight brawler whose powers stack and combine until you are a god:
tether and telekinesis turn enemies into weapons, anything pushed hard enough tumbles end over end. Power-ups are
stacking primitives (pierce, bounce, +1 shot, flame, knockback and kin) that compose with each other and with rope,
telekinesis and tumble; combinations emerge, they are never authored one-offs. Adventure spreads that rush into
episodes. The game is an experience of distinct thematic moments tied to skill gain: unlocks are explicit (powers,
gear) and implicit (mastery of the physics opens strategies, the environment is a tool). Every brief answers: what
is this place's own feel, how does it mark skill gain, what does the environment let a master do here.

**Keep list (binding in every brief and review).** The Foundry stays an enclosed factory hall with downward gravity;
each open-space arena keeps its own law; the worn-metal neon look stays; Adventure's nebula and ringed planet, the
ship model, the HUD's typographic voice, the title screen and the three verbs stay. Each place is judged by its own
identity, never against concept art. Replacing a keep-list item needs the owner.

**Done means on.** A feature lands switched ON, wired into the ordinary route, checked, its switch deleted, or it
does not land. One system per idea, the old one deleted in the same change; build what a studio shipping in 2026
would build, sized for this engine. The built-but-off list (`catalog/built-but-off.md`) only shrinks.

## Where the work is

- **The work list:** [`fh2-jobs.json`](fh2-jobs.json). Each job: id, brief, lane (sim, render, screens, assets),
  seat, files, `dependsOn`, budget, `playerValue` 1-5, risk tier 1-3.
- **Status:** `node plans/first-hour/fh2-status.mjs` (counts), `--open` (one line per open job), `--lint` (list
  defects). A job is landed when a commit subject carries `[fh2:<id>]`.
- **One brief per job:** `briefs/<job id>.md`. The brief is the whole assignment; the design call is made there.
- **Who is working on what:** `NOW.md` at the repo root (live, untracked).
- **How much checking a job gets:** the three risk tiers in the root [`AGENTS.md`](../../AGENTS.md).
- **The live run:** [`CODEX-DRIVE.md`](CODEX-DRIVE.md) is how any agent keeps building without the lead: the loop, the failure modes we hit and their guards, the Codex rules, and the current Lead notes.
- **Reference catalogs:** `catalog/plan-catalog.json` (mined ideas with verified states), `catalog/built-but-off.md`,
  `catalog/regressions.md`.

## How to pick work

There are no waves and no schedule. Take any open job whose `dependsOn` have all landed and whose files nobody in
`NOW.md` is rewriting; among those, highest `playerValue` first (experience first: UX, stability, performance, then
cosmetics). Independent jobs run in parallel. Never two jobs on one file at once. Build to the brief, land it on and
wired in with the replaced code deleted. If your brief says to commit, end the subject with `[fh2:<id>]` and commit only
your own paths; otherwise the director lands it. Check to the
risk tier and stop. A job that fails twice: write two lines under "Changed approach" in its brief and move on.

## Standing direction (not orders)

- Owner's words: `design/overhaul/00_RULINGS.md` (rulings) and `design/overhaul/01_THE_GAME.md`.
- Architecture law: `design/program/engine/INVARIANTS.md` beside `TARGET.md`.
- The speed plan: [`PERFORMANCE-PLAN.md`](PERFORMANCE-PLAN.md).
- Playable flight, freezes, hitches: `design/overhaul/10_ENGINE.md`.

## Binding design calls (advisor, 12-08)

Briefs expand these and never overrule them. Any item that says "show" or "cut" is history: it is judged by the job
that carries it, not by a clock.

**Core loop: one escalation system.**
- The spine is the level-up hand of 3, dealt between rounds. The `pilotPickAtOnce` path is deleted.
- In a run everyone starts equal and all power is earned (replaces the 11-20 "options, never stats" rule for the
  in-run draft; see `00_RULINGS.md`).
- Guns: +1 Shot (parallel side-by-side bolts, not a fan), Bounce, Pierce, Flame, Knockback, Rapid Fire. Non-gun:
  Plating, Shield, Strong Mind (walks the five-row telekinesis table, replaces the dead Gravity Storm reference),
  Wide Mind, Long Reel. Rank cap 3, then 5 once the pooled projectile core lands. Rank pips on the cards.
- Hand rule: one slot ranks up something you hold, one is a partner, one is wild; the first hand always contains
  +1 Shot. The seven room legendaries become rare cards, at most one per hand, from about level 6.
- The Bench sells gear only (guns, hulls, heals, call-ins); trait modules become primitives. Forge and Taps stay on
  the Foundry floor. Delete weapon levels, the perk loadout (chain_reactor and overclock become cards), hangar rank
  code and the 15 shelf recipes. The five two-branch pilot evolutions stay as capstones.
- Primitives apply to every body you launch: flame, bounce, pierce and knockback work on rope-thrown and
  telekinesis-thrown hulls through collisionConsequences.
- Threat: no flat stat soup in rounds 1-10; from round 6 one champion per round with a named swarmThreats affix, on
  in the base course; hull tiers after round 10 (first check whether room-kill damage is absolute or mass-relative,
  and if absolute scale it on the same curve); Mirrorjaw copies your primitive ranks; space bosses get their own
  hull and a law-tied trick the player can turn on them.
- Density target: at most 400 live player projectiles, 30 hulls, 40 chunks, 6,000 GPU particles, sim at 12 ms a
  tick or less at that load (bench-sim-fight). Needs a pooled projectile core with no entity per bullet; past the cap
  new shots fold into existing ones as damage.

**Camera, cursor, feel.**
- One camera owner. A lock uses the Line's two-point fit, one code path; the ceiling is a minimum on-screen hull
  size, not a fixed zoom; past it the off-screen arrow points. Only a lock frames; the free pointer never pulls the
  camera. Swarm's throw release makes the thrown body the second frame point until impact (after the single owner).
- Pointer: the comet as built; make it read (size, tail, red, gray, blue), no ballistic arc, no spray stroke. The
  sigil gets stencil-cut runes, never the smiley. The soft locked ball is deleted; a hard in-world lead glyph
  replaces the DOM pip and #aim-reticle. Rope targets the selection; no diamond or pill while locked.
- Telekinesis zone is a colour cut-out (full colour inside, grey outside) with corner brackets, never a ring. Bullet
  time: widen 1.6x, grey, vignette; your ship, the Tab target and boxed bodies stay full colour; box edges are spray
  strokes. A short accent as a sweep lands is allowed only as tuning of the existing ease.
- Hero beats: a whole-world stop of at most 60 ms through timeEffects on the four section-6.3 beats, 0.8 s cooldown.
- Tumble gets a smoke-and-spark trail, flickering running lights and a hot RCS burst on recovery, no rim glow. Kills
  keep today's chunks, add a sound-only beat on the wreck split, cap live chunks, Foundry scorch decals later. Kill
  words are stencilled, only for multi-kills and hero beats. Fill the silent verbs in the synth pipeline
  (telekinesis:cast first).
- HUD: a telekinesis lead socket on the power row (readiness as its fill, shows the LB+X chord glyph); Gyre and
  Cloak leave the adapter. Speed is never the largest type; dim the bottom-third cluster in calm; never fold
  readouts into the hull silhouette. One stencil display face from one source for round titles, Run Over and
  station names. Station hub: keep the painting and four doors, drop the triplicate hull read-out, restyle strips in
  each station's own material.
- Reduced motion has one owner: the game's Motion setting decides, CSS keys off a root attribute, every direct read
  of the OS flag is deleted. The fight music track waits for the player to get hurt. The Swarm setup screen must not
  sell Rerolls or a Perks loadout the run ignores.

**Rooms and look.**
- Three rooms; the four law-only rooms and SF_SWARM_DOOR_ALL_ROOMS are deleted; Gauntlet folds into Swarm. A space
  room is one real landmark that is the hazard, plus drifting mass in reach inside a physical rim, one law-matched
  totem, variants for the roughly eight place-bound rounds, and a space boss with its own hull and law-tied trick.
- Enemy readability: try a tighter Swarm base zoom first (render only), rescale hulls only if that fails. Enemy
  identity is by job, not kind: hostile trims in a warm family, cool colours for the player and friendlies, a tell
  per job. Contact shadows in the Foundry only. Small hulls die in one rupture; medium and larger get the long
  throwable death (keeps the 40-chunk cap). Rocks themed per arena; the ghost-limb facet bug is fixed.
- DIE LAUGHING: fine lettering for close views plus one bold Hitch mark that reads at play zoom; no decal hides it.
  One directed-wear trim sheet for the player, raiders, wrecks and Foundry props; Helios civil hulls stay clean;
  never noise. Foundry: fix what exists, never rebuild props; walls draw dark steel; the cargo pod carries its
  stencil and hazard band at LOD2; the stale Foundry light bake is rebaked as the last asset step.
- Stations: civil and institutional get clean painted plate with livery (Helios: berth floodlights, lane beacons,
  stencilled berth numbers, tags only in the service bays); yards and outlaws get the worn Foundry look.

**Adventure.**
- One upgrade catalogue, two ways to earn it: Swarm drafts primitives per run, Adventure buys and fits them
  persistently and slowly (the compiler already counts fitted copies plus run records). Ship customisation is fitted
  primitive ranks at Shipworks. Every item has an Adventure-only path; Swarm progress only stocks it earlier. An
  Adventure episode is a composed fight in Swarm's encounter grammar at a world place, entered by choice. Hour one
  shows at most four factions.
- The spine is five beats (rope, raider, dock, the hull's ticket as the work lesson, free flight) built as ONE
  onboarding owner; the missing-three lines are deleted and drills folded. The 47-A sample is a towed rock whose
  mass reads wrong on the gauge; a black-hulled ship ropes it and you tug for it (first check whether the rope-contest
  raider AI can latch a towed body); the two outcomes converge at the next beat. The Hitch's first ticket: laser-cut
  the iron, then rope a pinned heavy boulder. Hour-one purchase: a Line head at 5k or less by minute 20 with no Swarm
  gate, plus rank 1 of one primitive; each hull's identity job pays best for that hull, mining is never lowest.
- Docking at Helios: switch on the existing berth window (read e02ee47db13, take one still first), then polish that
  one bay system. Friendly contacts use three colours only; a hailable contact gets a glyph inside the blue sigil and
  the lock frame holds ship and contact during a hail. Episodes need the 12 ms sim target inside a trafficked sector
  (Helios tick cost).

**Voice.**
- F is Rope everywhere, noun and verb (display strings only, never ids). The neutral announcer is deleted. Kiln gets
  one round-1 line, the wager card and the Run Over line, with the stat under her line; the world speaks as a
  deadpan ledger; the HUD stays plain.
- Swarm is the colony's blood sport on Kiln's floor, "the Pit". Helios's dock stops being "the Pit", "Reach" becomes
  place names only, the player Wasp gets a new display name (id stays). Kiln hosts all three arenas as her circuit,
  text first. Who you are is shown by the world (berth graffiti, The Skim) plus one stencilled canon line on the
  New Game veil. The punk mark is the crews' X-eyed tag, two or three per place, never on HUD chrome. The Hitch keeps
  a fixed personal mark; deed decals go on a second panel and never erase it; both mascots stay (B.T. ghost is the
  Hitch's nose art, the smiley is the crews' tag).

**Converge rulings.** Heist recovery (#29): ON then delete the flag. Shipworks read-outs (#27): delete, keep
stopDistanceEstimate. Momentum-inherited shots (#30): delete (they fight lead aim). hudMeta: leave alone. Switch
deletes (floor law, totems, Tracks C/D/E) happen once the flip is kept. Heat has one door (if the heat owner's
comment says witnessed incidents only, heists file an incident, the four `heat:add` emits go, tests assert heat
moved). flightDynamics.js waits until `resolveFlightProfile` and `FLIGHT_TUNING` move. Deletes of authored content
(waste W2-F11, built-but-off rows 27, 29, 30, the discovery tables) wait for the regression pass: product calls.
Totems flip only after a towed-coil-under-floor-law replay runs twice identically.

**Engine.**
- Hitches first. Measured (24-hitch-gc): the long-step mass is real work bursts in physics, fields, tacticalAI and
  actions, so spawn and death bursts get pooling and time-slicing first; then the allocation owner for the churn
  (run-envelope clones per kill in runSession, survivalWave String(id) mints, per-tick Sets in collisionConsequences
  and rockCore, combat trace canonicalising with the digest off); then the worker-reply residual in
  projectSimulationTurn (entity vitals, aux and domain diffs, event drain, spawn/ack assembly).
- Mean cost, replay-moving, so one sim writer at a time: continue the AI core port (PR 1365), no JS trimming; one
  batched sync for awake dynamic bodies (check whether the roughly 300 non-dynamic bodies are written every tick); one
  per-mode system set in the manifest rather than dormancy checks inside systems (verify the manifest lacks one).
  Render takes the next TARGET.md structure; GPU ms are taken per landed batch on the T4. Rebuild order: AI core,
  one presentation feed, body authority or system schedule (whichever the production bench shows larger), one
  particle engine, boot, mechanical convergence, save worker one-sourced.
- Boot is the worst player-felt number: the cold Swarm start spends about 100 s on first-time work (program link and
  pipeline warm-up, asset decode and upload, sector cook). Build what a released game does: a persistent shader
  cache, assets cooked and compressed at build time, streaming behind a playable first frame; the first boot job
  instruments per-stage loading-card times so every later job names the stage it cuts.
- Engine plans take only runtime-waste and save/load findings on the Swarm and first-hour route; accessor sprawl,
  dead exports and ForBench seams move no milliseconds and go to mechanical convergence. Every job names 30 or fewer
  files. A reverted job stays open, so its dependents wait for its new approach. Save joins the hitch list only if an
  autosave fires mid-flight in the first hour.

**How a reviewer judges.** Look and readability by opened frame; feel by one play; sound (every verb, hit, death and
round change has a beat); onboarding (first rope and first throw inside a minute from cold); performance (sim step
mean and p99 against 16.7 ms, cold-boot seconds, headless on the player build); stability (check:sim exact, lock
17/17, nothing from hidden screens during play); saves (old saves load, title Load and Continue agree); done means on
(`test/no-new-off-switches.test.mjs`).
