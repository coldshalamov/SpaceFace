# CX-116: The Pilot Tree, decided. Every node of the six styles and Industry (implements CX-045; keep existing node names where they match)

Chunk: F · Wave 4 · Owners: the pilot tree data and UI, and `06_PROGRESSION_AND_ECONOMY.md` §2 (its nodes win where
they already exist and match a row's intent; otherwise use these)

**Shape:** each branch has tier 1 (3 nodes), tier 2 (2 nodes), tier 3 (1 node) and a capstone (a rule break). Values
deepen with tier (CX-045: +6% / +10% / +16%). Swarm fills it in a run and resets; Adventure keeps it.

| Branch | Tier 1 (pick any) | Tier 2 | Tier 3 | Capstone (breaks a rule) |
|---|---|---|---|---|
| **Gunner** | Steady hands (+6% fire rate); Cool barrels (+6% heat drain); Lead the target (+6% projectile speed) | Shred (+10% DPS vs moving targets); Hose discipline (Hose spin-up -10%) | Pour (+16% DPS while orbiting on the Line) | **Bottomless:** while you orbit a target on the Line, heat never rises |
| **Bruiser** | Heavy rounds (+6% kick); Cue sense (+6% damage from cue kills); Brace (+6% stability when firing heavies) | Knock-on (+10% damage to bodies you knocked into others); Wall slam (stun +10% on wall hits) | Wrecker (+16% kick with cannons) | **Chain reaction:** a cue kill launches the victim as a new cue ball, once |
| **Rigger** | Quick latch (+6% Line reach); Strong reel (+6% reel speed); Clean release (+6% throw speed) | Orbit (+10% swing speed); Anchor (+10% tow strength) | Line sense (the Sling window widens to 180 ms, CX-107) | **Second Line:** two Lines at once (CX-029) |
| **Conjurer** | Quick hands (-6% power cooldowns); Wide field (+6% power radius); Deep well (+6% Pull strength) | Avalanche (Shove:Avalanche bend); Leash (Pin chains to a second target) | Implode (Pull:Implode bend) | **Free casting:** room kills refund the power used for them |
| **Juggernaut** | Plating (+6% hull); Ram plate (+6% ram damage); Momentum (+6% top speed while heavy) | Snowplough (+10% Plow capture); Unstoppable (+10% stun resist) | Mass driver (+16% collision damage dealt) | **Obstacle:** immune to collision damage under 60% of top speed |
| **Ghost** | Cold drift (heat decays 6% faster); Quiet guns (-6% noise radius); Shadow sense (+6% stealth in shadows) | Ambush (+10% damage while undetected); Charges (sabotage charges unlocked, CX-039) | Vanish (cold drift engages instantly) | **Out of sight:** shots from outside the target's vision always crit |
| **Industry** (Adventure only) | Laser control (+6% laser yield of the wanted ore); Rover fuel (+6% dive time); Hold (+6% cargo) | Refiner (refining tier 2, CX-040); Drone pilot (+1 drone) | Architect (conduits up to 8 blocks) | **Foreman:** yards produce 20% more while you are within 2 km |

## Rules
- Node names are fixed by this table unless an existing node already matches the row's intent.
- Descriptions use the pattern `{effect}.`, e.g. `Fire rate +6%.`. A capstone shows its rule-break line as written,
  e.g. `While you orbit a target on the Line, heat never rises.`
- Swarm offers via level-up cards (CX-022: more than 2 points in a branch → at least 1 of 3 cards from that branch).

## Targets
CX-045's targets. Every node has a test of its effect. Poured beats spread by ≥ 30%.
