# 03 — Combat: the atom both doors share

**Director, 2026-11-18.** The fight is the game (`01_THE_GAME.md` §3). This page turns the owner's
description into rules an agent can build and a reviewer can check. Read `design/FEEL_CONTRACT.md`
first: its bars B1–B13 stand except where §5 and §6 below amend B6 and B9.

## 1. The density contract — every item on this page carries it

The owner's test of every idea: *what happens when fifty of these happen at once?* So every work item
below states four things, and a packet built from it must repeat them:

1. **At ×50** — what the screen, the camera, the sound and the frame time do with fifty bodies doing it.
2. **Guardrail** — the existing rule it touches and *why that rule exists* (usually a past regression).
3. **Tests that move** — which pinned tests or goldens change, rewritten with the owner's sentence in
   the assertion message (FEEL_CONTRACT D2); goldens re-recorded only through `docs/COMMON_BUGS.md`
   §8/§10d with the causal diff written down. Never re-pinned to pass.
4. **Done when** — an on-screen result at the gameplay camera **and** a number from a seeded scenario.

---

## 2. The rope: mass decides who moves (ruling R12)

### 2.1 What the player experiences

| Target vs your hull | Tag on the aim reticle | What happens |
|---|---|---|
| 3× your mass or more, or bolted down (station, monolith, capital wreck) | **ANCHOR** | The line goes taut and *you* swing. Thrust becomes orbit. Reel in and you zip toward it. Let go and you are flung. |
| No heavier than you | **TOW** | It swings around you. Drag it, whip it, throw it. |
| Heavier, but under 3× | **TUG** | Both move. Whoever thrusts harder wins; a boost wins the tug. |

The words replace **TOO HEAVY**, which is deleted from the game. **Built 2026-11-18** in
`src/ui/lineRelation.js` (one owner for the Massline bracket and the hover tag). TOW starts at "no heavier
than you" rather than ⅓ so the core Swarm act — a 16 t Wasp on an 18 t Hitch — reads as the throw it is,
not a tug. Thresholds tune by play.

**The mosquito** (Hitch 18 t on a Bruiser or an 80 t boulder): the player holds the cursor on the
anchor and fires while the rope carries them round it. **The crane** (Atlas 200 t on a 16 t Wasp): the
Wasp trails behind and the player drags it through the rocks.

### 2.2 Rules

- **Latching is never refused for mass.** Delete `entityOverLineClass` as a refusal and the overclass
  strain in `src/systems/lineProgression.js` (`update()`: the 0.62 reel / 0.55 turn factors, winch
  heat, the timed snap). Keep tonnage logging and class-ups.
- **Rope Class becomes the rope's budget** — the three numbers in `DEFAULT_MASSLINE_DEF`
  (`src/core/constraints/masslineController.js`) scale with class: `maxTension`, `maxYank` and reel
  power under load, plus reach. Class I is the current tuning. Starting curve: ×1.0, 1.35, 1.8, 2.4,
  3.2, 4.3, 5.8, 8.0 for classes I–VIII.
- **Overload pays out, it does not snap.** When tension exceeds the budget the winch slips: rest
  length grows until tension fits. Only a *catastrophic* yank (above `catastrophicRatio` × budget)
  breaks the line, and it announces itself for 0.6 s first: the cable frays visibly, the creak splits
  into two notes (doc 18 §1), the strain gauge goes red.
- **Reeling on an ANCHOR pulls you**, at the class's reel power. This is the zip-line.
- **Guns while latched.** In the latched state the assisted-turn bound (`assistedTurnBound`,
  `src/core/flight/propulsionKernel.js`) must not drag the nose off the cursor: an orbiting pilot aims
  inward while moving tangentially. Release the bound while latched to an ANCHOR.
- **Class-ups still mean "you can throw something bigger"** (doc 17 sentence kept): a bigger budget is
  what lets a heavy body be *slung* fast without the line paying out.

### 2.3 Density, guardrails, tests

- **At ×50:** one rope per player (two with Second Reel / twin bridle). No per-body cost change.
  Tags show for the body under the cursor only.
