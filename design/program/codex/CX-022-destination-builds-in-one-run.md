# CX-022: Every destination build is reachable in one Swarm run, and feels like its sentence

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: C/F · Wave 4 · Owners: the pilot tree (`06_PROGRESSION_AND_ECONOMY.md` §2), level-up cards (`src/ui/swarmTeaching.js`,
the pilot cards), the Crate and the Forge (CX-023), and the weapon and power data

## The builds (01 §4). Each is a sentence a player can say out loud
| Build | The sentence | Parts |
|---|---|---|
| The Hummingbird | "I orbit the big ones and pour fire." | Hitch · Hose · Rigger |
| The Wrecking Train | "I drag three fighters through the rocks." | Atlas · Chain head · twin line |
| The Avalanche | "I plough the field into the carrier." | any hull · Rig:Plough · Shove:Avalanche |
| The Pool Shark | "I bank rocks into packs." | Hornet · Concussion · Bruiser |
| The Black Hole | "One press and they fall into each other." | Singularity Mortar · Pull:Implode · Bomb:Sinker |
| The Bolas | "I tie two together and leave." | Wasp hull · Coupler head |
| The Snowplough | "I don't dodge. I'm the obstacle." | Ironback · ram plate · Juggernaut |
| The Undertaker | "They never saw which way it came from." | Ghost · Tumbler (CX-013) · a gravity well (CX-014) |

Law 7: specialise or stay ordinary. A spread build is competent; a poured build breaks the rules.

## Build
1. **A reachability audit:** for each build, list every part, where it comes from in Swarm (card, Crate, Forge) and
   the earliest round it can appear. Missing parts are built: the Tumbler (CX-013), the Coupler head, the Singularity
   Mortar. Each new gun goes through CX-011's law test.
2. **Offers that lean:** level-up cards weight offers toward the branch the player has invested in (more than 2 points
   in a branch: at least one of the 3 cards from that branch), so specialising is possible without luck.
3. **The capstones break a rule** (law 7), one per style:
   - Gunner: the Hose's heat never locks while you fire at a target you are orbiting;
   - Bruiser: cue kills chain once;
   - Rigger: a second Line;
   - Conjurer: powers cost no cooldown on room kills;
   - Juggernaut: collision immunity under a speed;
   - Ghost: shots from out of sight crit.
4. **The proof:** a CX-007 persona per build that steers its picks toward its sentence.

## Targets
| Target | Measure |
|---|---|
| Each of the 8 builds is assembled by round 15 in ≥ 4 of 5 seeded runs by its persona | `bot-run` |
| Each build's signature metric is achieved (e.g. Avalanche: ≥ 20 rocks ploughed into one target; Bolas: 2 enemies tied and killed by each other) | a per-build check in `metrics.json` |
| A spread build (2 points everywhere) clears round 15 less than half as often as a poured build | the bot |

