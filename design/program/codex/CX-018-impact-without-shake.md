# CX-018: Every hit lands on the thing hit. Most of it is built; this plan closes five real gaps, with no shake and no stopped time

Chunk: B · Wave 3 · Director's cut · 2026-12-02 · Track B (order: `PRIORITIES.md`)

Owners: `src/render/feel.js` (the one hit-feel owner), `src/render/vfx/**`, the instanced body draws (CX-001 stage 2:
the per-instance `flash` scalar and transform), `src/systems/tumbleStates.js` + `src/combat/tumbleStatus.js` (CX-013),
the wreck owners (`src/systems/salvage.js`, `src/systems/swarmArena.js`), `src/render/floorMarks.js` (CX-182), the
combat bus. It folds in the Swarm rows of CX-135.

## The owner's words
"Making screen shakes on events like a shot landing or shooting, considering how many swarms of tons of objects and
enemies are in this game, it would just cause the whole screen to violently shake out of control all the time."
R10: impact is felt on the thing that was hit. His #1 complaint on 2026-11-29 was bodies freezing while others move.
So: **no camera movement, no frozen frame, no slowed world, anywhere in this plan.**

## Read this first (Director's review, second pass, 2026-12-02)
An earlier Director's-cut draft of this plan ordered a new four-size blow table, a new "husk" body, the chips
`×2 · DOUBLE`, `×3 · TRIPLE`, `×4 · STRIKE`, and damage numbers shown only on heavy blows. The code was then read
end to end. Most of that already exists in a better-grounded form. **Those orders are withdrawn. If any of them was
built, remove it** and keep the shipped system named in the table below.

## What exists today (read from the working tree; keep all of it)

| Thing | Where | What it does |
|---|---|---|
| Three sizes of blow | `src/systems/masslineImpacts.js` | By closing speed: under 55 WU/s `glance` (feedback only), 55 `solid`, 95 `crushing`. Momentum = mass × speed |
| Damage from a thrown body | `src/systems/combat.js` | `momentum / 1600`, capped at 45, on solid and crushing only |
| Flash and sparks at the contact | `tether.whip_impact` in `src/presentation/cueRecipes.js`; `src/render/vfx.js` | 64 particles, one light, a white to `#ff8a40` flash for 0.28 s. Any ring sprite is drawn as a flash |
| The struck hull flashes | `src/render/hullHitFlash.js` | Two frames of emissive at 0.7 on any damaging hit |
| Dust, spall and a scar | `src/render/vfx.js` (`physics:impact`) | Spall particles, scar streaks along the tangent, dust puffs, a hull scar |
| A kill leaves a body | `src/systems/aftermathWrecks.js` | The whole hulk at the victim's pose and momentum, plus one thrown shard. `swarmArena.js` keeps the 40 nearest wrecks each wave |
| A slam kill breaks the hull | `src/systems/mining.js`, `src/systems/hullFracture.js` | Seam pieces, at most 32 alive |
| A wreck can be latched | `src/systems/tetherGameplay.js` (about 4148-4182) | Any body that is not a projectile, including a wreck made this round |
| Words for several kills | `src/data/swarmJuice.js`, `src/ui/swarmJuiceHud.js` | Within 0.6 s: `DOUBLE`, `TRIPLE`, `QUAD`, `SWARM WIPE`; `Pile-up N` when every kill in the window was a physics kill |
| The chain | `src/systems/swarmChain.js`, `src/ui/swarmHudLayer.js` | 4 s between kills; the readout and the cause line (`Thrown`, `Off the wall`, `The room did that`) |
| The path of a thrown kill | `src/render/masslineChainReadout.js` | A thin line through release, each contact, and the kill |
| The player is hit | `src/ui/damageIndicators.js`, `src/render/feel.js` | Wedges toward the attacker; a red edge pulse for a blow of 8% of hull or more |
| Damage numbers | `src/ui/floatingText.js` | **Off by default** (`settings.gameplay.damageNumbers`); 16 px, 24 px for a hit of 25 or more. Hit pips are a separate setting and stay on |
| No shake | `src/render/shakeAdmission.js`; `camera.js` in the working tree | Room causes are refused; trauma, kick and kill zoom are zero |
| A short hold on four hero beats | `src/render/feel.js` | At most 0.05 s, presentation only; the simulation never pauses (the ruling in `00_RULINGS.md`). Stays |
| "Stunt moments" | `src/systems/bulletTime.js`, a Settings row (`gameplay.stuntMoments`, default `cinematic`) | A pulse that slows the simulation to 0.8× for 0.2 s. On by default today. The owner has ruled it off by default: gap 6 |