- **Guardrail:** the "one weight rule" (2026-11-16) existed so the tag and the snap could never
  disagree — a body the tag allowed must never snap. Polarity keeps that promise more strongly: there
  is no mass snap at all.
- **Tests that move:** the weight-rule tests added with `entityOverLineClass` (2026-11-16) and any
  test asserting a snap for overclass mass. The throw-rate fixture (`throw-rate.mjs`, ≥ 95 % click →
  throw, FINISH-LINE) and SWING-01 (thrown 2.1 kills of 5) must not move.
- **Done when:** (a) on screen: Hitch latched to a Swarm boulder orbits it while firing inward, the
  word ANCHOR on the reticle; Atlas drags a Wasp through a rock. (b) Seeded: Hitch on an 80 t anchor
  at cruise for 3 s — orbit radius within ±15 % of rope length, ≥ 80 % of shots aimed at the anchor
  hit it; Atlas towing a Wasp — the Wasp's displacement ≥ 6× the Atlas's.
- **Must not return:** any refusal or timed snap by mass; the text TOO HEAVY.

### 2.4 Heads — one list, built for real

Two head lists exist and neither is the design: `LINE_HEADS` in `src/data/lineProgression.js` (ten
behaviours, **no physics consumer for any of them**) and module heads via `masslineHeadId` (`tractor`,
`monofilament_sweep`, `twin_bridle`, `elastic_whip`) read by `src/combat/attachments.js`. Merge into
doc 11 §4's six, mapped onto what works:

| Head | Does | Built from | Order |
|---|---|---|---|
| **Hook** | the standard latch | today's line | — |
| **Coupler** | latch A, then B: A and B are tied to each other and your line lets go. Bolas, a raider tied to a rock, two heavies nose to nose | new: a Rapier rope joint between two non-player bodies, through the attachments owner | **first** — it is the clip machine |
| **Breaker** | a slammed rock splits into throwable chunks | the existing fracture seams | second |
| **Harpoon** | passes through a light body and latches the one behind | new | third |
| **Chain** | short, unbreakable; for dragging the enormous (the Tank's head) | `twin_bridle`/load mult tuning | fourth |
| **Reel** | winds fast, never swings (the Saucer's head) | `tractor` | fifth |

The other `LINE_HEADS` rows (Weld, Hush, Override, Bell, Spore, Index, Evidence Clamp) become **story
heads** — rare finds with one rule each, built only after the six. Until a head has a consumer it is
not offered anywhere.

- **At ×50:** Coupler cap of three live ties per player; each tie ends after 20 s or when cut.
- **Done when:** a stranger shown a ten-second clip of each head names what it does.

---

## 3. Guns: damage against kick (ruling R5)

### 3.1 The curve

Every gun is one point on a curve. Kick here means momentum delivered per second of fire.

| Family | Damage | Kick | The owner's words | Starting target vs a Wasp (16 t) at mid range |
|---|---|---|---|---|
| **Hose** | highest | ~none | "the minigun… soak them with constant damage but not knock them back visibly at all" | kills in ≤ 1.0 s of fire; moves it ≤ 0.1 screen depth |
| **Pew** | medium | small | "a pistol type weapon… they do damage" | kills in 1.5–2.0 s; walks it back ~0.3 depth per second |
| **Burn** | medium, over time | none — it melts | — | kills in ~1.5 s; hull glows and sags; a melted body is sticky ammo |
| **Needle** | high per shot | through-and-pin | — | one shot kills it and passes through two more |
| **Thump** | low | very high | "the cannon gun that wallops them… they become a weapon themselves" | by bullet alone ≥ 3 s; one hit sends it ≥ 1 depth in 2 s (FEEL_CONTRACT B5); into anything solid, it dies |
| **Boom** | medium, area | high, radial | — | scatters a pack |
| **Trick** | none or little | special | the "gravity blast… doesn't do any damage but sends them tumbling" | see §10 the Tumbler |

Heavies shrug at Hose and Pew and fear thrown bodies, Thump and hazards (doc 11 rule, kept).

### 3.2 Rules

- **The starter is a dependable pistol.** Holding the trigger fires every due ordinary shot.
  Use the fitted rate, spread, impulse and travel time. No heat gauge, vent, feathering bonus
  or substitute resource interruption. Preserve power cooldowns and special launch conditions.
  [R5 and the weapon exceptions](../../plans/first-hour/briefs/fh2.refvid.01-gun-reliability.md) govern both modes.
- **Rocks take kick.** Thump, Needle and Boom carry `environmentImpulsePerHit` so a loose rock becomes
  a cue ball. With a Kick gun equipped, the rock under the cursor shows a thin chalk line of where one
  hit will send it (1.5 s horizon, the one rock only). This is the "free to blast at asteroids to knock
  them into enemies" sentence made aimable.
- **A kill by collision still pays more** (doc 17 §3 stays). The gun path is viable; the room path is
  louder and richer.
- **Recoil is on the ship, never the camera:** Thump and Needle nudge the hull back a few pixels in
  presentation; Hose has none.

### 3.3 Density, guardrails, tests

- **At ×50:** a Hose stream is the most-drawn thing on screen. Tracers are instanced gold threads with
  one light per *stream* (at the muzzle), never one per bullet; hits produce target-local flashes (§6),
  not camera events or floating numbers.
- **Guardrail:** row 482 nerfed guns because standing off and grinding beat throwing. The answer now
  is the Pilot Tree: a Gunner build that wins by grinding is a *chosen* build, and it is slower and
  pays less Scrap than a Rigger's room kills. Measure both (done-when).
- **Tests that move:** `test/zc-a34-guns-nudge.test.mjs` (pins dmg 5) — rewrite with R5's sentence;
  FEEL_CONTRACT B4 ("starter ≥ 5 % of light cruise per hit") stays for Pew and **exempts Hose**, whose
  kick is zero by design.
- **Done when:** the family table above is met in a seeded trace (`node scripts/agent-loop.mjs sim
  <scenario> --trace`, doc 11 "Kick is measured"); a Gunner-only bot and a Rigger-only bot both clear
  Swarm round 10 on Fair, the Rigger faster and richer.

---

## 4. The five powers: force you can see (rebuild)

Seen at 301d3fb074 (`02` B5, B6): Pull is a white smear, Shove is a ring of flat orange crescents. The
owner: "the VFX makes them feel shitty, it's really cheap". The keys and verbs stay (1–5, merged
2026-10-22). Each power is rebuilt as **force + light + matter**: a shape that shows the force, a real
light that lands on what the force touches, and physical matter that moves because of it. Switch the
effects off and the bodies still go exactly where the picture said.

| Power | The force (physics) | The look (rebuild to this) |
|---|---|---|
| **1 Pull** | A well at the cursor that yanks for 1.2 s (README ruling 5). | A refracting lens at the well — the scene behind bends (screen-space distortion from the colour buffer, the technique AAA games use for singularities); a hot white point light at the core that **lights the hulls being dragged in**; debris and hulls streaking inward. Never a white sprite. |
| **2 Shove** | A forward punch: everything in the cone gets the kick. | A thin refracting pressure front racing outward; dust and sparks **shed from the surfaces it passes over**, aligned outward; every hit body visibly accelerates with a velocity streak; a light pulse at the emitter that lights your own bow. Never crescent sprites. |
| **3 Pin** | A bolt that reaches the cursor in ≤ 0.5 s and nails the body to space. | A spike that lands with a flash, a taut glowing cable from the body to a point in space; the pinned ship's own thrusters flare as it fights the pin. |
| **4 Bomb** | A sticky charge; detonates on Shove or on a second press. | A blinking lamp on the charge that **lights the hull it is stuck to**; detonation is a flash that lights the whole room for 0.25 s, a shock ring, kicked debris. |
| **5 Rig** (the plough) | A wedge field at the bow captures loose bodies; inside it their sideways motion is damped so the pack holds together and moves with you; press again to launch them all forward, energised (§5). | Tight electric arcs from emitter prongs on the bow to **every captured rock**, grinding sparks where captured rocks touch, a crisp refracting edge along the front of the wedge, a hot rim on each captured body. On launch: a bang and every rock's trail. |

**The plough is the owner's favourite sentence** — "bull doze with this cone straight through it and
now you're flying at the enemies… with 25 big-ass asteroids barreling towards them." So:

- **Capacity 25 bodies** on desktop presets (12 on phones). Rocks over the class budget are pushed, not
  captured.
- **No pinball inside the pocket:** rock-against-rock contacts inside the wedge are softened to
  separation only; a captured rock never strikes the player.
- **Launch:** every captured body leaves at the ship's speed plus a launch impulse, all energised for
  3 s. Impact on a carrier or a pack is the hero beat (§6.3).
- **Done when:** in a seeded field of 40 rocks, one plough pass captures ≥ 20, holds them ≥ 4 s while
  turning 90°, and on launch ≥ 15 travel ≥ 3 screen depths; on screen it reads as a wall of rock.

**Gyre** folds into **Pull: Leash** (doc 11 bend: "the well follows your ship — you tow a ball of
enemies like a flail"). **Cloak** becomes a Ghost-branch ability (§11). Neither keeps a dead slot on
the bar. Aimed powers act on **press** by default (the hold-to-preview of row 493 stays for players who
hold).

- **At ×50:** one light per active power (not per affected body); arcs and sparks are pooled and
  instanced; the plough's light is one strip along the wedge.
- **Guardrail:** VFX-02 (2026-11-17) capped smoke opacity over the player and champions; keep that cap
  for every power effect. LOOK-04's bloom budget applies.
- **Done when:** a stranger shown a muted five-second clip of each power names it; with effects off,
  the bodies' paths are identical (seeded comparison).

---

## 5. The calm world (ruling R11)

The owner: NPCs "constantly crashing into each other and triggering chain reactions of pinball
crashing and everything's exploding." Physics stays honest (FEEL_CONTRACT B6: a light hull that meets
rock at half cruise is badly hurt). The world is calm because its actors are competent:

1. **Loose rocks rest.** Field rocks spawn with zero linear velocity (spin is presentation) and sleep
   until touched. Nothing drifts into anything on its own.
2. **Spawns are clear.** Every spawner checks a clearance radius (2× body radius + 40 WU) and a 2 s
   predicted path; it retries elsewhere rather than spawning onto a body or a collision course. Swarm
   arrivals come through visible gates (doc 12), never inside the player's view.
3. **Pilots fly competently.** NPC steering uses time-to-collision against large bodies and each
   other and brakes when TTC < 1.5 s. Bench: 40 NPCs crossing a rock field and traffic at cruise for
   10 simulated minutes — **≤ 1 unintended hard contact (ΔV ≥ 18 WU/s) per NPC per 10 minutes.**
4. **One safety net.** A body is *energised* for 3 s after the player or a hazard moves it (gun kick,
   throw, Shove, Pull, plough, ram, freight, crusher, furnace), and anything an energised body strikes
   is energised in turn (one hop). A contact where **neither** body is energised cannot kill, cannot
   tumble, cannot open a law incident, and takes at most 15 % of hull. A non-energised death's blast
   displaces neighbours but cannot kill them.

- **At ×50:** this is the item that makes ×50 survivable. Measure it there.
- **Guardrail:** B6 was made provenance-blind because a hull that met rock at speed used to survive if
  no rope put it there — the A5/A6 "terrain is a scratch" defect. Energy is not provenance: a body the
  player shoved into rock is energised, so the slam is still lethal.
- **Tests that move:** none of B6's; add `test/ambient-calm-census.test.mjs`.
- **Done when (the census):** 10 minutes of idle Adventure in Helios plus three passive Swarm rounds —
  **zero kills and zero law incidents that no player or hazard caused**; SWING-01 and the throw-rate
  fixture unchanged.

## 6. Feeling the hit without shaking the screen (ruling R10)

### 6.1 On the body that was hit

- A two-frame emissive flash on the struck mesh (a per-instance uniform, not a new material).
- A spark spray from the hit point, directed along the reflection of the shot.
- A shield shell that ripples at the impact point (fresnel shell, hit-point ripple) when shields hold.
- **Damage that stays:** scorch and dent decals at hit points for the hull's lifetime; damage states at
  60 / 30 / 10 % — a smoke trail, then sparks and a flickering engine, then fire and a stuttering drive.
- **Death:** the hull breaks into two to four authored chunks that keep their momentum and come to rest
  as wreckage you can throw; a flash that lights its neighbours; debris.

### 6.2 On the player

- Your hull hit hard (≥ 8 % in one blow): a small camera kick *toward* the hit side and a red edge
  pulse on that side of the screen.
- Boost: the camera opens with speed (exists, FEEL_CONTRACT §C).

### 6.3 Hero beats — the only other things that move the camera

A throw kill on a heavy; a full-spin launch off the Rope; a plough launch that kills ≥ 5; a boss phase break. One at a
time, through `src/render/shakeAdmission.js`. These also get the only **hitstop**: 40–60 ms,
presentation-only (render time scale; the simulation never pauses, so replays stay deterministic), at
most once per 0.8 s.

- **No floating damage numbers.** Damage is read on the hull.
- **At ×50:** fifty hits per second produce fifty local flashes and zero camera events.
- **Tests that move:** FEEL_CONTRACT B9 is rewritten to §6.2–§6.3; the test enforcing "every collision
  ΔV ≥ 8 produces camera trauma" changes to "only player-hull and hero-beat events reach the camera".
- **Done when:** a three-minute Swarm round 10 recording has camera motion only at player hits and
  hero beats (count from the camera trace), and a muted clip still reads every hit.

## 7. Ships that tumble like they were hit

When a body loses its helm (FEEL_CONTRACT B11 hitstun law), its *mesh* tumbles in three dimensions —
pitch and roll about its velocity — while the simulation stays planar. The engine plume sputters, a
smoke-and-spark corkscrew trails it, its running lights flicker, and it recovers with a visible burn when
the hitstun ends. This is the owner's "tumbling like a TIE fighter end over end". It is presentation on
the mesh transform: cheap at ×50.

## 8. Flight feel — measure before touching

FEEL_CONTRACT B1–B3 and B13 are met; do not retune flight blind. Two measurements are owed:

- **More keys never make you slower.** Holding W while turning must turn at least as fast as turning
  alone (`assistedTurnBound` is the suspect). Seeded: 180° heading change at cruise, W held vs not.
- **The mosquito orbit test** from §2.3.

## 9. Enemies built to be abused

The roster (doc 12, fifteen kinds plus bosses) already contains the abuse cases — the dart you send back,
the dome you pull its owner out of, the raider that latches you. The work is behavioural:

| Tier | Members | Dodges thrown bodies? | Packs | Notes |
|---|---|---|---|---|
| Fodder | Wasp, Detonator Dart | **never** | bunch tight (separation ~60 WU, not 118) | They exist to be thrown and bowled. |
| Light | Corsair, Reaver, Ghost | one dodge per 4 s, telegraphed | loose | |
| Medium | Lancer, Jackal, Tether Raider, Anchor, Warden, Zealot | yes, with a 0.3 s wind-up you can see | role-based | |
| Heavy & bosses | Bruiser, Anvil, the six bosses | no — they are terrain | — | Turret slew ≤ 1.5 rad/s so a mosquito can orbit them. |

- `BODY_DODGE` (`src/ai/reflexes.js`, priority 0 for every pilot today) moves behind the tier table.
- Every attack telegraphs ≥ 0.6 s (doc 19). Every kind is sorted by silhouette and paint, not by a red
  ring (G08 row, `07` §6).
- **Done when:** fodder thrown-body hit rate in the staged fixture rises (measure before/after), and a
  stranger sorts the fifteen kinds by sight.

## 9A. Encounters: the cast is the fight (ruling R19)

A fight in this game is a small cast whose abilities interact. The player reads the cast, picks
which piece to remove first, and uses the verbs and the room to do it. Scale sits between a
Freelancer dogfight and a Crimsonland wave: a handful of ships in Adventure, dozens arriving in
groups in Swarm. The ceiling is the measured frame budget on the owner's laptop, not a target.

### 9A.1 Seven jobs

Every enemy kind does exactly one of these. A kind that does two is split or simplified; two kinds
that do the same job in the same way are merged. The job decides its minimap glyph (`08`), its
silhouette language (`07` §6) and what the player should do about it.

| Job | What it does to the player | The tell | The best answer | Kinds today (to verify from the code) |
|---|---|---|---|---|
| **Rush** | Closes and hits at contact, in a bunch | A tight pack turning in together | Shove or Plow through them; bowl a rock; they never dodge a thrown body | Wasp Swarmer, Choir Zealot, Mothlight |
| **Burst** | Dives and explodes | A rising whine and a straight dive line | Shove it back into its friends; shoot it at range | Detonator Dart |
| **Reach** | Hurts from beyond the player's guns | A long charge-up beam line on the floor | Close fast on the Rope; break line of sight with a rock; Pull it out of position | Lancer Sniper |
| **Wall** | Soaks fire and blocks; slow | Big, turns slowly | It is terrain: orbit it on the Rope, throw things *at* it, or tow it into the room's hazard | Bruiser Brawler, Kilnback, the bosses |
| **Skirmish** | Strafes, breaks off, comes back | Fast passes; one telegraphed dodge | Pin it mid-pass; lead with the cannon to knock it into something | Corsair Raider, Reaver Pirate, Scissorwake |
| **Deny** | Makes space dangerous | Mines, fields and domes that are visible objects | Use it: Shove enemies into their own mines; Pull the dome's owner out; kill the source first | Mine-Layer Jackal, Anchor Controller, Point-Defense Screen, Warden Escort |
| **Seize** | Takes a control away for a moment | A cable or lock line reaching for the hull | Cut or outweigh the cable (R12); kill the holder; the Rope never refuses, so tow *it* | Tether-Control Raider, Quiet Ghost |

A **Source** (Nest Carrier, Brood Queen, Hive-Hulk) is a Wall that makes Rush units while it lives;
it is the priority target a wave is built around. Law ships and traders are not combat jobs: they
have reasons to be there and leave when the reason ends (`05`).

### 9A.2 What makes a cast

- **Two or three jobs per group, one of them the problem.** Rush + Reach: the bunch keeps the
  player moving while the beam punishes straight lines. Wall + Deny: a dome on a brawler that must
  be pulled apart. Source + Skirmish: escorts that peel the player off the carrier. Burst + Deny:
  darts through a minefield, which is a gift to anyone who Shoves.
- **Every cast has a soft spot the verbs open.** If a cast can only be answered by shooting
  longer, it is rejected.
- **The room is part of the cast.** A group arrives from a direction that puts rocks, lanes or a
  hazard between it and the player, so the first ten seconds offer a throw or a stage kill (§10).
- **Groups arrive, fight and end.** A group has an entrance the player can see coming (a gate
  flare, a formation on the minimap rim), and its end pays out. The next group does not start
  until the player has had a breath, unless the round's name promises pressure.
- **Nobody is parked** (R15). If a kind is not attacking, it is travelling, winding up, reloading
  or fleeing, and that is visible.

### 9A.3 One composer, both doors

One module builds every fight from the same parts: a cast list (kinds and counts), an entrance,
a formation and a target budget. Swarm rounds call it with a rising budget and the round's named
recipe; Adventure calls it for pirates, bounties, convoy raids and story fights with a budget from
the sector's danger and the player's standing. The existing Course (`src/data/swarmCourse.js`,
`swarmCourseCast.js`) and wave data (`survivalWaves.js`) become recipes for it; the Adventure
spawners move onto it (the world lead counted about 110 uncoordinated ship spawners). The five
finished encounters on `codex/pro-five-integration` are ported as recipes.

- **Budget, not head count.** Each job has a cost that reflects how hard it is to answer; a recipe
  spends a budget. Fodder is cheap, so a late Swarm wave can still be a crowd.
- **Brains are sized to the job.** Rush and Burst run the cheap pack brain (steering only). Reach,
  Skirmish, Deny and Seize add one behaviour each. Only Walls with phases (bosses) get a tactical
  brain. This is where the simulation time comes back.
- **Readable before contact.** The minimap shows each arriving group's jobs by glyph; the round or
  contract card names the cast in plain words ("Darts through a minefield").

**Done when:** a stranger can name each job after one meeting; each of the first ten Swarm rounds
is a different cast with a different best answer; an Adventure pirate fight, a bounty and a convoy
raid feel different because their casts differ; and a late Swarm round holds a smooth frame with
every enemy thinking and shooting.

## 10. The room is a weapon — stage kills

- **Swarm:** each arena's machinery (doc 15) kills: freight, crusher, furnace, sluice, pylons, mill.
- **Adventure:** each town's toy is also a hazard, plus three sector-scale killers: a **sinkhole** (a
  collapsed-star well in a frontier sector — light bends around it; a body pushed in stretches, spins
  and is gone), a **planet's limb** (bodies knocked into the upper atmosphere ignite in a re-entry
  streak), and a **star's corona** (hulls glow and cook).