## Don'ts
- No loot rarity tiers (a refusal). No random-only access to a build's core part.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The pilot tree and its cards: `src/data/pilotTree.js` — branches :41-51, tier gates :61, the six combat branches :70-136, capstones at :80 (Gold Thread), :90 (Newton's Cradle), :100 (Hurricane), :114 (Landslide, id `conjurer_avalanche`), :126 (Juggernaut), :136 (Phantom), evolutions :179-188, `isPilotCardEligible` :322-341, `deepestPilotBranch` :287, `pilotCardWeight` :434-439.
- The offer draw is `src/systems/runSession.js:924-950` (`_drawPilotCards`): the first card is guaranteed from the deepest branch, the second from an untouched branch, then two weighted draws; `drawPilotOffer` :695-709, `choosePilotCard` :711-750, reroll :753-792. The UI cards are `src/ui/swarmTeaching.js` + `src/systems/survivalDraft.js:600-665`.
- Swarm gear offers: `src/data/swarmDraft.js` (`SWARM_DRAFT_OFFERS` 38 rows, `fromWave` debut gates :140-230), `src/systems/survivalDraft.js` (shelf, evolutions, armory extras :260-330, :600-665, :1283-1305).
- Hulls and heads: `src/data/ships.js` (15 hulls), `src/data/lineProgression.js:44-75` (15 heads), `LINE_META_UNLOCKS` :94-100, `src/systems/ships.js:2811` (a head's `lineGate` reads `lineMetaEarned`), `src/systems/survivalRecords.js:761-771, 2130` (the earned-head bag).
- Cross-door source ledger: `src/data/swarmCrossover.js` — `adventureSourceClueForWeapon` :116-130 names where each gun comes from; `adventureSourceClueForHull` :132-140.
- The bots: `src/testing/bots/personas.js` (six styles), `src/testing/bots/pilotBot.js`, `src/testing/bots/runner.js`; the scoreboard adapter `scripts/converge/bot-session.mjs:14` defaults to `gunner:ordinary`.

**What already exists**
- A strong lean already exists: `_drawPilotCards` deals one card from the deepest branch before anything else, and `pilotCardWeight` weights by branch points. The plan's "more than 2 points in a branch: at least one of the 3 cards from that branch" is already satisfied, more strongly, at 1+ points.
- Five named evolutions exist (Orbital Saw, Wrecking Ball, Freight Train, Meteor Shower, Black Hole) and are offered on the armory shelf when both branches hold 4 points.
- The parts the plan calls missing already exist as data: Tumbler (`wpn_tumbler_m`, `weapons.js:529`), Singularity Mortar (`wpn_singularity_mortar_m`, :488), Coupler Head (`head_coupler`, `lineProgression.js:60`), Concussion Cannon S/M (`weapons.js:113,360`), Ironback (`ships.js:200`), Wasp hull (`ships.js:101`), Ram Plate (`mod_ram_plate` in `swarmDraft.js:100`), Plow powers and `conjurer_avalanche` capstone.
- The destination-build sentences mostly have code equivalents: Hummingbird = the Rigger branch's `Hummingbird` node; Avalanche = `Landslide` capstone; Snowplough = `Ram Plate` + `Snowplow`; Wrecking Train = `evolution_wrecking_ball` + `evolution_freight_train`; Black Hole = `evolution_black_hole` + Singularity Mortar; Undertaker = Ghost `Phantom`.

**Current numbers**
- 51 weapons, 15 hulls, 15 line heads, 71 pilot nodes, 5 evolutions, 9 branches (6 combat + 3 Adventure-only), 38 Swarm gear offers.
- Swarm offer pool contains **no** Concussion Cannon, **no** Tumbler, **no** Gravity Well, **no** Hose-family gun (`wpn_bank_stream_m`, `wpn_flak_turret_s`), and **no** line head. It has Singularity Mortar at `fromWave: 6` and Ram Plate at `fromWave: 1`.
- Of the eight destination builds, only **Avalanche** (any hull + Plow + Landslide) and a loose **Black Hole** (Singularity Mortar + Implode + a gravity weapon that is not offered) have all parts in the Swarm pool. Hummingbird (no Hose gun, Hitch not the Swarm starter), Wrecking Train (Atlas + two heads), Pool Shark (no Concussion), Bolas (no Coupler), Snowplough (Ironback not in Swarm), Undertaker (no Tumbler) cannot be assembled from the Swarm shelf today.
- The Tumbler is Adventure-only by design: `swarmCrossover.js:128` says "Prototype vault heist in Sedna Dark"; `src/systems/plants/tumblerVaultHeist.js` grants it through `ships:grantModule`.
- The Coupler is a cross-run meta unlock at 5 waves cleared (`LINE_META_UNLOCKS` :95), not a within-run purchase; a fresh profile cannot build Bolas in run one.
- The bots never draft: neither `pilotBot.js` nor `bot-session.mjs` calls `choosePilotCard` / `drawPilotOffer`. A persona cannot "steer its picks" today.

**Contradictions**
- LEAD-QUESTION: the plan says "Missing parts are built: the Tumbler, the Coupler head, the Singularity Mortar." All three exist. The real gap is access: Tumbler is Adventure-only, the Coupler is a meta unlock, and the Mortar is Swarm-legal from wave 6. Which does the plan mean — build the parts, or open the doors?
- LEAD-QUESTION: the plan's capstones differ from the shipped capstones: Gunner "Hose heat never locks while orbiting" vs shipped Gold Thread (pierce two ships); Bruiser "cue kills chain once" vs shipped Newton's Cradle (five-body chain); Rigger "a second Line" vs shipped Hurricane (double throw) with the second Line living on `head_multi_latch`; Conjurer "powers cost no cooldown on room kills" vs shipped Landslide (Plow); Ghost "shots from out of sight crit" vs shipped Phantom (fire while dark). Only Juggernaut's shipped capstone ("above cruise speed, nothing you hit hurts you") matches the plan's intent. Are the plan's six capstones new designs, or descriptions of the five shipped ones plus one?
- LEAD-QUESTION: "each of the 8 builds assembled by round 15 in ≥4 of 5 seeded runs by its persona" needs a drafting bot that does not exist. Is the bot work in scope for CX-022 or a prerequisite (CX-007/CX-080)?
- The plan says "no random-only access to a build's core part"; the Coupler is gated behind 5 cleared waves (deterministic but cross-run), and the Tumbler behind a specific Adventure heist. Both are non-random but not one-run reachable.
- The plan's builds name "Hose", "Chain head", "twin line", "Rig:Plough", "Shove:Avalanche", "Pull:Implode", "Bomb:Sinker". Several are not ids: Hose is a family (`gunFamilies.js:17`), "Bomb:Sinker" has no row in `src/data/bombs.js` or the pilot tree, and "twin line" is `head_multi_latch`. Codex needs the id mapping before it can audit.

**Risks and order**
- `src/data/pilotTree.js` and `src/data/swarmDraft.js` are read by save, UI, bots and balance. Adding offers changes seeded draws and every bot seed's build; the golden sim is unaffected but scoreboard comparisons move.
- Before adding parts, write the audit as a test over data: for each build, a list of required ids and the offer source that can produce each. That test will fail on the six unreachable builds and name exactly what to open.
- Bot drafting is the long pole. Add a `draftPolicy` to the persona and have `bot-session` call `drawPilotOffer`/`choosePilotCard` at each breath before any build-assembly target is measured.
- Order: (1) id map for every named part; (2) reachability test; (3) open the missing doors (Swarm offers or Bench stock); (4) bot draft policy; (5) capstone decisions; (6) only then the 4-of-5 target.