## What is weak, why, and the fix

### Gap 1. Nothing bends
A flash says "hit". It does not say "heavy". No code squashes or stretches a struck body (searched: `squash`,
`stretch`). This is the one piece of impact language the game lacks.
**Fix (drawn only; the collider never changes):** on `tether:whipImpact`, the struck body's drawn transform is
squashed along the contact normal and stretched across it so its volume holds.

| Blow | Squash along the normal | In | Out |
|---|---|---|---|
| glance | none | | |
| solid | 8% | 60 ms | 140 ms, with one 3% overshoot |
| crushing | 16% | 60 ms | 180 ms, with one 5% overshoot |

Owner: `src/render/feel.js` writes a per-body squash (axis and amount) that the body's draw applies. With CX-001
stage 2 it is part of the per-instance transform; until then it is the mesh's scale. At most 12 bodies bend at once
(the nearest to the player win). Reduced motion: half the amounts, no overshoot. The player's hull bends too when it
is struck by a body of twice its mass or more.

### Gap 2. The first kill is not yet full ammunition
A fresh wreck can be latched, but the aimed throw is offered only for a body flagged `isChunk` or `throwable`
(`src/systems/masslineThrow.js`, about lines 73-94), and nothing sets that flag on the hulk a kill leaves.
**Step 1:** confirm this by test: kill a Wasp with guns, latch its hulk, and read whether a throw solution is offered.
**Fix if confirmed:** in `aftermathWrecks.js`, where the survival hulk is made (the block that sets
`runCohort: 'survival'`, about line 1949), set `throwable: true`. No new body type.
**Test:** kill a Wasp with guns; latch the hulk; the throw solution is offered; release into a second Wasp at 95 WU/s
or more; the second Wasp takes the crushing tier's damage.

### Gap 3. One thrown body, several kills: make the word certain
The words exist. What is not certain is which one a thrown body's kills produce: `Pile-up N` if the kill is classed
as a physics kill, `DOUBLE` or `TRIPLE` if it falls to the direct class (`src/combat/killCausality.js`, the style
family set in `combat.js` near lines 238-283; a whip kill carries `cause: 'massline_whip'`).
**Decided:** a thrown body's kills are physics kills. The word is `Pile-up N`, and the chain's cause line is `Thrown`.
**Test:** one thrown Wasp kills two Wasps inside 0.6 s; the announcer says `Pile-up 2`; the chain steps by the
shipped rule. Fix the classing if the test fails. Also make the bench fixture honest: `tools/ui-bench-overlays.js`
(about lines 75-84) says `DOUBLE KILL`; live code says `DOUBLE`. Read the word from `src/data/swarmJuice.js`.

### Gap 4. Scrap blinks out at the end of a round
At the clear, `src/systems/survivalRewards.js` (about lines 351-358) pays every chip still on the floor and deletes
it in the same step. The pickup range is now 80 WU in the working tree (CX-093; it was 800), so most chips are still
on the floor at the clear, and they vanish.
**Fix (drawn only; the simulation pays exactly as it does today, so the golden does not move):** when the sweep
deletes a chip, the renderer keeps a ghost of it for 0.45 s and flies it to the player's hull on an ease-in curve.
Ghosts leave in order of distance, the nearest first, spread over 0.25 s. At most 40 ghosts fly; the rest are simply
gone as today. Each arrival plays the shipped pickup tick, pitched up one step per arrival, at most 12 sounds.
**Check:** a strip of six frames across the clear shows the chips converging on the hull, not disappearing in place.

### Gap 5. "SHIELDS DOWN" is said twice
`src/ui/hud.js` (about line 2955) shows a `SHIELDS DOWN` pill for 2.5 s and `src/ui/alerts.js` (about line 744)
announces `SHIELDS DOWN` for 3 s. **Step 1:** photograph a shield break and confirm both are on screen together.
**Fix if so:** keep the alert-lane line; the HUD keeps its flicker but not its words. One message, one place.