- **The Tumbler** — the owner's "long-distance gravity blast laser… doesn't do any damage but sends
  them tumbling": a Trick-family long gun. Zero damage; on hit, 2.5 s of helm loss, a strong impulse
  along the beam, the §7 tumble. The kill comes from what the body hits. It is a Ghost/Bruiser
  centrepiece and an Adventure god-tier unlock (`05` §6).
- **Kills by the room are named,** once, dry: *"Into the furnace."* *"Under the freight."* *"Off the
  edge of the world."* They pay more than any gun kill.

## 11. Ghost — the stealth layer

Built on `src/systems/cloak.js` and the sun shadows of `07` §2:

- **Cold drift:** cut your drive and you coast dark — signature falls, your running lights go out.
  Inside a real shadow (a rock, a station hull between you and the star) detection falls further.
- **Sensor cones you can see:** patrols sweep visible search-light cones that land on hulls and rock.
- **Ambush:** the first attack out of stealth hits harder and kicks harder for 2 s.
- **Sabotage:** a sticky charge planted on an unaware ship (Bomb: Sticky) or a Coupler tie set while
  unseen.
- In Swarm it is a small branch (a decoy, a short vanish); in Adventure it opens heists (doc 13).

## 12. Director's pass · 20 December 2026: two views, the break, missiles, weight

A review of flight and the fight against this page. The verbs are right. What is missing is an
evasive verb, a reason to fly in the chase view, weight on a hit, and a throw the eye can follow.
Jobs are in [the work list](../../plans/first-hour/fh2-jobs.json); recipes 5, 7, 8 and 12 in
[the build recipes](../../docs/BUILD_RECIPES.md) show how each kind is wired.

### 12.1 Two views are a pair

| | Overhead | Chase |
|---|---|---|
| What it is for | commanding the room | the dogfight |
| The cursor | a hand over the whole room: box a crowd, place a Pull, see every flank | a gunsight on one opponent |
| Its strengths | powers, throws, reading the cast | guns, speed, the roll, flying up and down |
| Its glass | the room | a fixed boresight tick where the guns converge, a lead mark on the nearest hostile in range, edge ticks for threats outside the frame |

The wheel glides from one to the other and the pilot owns it. The game never switches view (R23). In
chase, powers aim at the point where the sight meets the play plane. No rings and no brackets around a
whole target. (CAM-WHEEL-TO-CHASE, PLAY-CHASE-SIGHT)

### 12.2 The break

Owner, 20 December: the chase view should fly like the classic rail shooters, with a roll as the
answer to a missile. The break is flight's evasive verb and is present from minute one (R7).