### Gap 6. Slow motion: the stunt moment goes quiet, the heavy-fight pace comes on (the owner, 2026-12-02)
His words: "the flyby stunt camera thing can be kind of gotten rid of or relaxed, it was an idea, but now we kind
of do slow motion a little bit when there's a lot of things on the screen like combat and that helps performance
also, so that's kind of the same thing and a better idea."

**What exists (read 2026-12-02), and it is the opposite of what he believes:**
- The stunt moment is **on** by default: `stuntMoments: 'cinematic'` (`src/core/gameState.js`, line 87), a pulse to
  0.80× for 0.2 s (`MOMENT_SLOWMO_SCALE`, `src/systems/bulletTime.js`).
- The heavy-fight pace is **off**: `ADAPTIVE_PACE_DEFAULT = false` (`src/core/gameState.js`, line 15). Its code is
  whole and dormant in `src/systems/combatPace.js`: with 3 or more hostiles inside 720 × 640 WU of the pilot, and
  after 2 s of the pilot's own fighting, the world eases toward 0.88× (`COMBAT_PACE_MIN_SCALE`) over 0.5 s and
  back over 0.8 s. The music and ambience follow it (`ADAPTIVE_PACE_AUDIO`). A Settings row, "Slow-motion in
  heavy fights", appears when the feature is on. It was switched off as F2.11 of `design/overhaul/24_FINISH_PROGRAM.md`
  by an agent's reading of the owner's rule against adaptive picture quality. The owner's words above settle it:
  this is pace, not picture quality, and he wants it.

**Build:**
1. **The stunt moment defaults to off.** `stuntMoments` defaults to `'flow'` in `gameState.js`. In
   `src/combat/stuntRunRules.js` `stuntAssistProfile` returns `'cinematic'` only when the setting is exactly
   `'cinematic'`, and `'flow'` otherwise; the same in `src/save/profileSettings.js`. A profile that stored
   `'cinematic'` before this change is moved to `'flow'` once, by a migration, because it was the default and not a
   choice. The Settings row lists `Flow · continuous play` first and keeps `Cinematic · brief slowdown` as the
   option. Remove any camera framing that exists only for the stunt moment if `'flow'` leaves it without a caller.
2. **The heavy-fight pace is on.** `ADAPTIVE_PACE_DEFAULT = true`. Keep every number in `combatPace.js` as it is.
3. **Prove both halves of his sentence** on three seeded bot runs of rounds 1 to 10, before and after:
   - it fires when the screen is busy and not otherwise: log each ease-in with the hostile count at that moment;
   - it helps the frame: the median and 95th-centile frame time in rounds 8 to 10, before and after. Report the
     numbers as they are. If the frame does not improve, the feature still stays on (he also wants it for feel);
     say so plainly.
4. **One clock:** the pace scales the whole simulation through `timeEffects`, so everything slows together. Check
   one strip of a busy round for anything that keeps real-time speed while the world eases (a HUD timer, a
   particle, a sound) and list what you find.
5. Both changes move the recorded flight. Re-record the golden in the same commit and say so. Rewrite any test
   that pins the old defaults, with the new rule in its message.

## Build order
1. The three tests of gaps 2 and 3 (they decide whether there is anything to change).
2. Gap 1, the squash, with a strip of each size at the play camera.
3. Gap 4, the scrap flight.
4. Gap 5 and the fixture word.

## Targets
| Target | Measure |
|---|---|
| A solid and a crushing blow each visibly bend the struck body; a glance does not | two strips, opened and described |
| The hulk of a gun kill gets the throw solution | the sim test in gap 2 |
| A thrown body killing two says `Pile-up 2` | the sim test in gap 3 |
| No chip disappears in place at a round clear while fewer than 40 lie on the floor | the strip in gap 4 |
| One `SHIELDS DOWN` on screen at a time | a photograph |
| 0 camera offsets from any impact; no golden hash moves | `node --test test/no-screen-shake.test.mjs`; `npm run check:sim` |

## Don'ts
No shake. No camera offset. No new hold and no new slowed time. No full-screen flash. No ring. No second blow
table, wreck type or kill word beside the shipped ones.