- **Input:** double-tap left or right turn inside 0.25 s. On a pad, two rebindable actions. On touch,
  a quick sideways swipe on the move thumb.
- **What it does:** a 0.45 s roll that slides the ship 1.2 hull widths sideways without changing its
  heading or speed.
- **What it beats:** during the roll's middle 0.25 s every missile locked on the ship loses its lock.
  It flies on along its last heading and may lock again only if the ship is back in its cone 0.6 s
  later. A roll is a dodge and not a shield: ordinary shots still hit.
- **What it costs:** 1.2 s before the next one. No meter. A roped ship may roll and stays roped.
- **The tell:** inside 1.2 s of impact the missile's mark pulses faster and its tone climbs. In the
  chase view the mark sits either side of the ship and closes like a clamp: roll when the jaws meet.
- It works in both views. In overhead it is a sidestep. In chase it is the reason to be there.

(PLAY-BREAK-ROLL)

### 12.3 Missiles are bodies

Guided weapons exist for the pilot and nothing in the cast makes the pilot answer one. A missile is a
body, so every verb works on it, and the best answer is to send it home.

- **Enemy missile law:** speed 240, turn 1.4, four seconds of fuel. Then it drifts dead, and can be
  roped and swung as a bomb.
- **Answers:** two gun hits kill it. Shove turns it onto its owner's side. Pull and Pin hold it. The
  break shakes its lock. A held body blocks it. Telekinesis catches it and throws it back.
- **Telling:** a rising tone from its bearing (`09` section 2) and a red tick on the screen edge.

(SIM-SEEKERS-ANSWERED)

### 12.4 Weight

- **A hit has weight on the body that was hit.** The struck ship jolts, flashes on the side that was
  hit and throws sparks. A kill hangs for an instant. Still no routine screen shake (R10). (FX-HIT-WEIGHT)
- **Walls bank.** A wall throws the ship back at 60 percent of the speed it arrived with, so a slam
  reads as a bounce, and thrown hostiles bank by the same rule so a throw can carom. A hard slam
  still hurts. Today the ship keeps a tenth of its speed and reads as stopped dead. (SIM-WALL-BANK)
- **One law decides what a collision does:** one function from closing speed, the two masses and the
  surface to damage and impulse. Four laws do this today and disagree. (STRUCT-ONE-COLLISION-LAW)
- **What you hold is a shield.** Any body the pilot is holding blocks hostile shots and beams, takes
  their damage against its own mass, and breaks through the ordinary fracture when spent.
  (SIM-HELD-BODY-BLOCKS)
- **Damage shows on the ship** in three stages, below 70, 40 and 15 percent hull: scorch at the real
  struck points; glowing seams that spit sparks; plates hanging open and a rough engine. For the
  pilot and for every hostile, with no new HUD. (FX-DAMAGE-SHOWS)

### 12.5 The throw can be followed

- **Before:** while a grab or a taut Rope is held, the predicted path of the heaviest held body shows
  as a short dotted stencil line that ends at the first thing it would strike, with that thing lit.
  It uses the same launch maths the simulation will use.
- **After:** a thrown body carries a tail in the pilot's colour for as long as it is a live projectile.
  Its length follows its speed.

(FX-THROW-READS)

### 12.6 The Rope, larger than life

Section 2 stands. The owner's 20 December ruling adds a kick on contact, an easy clean orbit, more
thrust on the line and a launch on letting go that grows with the spin. (PLAY-SWING.) A refusal is
never silent: the aim tag and a short cue say why. (PLAY-ROPE-NO-SILENT-NO.) Tension shows on the
cable before it matters. (PLAY-ROPE-TELLS)

### 12.7 Ships move like they have mass and a pilot inside

Drawn pose only, one owner: the nose dips on a hard brake and settles; heavy guns push the drawn hull
back and return in 120 ms; the hull swings toward the anchor when the Rope bites; every ship reacts
to a hit on the side it took it. Going fast looks fast: near dust streaks above cruise speed, two
parallax layers of debris, and a plume that follows thrust. (FX-SHIP-BODY-LANGUAGE, FX-SPEED-READ)

### 12.8 Fighting in depth

Inside a marked deep place only (`05` section 9A.5): shots travel along the chase sight's line, blasts
use true distance, the Rope latches and swings in three dimensions, and line of sight respects floors
and hatches. In overhead the fight stays level at the ship's own height. (SIM-HEIGHT-COMBAT)
