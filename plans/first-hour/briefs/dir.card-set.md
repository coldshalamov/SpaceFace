# Swarm hand and builds

## What to build now

Follow the [Swarm fight](../../../build_map.md#swarm-fight). The [rank table](../../../src/data/swarmRanks.js), [tree](../../../src/data/pilotTree.js) and [dealer](../../../src/systems/runSession.js) already ship. Start with a real offer and its consumer. Keep the fitted weapon, branch investment, next rank and paid redraw in the same test. Compare the effect on a lightweight Wasp, a heavy ship and a miss. An effect already present needs one verified trigger.

- The first choice changes the next fight. Long Reel scales the winch along with reach. Wide Mind pays for the extra area even in one box, with the same speed ceiling. Strong Mind raises that ceiling and shortens recharge.
- Swarm uses three points per branch with up to two evolutions. The next earned hand offers a finished build again after a pass. Check the full path from card to shot. Orbital Saw lets a bolt fired on the Rope pass through eight ships, even with Pierce III already fitted. A sealed wall still stops it.
- Keep the four power cards as single picks. Pull eats shots, Shove returns them, Pin arcs fire and Bomb plants new charges. Preserve the instant second press. No extra cooldown ladder, Chain or Sinker.
- Keep the live pair table. Firestorm, Strike, Flail, Fuse and the shield burst have consumers. Check those before considering another pair. Keep the forward four-bolt fan and the aimed Mind throw. Drop the proposed wing volley and forced box collapse.
- A short run needs an attainable evolution. Keep Meteor Shower and Pile Driver. They reward steering rocks and ramming. Reserve the existing boss reward and let the pilot redraw a hand they dislike. Keep the proposed haul-specific branches behind the owner’s swing decision.
- Turncoat takes three Rope and three Powers points. Grab an armed fighter with either one. The fighter keeps its place in the enemy count and turns its own gun on the pack. Its shots pay the pilot. The effect ends half a second after release. See [the earned hand and next fight](../../../test/swarm-break-controls.test.mjs).
- For the legendary gun rewards, count volleys that actually leave a barrel. Drumfire adds one ring of twelve on the fifth. Hot Streak turns bolts white at chain ten. A hot bolt passes through hostile hulls until its normal end or solid cover, once per target. The next shot after the chain drops goes back to normal. Keep the two existing save IDs.
- Test a turn with the real F input. Long Reel III reels light ships to a safe catch, Lasso sweeps enemies into the load, and Fuse burns a ship crossing the line. Compare a moving light Wasp, a full one, a cooldown crossing and a clean miss.

## Pairs in the current game

Use [SWARM_PAIRS](../../../src/data/swarmRanks.js) for partners and [swarmCardTricks](../../../src/systems/swarmCardTricks.js) for the name that appears on screen. The action emits `swarm:pair` with the pair ID and world position. Announce the result once it happens. A second receipt for the same hit cannot start another effect. Keep the shared gap and the longer gap before repeating the same word.

| Pick | What to prove in the next fight |
|---|---|
| Shot and Bounce | Ricochet sends two live shots away from one rock. Place a Wasp on each exit. A second Shot rank adds a hull bank. Do not let a bank immediately hit its source again or keep splitting. |
| Bounce and Pierce | Pinball crosses the first Wasp, banks off the next hull after the last pierce and can hit the first again. A lone Wasp takes one hit. Plain steel can end the shot. |
| Shot and Pierce | Lance Wall rewards aiming two different lanes of the same volley through one live ship with a third hit and a tumble. Two different volleys or a recycled target slot do not qualify. |
| Pierce and Flame | Burn Through wakes behind the entry ship. A second ship in the cone catches fire, the pierced ship does not hit itself, and debris and small creatures keep their own damage rules. |
| Shot and full Rapid Fire | Hailstorm sweeps extra lanes while the player keeps an aimed shot. Start the sweep only at full wind-up. A kill by the moving volley earns the name. |
| Shot and Shield | Return Fire sends a single bolt at the actual attacker on the next tick, no more often than once every quarter second. Preserve its life and bearing. An empty shield and a departed shooter give no answer. |
| Flame and Knockback | Firestorm starts where the burning ship lands. The contact still counts when the ship dies in it. |
| Plating and Shield | Battering Ram spends the charged shield at contact. If two ships are hit together, the pair buys one blast. |
| Long Reel and Flame | Fuse lights the crossing ship. Check a graze, a cooldown crossing and a second pass. |
| Strong Mind and Long Reel | Flail keeps the Rope on the box throw. Bring it around for a second hit. |
| Strong Mind and Knockback | Strike sends the next ship flying on impact. Check the second victim and a near miss. |
| Pull and Shove | Spit Back turns a caught enemy shot into ammunition. The returning shot has to hit another hull for credit. |

Try these with full ships and the optional Big Swarm before widening the hand. Hold Heavy Lift, Haymaker and Hogtie until a failed move shows what a new pick would solve. The proposed Dinner Bell, Nail Gun and Booby Trap repeat jobs the four live powers can already do together. Keep the existing floor, charge and cooldown controls.

### What leaves the queue

Crane already rewards holding a ship through a hard strike. Use the [same swing held and cut](../../../test/pair-rope.test.mjs). The Reaver takes the extra damage. A brush, an enemy driving into the load and a released Wasp each have their own result.

Keep Return Fire and Turncoat. Retire Hedgehog and Mutiny from the current deal. One repeats the shooter's reply and the other pays for holding no one. Hold Freight Drop, Static and Slipstream until the same gun-only, steering and deliberate-throw approaches show a missing choice. A hazard the player cannot aim can clear a lane before they get to make one.

The Deposit revive conflicts with the one-hull pact and the meaning of a cash-out. Keep the terminal hit, a single run record and a clean retry. Last Stand has its own test for healing on a ram.

## Earlier proposals, 20–21 December

The rest of this sheet preserves names and previous alternatives for older job links. The live decisions above supersede the corresponding recipes below.

**What the player gets.** Every level-up hand holds a card the pilot wants for what it lets them do next, and two
cards held together are a third thing with its own name. After ten rounds a pilot can say their build out loud:
"I'm running Minefield, I just got Dinner Bell."

**Files it touches.** `src/data/swarmRanks.js`, `src/data/pilotTree.js`, `src/data/pilotLive.js`,
`src/data/swarmDraft.js`, `src/systems/weapons.js`,
`src/systems/collisionConsequences.js`, `src/systems/tetherGameplay.js`, `src/systems/masslineImpacts.js`,
`src/systems/telekinesis.js`, `src/systems/fields.js`, `src/systems/powerVerbs.js`, `src/systems/impulseCharges.js`,
`src/systems/massSeed.js`, `src/systems/swarmElites.js`, `src/systems/swarmLegendaries.js`, `src/systems/swarmChain.js`,
`src/systems/runSession.js`, `src/systems/playerModifiers.js`, `src/combat/damage.js`, `src/ui/pilotCards.js`,
`src/ui/pilotCardArt.js`, `src/runtime/combatLineFrames.js`, `src/render/energy/energyMaterials.js` (with the
`src/render/flightPrograms.generated.js` re-bake), `src/render/vfx.js`, `src/render/actionVfx.js`, `src/render/timeBeats.js`,
`src/runtime/laneSimulationService.js`, `src/sim/runtime/simReadModel.js`, `src/render/weapons/recipes.js`,
`src/render/weapons/presenter.js`, the new `src/systems/turncoat.js`, and `assets/ui/generated/legendary-x3/`. No save changes shape.

**Check in play.** One Swarm run per build in Part E, picking its eight cards: by round 8 the evolution is offered,
every pair in its row has shown its word, and the Run Over names the build.

Designed by DIRECT-CARD-SET, 20 December 2026. Recipes: fight recipe 1 (card), 2 (pair), 3 (legendary and evolution).
Owner rulings and build_map.md win over anything here.

---

## Part A · Rules for the whole set

| Rule | The call |
|---|---|
| Rank caps | Every ranked card stops at **rank 3**. Wide Mind stops at 2. Chain Reactor is one pick. (CONTENT-CARDS-DO's call, kept: the owner's "bounce once, twice, three times and then the screen is filled" is ranks 1 to 3, and rank 3 is the screen-filling behaviour. `GOD_RANK_TOTAL` stays 12: four maxed cards.) |
| Rank 3 | Rank 3 of every ranked card is a named behaviour a spectator can see. Ranks 1 and 2 may be a number the player feels; their line never says the number. |
| Lines | One sentence, 12 words or fewer, second person, one concrete object. No multipliers ("twice as", "double", "+1"), no units, no seconds. Exception kept from the lead: "Four quiet seconds" on Plating. |
| Names | One or two words. A rename keeps the old id pinned with `{ id: '<old id>' }` in its `pilotTree.js` row, so saves and tests keep working. |
| Pairs | A pair is two **held cards**. The Rope's card is **Long Reel**. Pull, Shove, Pin and Bomb each get a ranked card (B4), so a power pair is a pick, not something every run has from round one. |
| Bends | Bend cards (Implode, Vortex, Heavy Shove, Shockwave, Deep Scoop, High Sluice, Chain, Sinker and the new bends) belong to `dir.power-bends.md` (DIRECT-POWER-BENDS) and CONTENT-POWERS-WHOLE. A bend never repeats a rank-3 behaviour in B4. The power-bends brief's "tool pairings" are things any pilot can do with two tools and carry no banner; the card pairs here carry one. Dinner Bell, Nail Gun and Booby Trap are card pairs and are not reused there. |
| Stealth | The Stealth branch is Adventure only (CONTENT-CARDS-DO marks it `swarmHidden`): Cloak is off in Swarm. |
| Doors | Ranked cards are Swarm only, as today. Adventure keeps every node marked `adventureOnly` below. |

**Where I disagree, in one line.** Pair and evolution names display in stencil capitals on the banner (as FIRESTORM does
today); the build map bans capitals for shouting, and a stencilled banner is a sign, not shouting, so it stays.

---

## Part B · The cards (36 in the Swarm hand)

Columns: **Ranks** is the cap. **Lines** are rank 1 / rank 2 / rank 3 exactly as the card prints them. **Last rank
adds** is what the pilot can do or see. **Picture** is what the card's poster shows. Every
card is a printed poster now, in the one ink of its branch (`tools/art/house-prints/README.md`; `src/ui/pilotCardPosters.js`
hangs it), so read "Existing art" as "its poster hangs already" and draw no diagrams. **Best in** is the build
in Part E that wants it most.

### B1. Guns

| Card | id | Ranks | Lines | Last rank adds | Picture | Best in |
|---|---|---|---|---|---|---|
| +1 Shot | `gunner_plus_shot` | 3 | Two bolts fly side by side. / Three bolts fly side by side. / Four bolts across your nose, and one off each wing. | **Broadside**: every volley adds one bolt from each wing at 75 degrees off the aim, full damage, no extra heat. The four nose bolts stay parallel (never a fan, as built). | Four parallel amber dashes off the nose, one more leaving each wingtip sideways. | Gunline |
| Bounce | `gunner_bounce` | 3 | Your shots come back off rock and walls. / Your shots come back twice. / Three bounces, and each one turns toward the nearest ship. | After each bounce a bolt steers up to 35 degrees at the nearest hostile in a 50-degree cone (`mod_smart_bank`). | A bolt zig-zags off two riveted wall plates and hooks into a ship on the third leg. | Tow Truck |
| Pierce | `gunner_pierce` | 3 | Your shots go through a ship. / Your shots go through two ships. / Your shots go through three ships and burst in the fourth. | The ship that stops the bolt takes a blast: radius 70, 20 damage, credited to the pilot. | One bolt punches three ship outlines in a row and bursts in a fourth. | Tow Truck |
| Flame | `gunner_flame` | 3 | Your shots set ships alight. / Burning ships light whatever they touch. / Burning ships drag a trail of fire that lights what crosses it. | Built today (`FLAME_RANK.trailRank` 3 in `statuses.js`). | A ship trailing a ribbon of spray-orange fire; a second ship catching as it crosses. | Tow Truck |
| Rapid Fire | `gunner_rapid_fire` | 3 | Your guns fire faster. / Every kill opens your guns' throttle for a moment. / Hold the trigger and your guns keep winding faster. | Every gun winds up while the trigger is held, to 1.8 times its rate at 2 s held (Spin-Up's ramp, all gun families). | A barrel with three heat bands climbing amber to white, streaked bolts leaving it. | Gunline |
| Knockback | `bruiser_knockback` | 3 | Your shots shove what they hit. / Your shots shove ships across the room. / A ship you knock flying knocks the next one flying. | Pass It On folded in: the first body a knocked ship hits takes the full kick. | Bolt hits ship one; chevrons carry it into ship two, which leaves with its own chevrons. | Minefield |
| Chain Reactor | `chain_reactor` | 1, wild slot only | Every kill blasts the nearest ship, up to four in a row. | Built today (`swarmElites.js`, range 520, 40 damage, depth 4). | Four ship outlines linked by a zig-zag fuse, a stencil starburst on each. | Gunline |
| Execution | `gunner_execution` | 1, tier 3 | Nearly dead ships die to your next hit, in chunks. | Built today: the chunks are throwable. | A cracked hull splitting into four chunks at one bolt's touch. | Gunline |
| Gold Thread | `gunner_gold_thread` | capstone | A bolt that kills keeps going. | A lethal hit does not spend the bolt; it flies on and its trail turns gold. Redesigned and dealt in Swarm. | One gold bolt stitching a straight seam through five ship outlines. | Gunline |

### B2. Knockback

| Card | id | Ranks | Lines | Last rank adds | Picture | Best in |
|---|---|---|---|---|---|---|
| Stagger | `bruiser_stagger` | tier 1 | A ship you knock hard can't fire for a moment. | Built today. | A knocked ship, its gun ports capped with stencil X marks. | Minefield |
| Billiards | `bruiser_billiards` | tier 2 | A ship you knock flying kills the first one it hits. | Built today. | Existing art. | Minefield |
| Wall Splat | `bruiser_wall_splat` | tier 3 | Anything you knock into a wall dies there. | Built today. | A ship flattened on riveted wall plate, a sprayed smiley beside the splat. | Minefield |
| Newton's Cradle | `bruiser_newtons_cradle` | capstone | A flying ship stops dead and hands its speed on, five deep. | Built today. | Existing art. | Minefield |

### B3. The Rope

| Card | id | Ranks | Lines | Last rank adds | Picture | Best in |
|---|---|---|---|---|---|---|
| Long Reel | `rigger_long_reel_rank` | 3 | Your Rope reaches farther. / Your Rope reaches farther again. / At full reach, your Rope snaps a light ship to your nose. | **Yank**: a full-reach catch of a light ship pulls it in with recoil and enough clearance to avoid a forced self-hit. The line stays live. | A Rope at full stretch kinked like a whip-crack, a small ship snapping toward the nose. | Puppeteer |
| Quick Latch | `rigger_quick_latch` | tier 1 | Up close, your Rope grabs the instant you press. | Built today. | A Rope hook closing on a ship one hull-length away, a lightning tick beside it. | Puppeteer |
| Hummingbird | `rigger_hummingbird` | tier 2 | Circling on your Rope, your ship flies and fires faster. | Built today. | The ship circling a rock on a taut Rope, speed lines and a bolt stream off its nose. | Tow Truck |
| Crane | `rigger_crane` | tier 2 | Anything on your Rope lands like something much heavier. | Built today. | Existing art. | Battering Ram |
| Cheese Wire | `rigger_cheese_wire` (new) | tier 3 | Your Rope cuts: any ship it sweeps across takes the hit. | The taut Rope hurts what it crosses, as the Monofilament Sweep head does. | A taut Rope slicing diagonally through two ships, each split by a bright cut line. | Tow Truck |
| Lasso | `rigger_lasso` (new) | capstone | Swing a full circle and every ship inside it is yanked in. | After one full turn of swing on a taut Rope, every hostile within the Rope's length of the pilot (up to 8) is hauled into the held body. Once per 4 s. | The Rope drawn as one closed loop, five ships dragged in to the knot at its end. | Battering Ram |

### B4. Powers and the mind (branch `conjurer`)

The four power cards are new ranked cards, family `power`. Ranks 1 and 2 fold Quick Cast in, per power, through
`pilotPowerCooldownScale(state, power)` in `src/systems/powerVerbs.js` (rank 1: recharge x0.8, rank 2: x0.6).

| Card | id | Ranks | Lines | Last rank adds | Picture | Best in |
|---|---|---|---|---|---|---|
| Pull | `conjurer_pull_rank` (new) | 3 | Your Pull comes back sooner. / Your Pull comes back sooner still. / Enemy shots fall into your Pull too. | Hostile bolts inside a live player Pull bend into its centre and die there. | A gear-toothed well drawing three ships and a stream of red bolts to its centre. | Minefield |
| Shove | `conjurer_shove_rank` (new) | 3 | Your Shove comes back sooner. / Your Shove comes back sooner still. / Your Shove sends enemy shots back the way they came. | Hostile bolts inside the Shove's radius when it fires reverse and become the pilot's. | A shove front; three red bolts turning white and reversing as they cross it. | Minefield |
| Pin | `conjurer_pin_rank` (new) | 3 | Your Pin comes back sooner. / Your Pin comes back sooner still. / Shots that hit a pinned ship jump to every ship near it. | A pilot bolt that hits a pinned ship arcs half its damage to up to 3 hostiles within 140 WU. | A ship nailed by a blue stake, three forks leaping from it to its neighbours. | Minefield |
| Bomb | `conjurer_bomb_rank` (new) | 3 | Your Bomb comes back sooner. / Your Bomb comes back sooner still. / A ship your Bomb kills drops a Bomb of its own. | **Daisy Chain**: each kill by the pilot's Bomb blast leaves a charge at the wreck that goes off 0.6 s later; three generations at most. | A stencil bomb bursting, three smaller bombs tumbling from the wrecks round it. | Minefield |
| Strong Mind | `conjurer_strong_mind` | 3 | Your throws hit harder and your grip comes back sooner. / Harder again, and sooner again. / A ship you throw bursts when it hits its second ship. | The thrown ship explodes on its second contact: radius 90, 34 damage (Volatile Hulls' numbers), credited. | Corner brackets round a hurled ship; it clips one ship and bursts on the next. | Puppeteer |
| Wide Mind | `conjurer_wide_mind_rank` | 2 | One more box in each grab. / One more box, and ships in one box smash together. | **Crush**: on the throw, bodies in one box are pulled to the box centre for 0.15 s so they collide, then thrown. | Six bracket boxes; inside one, three ships slammed together under impact stars. | Puppeteer |
| Cold Grip | `conjurer_cold_grip` | tier 1 | Ships you box go limp, and stay limp after the throw. | Built today. | A bracketed ship in frost-white stencil, its engine flames dead. | Puppeteer |
| Aftershock | `conjurer_echo` (renamed from Echo, id pinned) | tier 3 | Pull, Shove and Bomb go off a second time, softer. | Built today. | A Shove ring with a fainter second ring chasing it. | Minefield |
| Combo | `conjurer_combo` | tier 3 | A ship hit by two of your tools at once blows up. | Built today; CONTENT-DUO-CARDS adds the Rope and telekinesis as tools. | A ship caught between a Pull spiral and a Shove front, bursting. | Minefield |
| Landslide | `conjurer_avalanche` | capstone | Your Plow scoops ships your size or smaller and fires them back. | Built today. | Existing art. | Puppeteer |

### B5. Ramming and the body

| Card | id | Ranks | Lines | Last rank adds | Picture | Best in |
|---|---|---|---|---|---|---|
| Plating | `juggernaut_plating` | 3 | Bolt-on plate: more hits to break you, harder to push. / More plate, and four quiet seconds grow your armour back. / Your bow is plate now: ramming at speed costs you nothing. | Folds Ballast (rank 1 to 3: mass x1.1, x1.2, x1.3), Thick Skin (rank 2) and Ram Plate (rank 3: no collision damage on bow contacts within 60 degrees of the nose, at any speed). | A hull side-on with three riveted plates stacked, the bow capped in a stencilled wedge. | Battering Ram |
| Shield | `juggernaut_shield` | 3 | A shield takes the first hits. / A thicker shield. / When your shield breaks, it bursts and throws the room back. | On the tick the shield reaches 0: a radial shove from the pilot, radius 220, Shove's base force, once per refill. | A shield plate shattering outward like a cracked visor, chevrons throwing ships back. | Gunline |
| Snowplow | `juggernaut_snowplough` | tier 2 | Ram a ship your size or smaller at speed and it dies. | Built today. | A bow driving through a ship, its pieces spraying forward. | Battering Ram |
| Shoulder Check | `juggernaut_shoulder_check` | tier 2 | Boost into a ship and you knock it across the room. | Built today. | The ship mid-boost, shoulder chevrons, a ship flung off its flank. | Battering Ram |
| Last Stand | `juggernaut_last_stand` | tier 3 | Nearly broken, every kill and ram patches your hull. | Below 15% hull, each pilot kill repairs 10 hull (rams keep repairing as today). | A cracked hull with one fresh riveted patch, a wreck beside it. | Gunline |
| Dozer Blade | `juggernaut_dozer_blade` | tier 3 | Boosting, your Plow wedge rides your bow by itself. | Built today. | The ship boosting with the Plow wedge locked on its bow, rock piling ahead. | Battering Ram |
| Juggernaut | `juggernaut_juggernaut` | capstone | At speed, nothing you hit hurts you, and it hurts them more. | Built today. | Existing art. | Battering Ram |

### B6. Leaving the Swarm hand

| Card | Where it goes | How |
|---|---|---|
| Overclock | Rapid Fire rank 2 | Row, live id and rank data deleted; `swarmElites.js` reads Rapid Fire rank 2. |
| Spin-Up | Rapid Fire rank 3 | `adventureOnly`. |
| Drum | Drumfire (legendary, Part D) | `adventureOnly`; Adventure's Drum code stays. |
| Pass It On | Knockback rank 3 | `adventureOnly`. |
| Thick Skin, Ballast, Ram Plate | Plating ranks 1 to 3 | `adventureOnly`. |
| Quick Cast | the four power cards, ranks 1 and 2 | `adventureOnly`. |
| Wide Bore, Steady Hands, Hollow Point, Cue Sight, Run-Up | Adventure only | `adventureOnly`. Each was a number or a single gun's trick. |
| Stealth branch | Adventure only | `swarmHidden`. |

---

## Part C · The pairs (16)

The [current table](#pairs-in-the-current-game) replaces these candidate recipes and their event names. The row numbers below serve old links.

A pair is named on the card face when the partner is held, above the card's own line: `<NAME> — with <partner>: <face line>`.
A built pair keeps its detector; a new pair emits `pair:fired { id, tick }` at the moment in the last column (CONTENT-DUO-CARDS turns it into the word).
The word fires on each kill the pair makes, at most once per 3 s (CONTENT-DUO-CARDS). `needs` is `[card, minimum rank]`.

| # | Name | Cards (`needs`) | Face line | What it does that neither does alone | Word fires on |
|---|---|---|---|---|---|
| 1 | Pinball | Bounce 1 + Pierce 1 | Your shot goes through, then comes back through. | With one pierce, hit A, turn on B and hit A again. Preserve the real plate, rock and bare steel responses. A split cannot hit the ship it just left. | See [the return shot and the plate it hit](../../../test/pinball-contacts.test.mjs) |
| 2 | Ricochet Wall | +1 Shot 2 + Bounce 1 | your bolts bounce off ships too. | A bolt with a bounce left bounces off a ship hull after its hit, as it does off rock. | `projectile:bounced` off a ship |
| 3 | Lance Wall | +1 Shot 2 + Pierce 1 | two bolts through one ship break its back. | When two bolts of one volley pierce the same ship, it takes a third bolt's damage again and tumbles. | `projectile:pierced`, second bolt |
| 4 | Hailstorm | +1 Shot 1 + Rapid Fire 3 | wound up, your spread sweeps side to side. | At full wind-up the volley's aim sways 12 degrees each way on a 0.5 s sine, hosing an arc. | kill while wound up |
| 5 | Firestorm | Flame 2 + Knockback 1 | a burning ship you knock flying bursts on impact. | A burning ship knocked by the pilot's shot explodes on its next body contact: radius 90, 34 damage, everything in it lit. | `combat:statusApplied` |
| 6 | Burn Through | Flame 1 + Pierce 2 | your bolts blow fire out the back of burning ships. | A bolt piercing a burning ship throws a fire cone behind it, 120 WU long, 30 degrees wide, lighting what is in it. | `projectile:pierced` on a burning ship |
| 7 | Fuse | Long Reel 1 + Flame 1 | fire runs down your Rope to what you hold. | On a taut Rope, fire travels the cable from ship to body in 1.5 s; on arrival the body ignites and takes 20 damage; a burning body on the Rope lights what it touches. | fuse arrival |
| 8 | Heavy Lift | Long Reel 1 + Plating 1 | nothing is too heavy for your Rope. | The Rope's reel and tow force scale so the pilot can move a body up to 6 times its own mass. | first latch on a body heavier than the pilot |
| 9 | Haymaker | Long Reel 1 + Crane | a swing that lands stops dead and hands its speed on. | When the held body hits a ship, the held body stops and the struck ship leaves with the held body's full velocity. | held-body impact |
| 10 | Flail | Strong Mind 1 + Long Reel 1 | throw what's on your Rope and it comes back. | A body thrown by telekinesis while on the Rope stays on it; at full reach the Rope reels it back to 80 WU for another throw. | thrown roped body hits |
| 11 | Hogtie | Cold Grip + Long Reel 1 | a ship you rope goes limp. | Latching a hostile applies Cold Grip's hold (no thrust, no guns) for 2 s. | `tether:latched` on a hostile |
| 12 | Strike | Strong Mind 1 + Knockback 1 | a ship you throw knocks every ship it hits flying. | For 1.5 s after a throw, the thrown ship passes the pilot's Knockback kick to every ship it hits, not just the first. | thrown-body impact |
| 13 | Dinner Bell | Pull 1 + Bomb 1 | a Bomb in your Pull waits for the crowd. | A Bomb whose blast point is inside a live player Pull holds until the Pull ends or the second press, then goes off at the Pull's centre with 1.5 times its radius. | bomb detonation in a Pull |
| 14 | Nail Gun | Pin 1 + Shove 1 | shove a pinned ship and it leaves like a bolt. | A Shove reaching a pinned ship pops the pin and launches it along the shove at 3 times Shove speed; it kills the first ship it hits no heavier than itself. | shove on a pinned ship |
| 15 | Booby Trap | Pin 1 + Bomb 1 | a Bomb on a pinned ship waits for company. | A Bomb on or touching a pinned ship holds its fuse until another hostile comes within 90 WU, then goes off. | proximity detonation |
| 16 | Return Fire | +1 Shot 1 + Shield 1 | a hit on your shield fires one bolt back. | Each hit the shield absorbs fires one free bolt (the gun's traits, no heat) at the attacker, at most one per 0.25 s. | kill by a returned bolt |

Pairs leaving today's table: Strong Mind + Wide Mind and Plating + Shield (both say "A, and also B"), and Spin-Up + +1 Shot
(Spin-Up leaves the hand; Hailstorm replaces it).

---

## Part D · Twelve legendaries and six evolutions

Legendaries change the room for the run. They are dealt in the wild slot from the round-6 break, and forced in the
round-5 boss hand (built today). Each carries a Kiln line for the moment it is taken (CONTENT-KILN-LINE-BANK places them).
Their pictures are posters in tangerine, like the rest. The Emblem column is only the subject.

| Name | id | Status | Card line | The room | Kiln, on the pick | Emblem | Wanted by |
|---|---|---|---|---|---|---|---|
| Domino | `domino` | keep | Every kill shoves the ships around it outward. | Built. | Knock-on effects. My favourite kind. | exists | Minefield |
| Graviton Heart | `graviton_heart` | keep | A slow well follows your ship and drags the room in. | Built. | Everything comes to you now. Lucky you. | exists | Minefield |
| Volatile Hulls | `volatile_hulls` | keep | Anything you throw or swing blows up on its first hit. | Built. | Anything you throw, I'm not insuring. | exists | Puppeteer |
| Bumper Walls | `bumper_walls` | keep | Rocks and cover kick the pack back like a pinball table. | Built. | The walls have opinions now. | exists | Tow Truck |
| Second Sun | `second_sun` | keep | Every kill sets fire to whatever stood next to it. | Built. | Two suns. Shade's extra. | new: a second sun, a stencil disc low over a riveted horizon | Gunline |
| Drumfire | `echo` (renamed) | redesign | Every fifth volley fires all the way round your ship. | Every fifth player volley adds a ring of 12 bolts evenly round the ship, each with the gun's traits, no heat. Replaces Echo's double and Drum. | Every fifth one's on the house. | existing (repaint later) | Gunline |
| Hot Streak | `chain_feeder` (renamed) | redesign | At a chain of ten, your shots pierce every enemy. | Shots fired at chain ten or higher burn white and pierce hostile hulls. Solid cover still stops them. Replaces +1% per chain point. | Ten in a row. I'm watching. | existing (repaint later) | Gunline |
| Freight Drop | `freight_drop` (new) | new | Crates of heavy freight keep dropping into the fight. | Every 8 s of an active round, one crate lands 300 to 500 WU from the pilot inside the room (`state.rng`): mass 3 times the pilot's hull, hull 200, Rope-able and throwable; at most 4 alive; a 0.6 s shadow grows before it lands. | Freight's coming in. Heavy, too. | a stencilled crate under a hook, falling | Battering Ram |
| Static | `static` (new) | new | Ships packed close share every hit you land. | A pilot hit on a ship arcs half its damage to every hostile within 60 WU of it: one hop, no chain, a white arc drawn. | Crowded hulls. They'll share. | three hulls joined by a forked spark | Minefield |
| Slipstream | `slipstream` (new) | new | Your wake spins out any ship that crosses it. | The pilot's last 1.5 s of path (15 points, one per 6 ticks) is live; a hostile within 18 WU of a point loses its helm for 1 s and takes a 15 WU/s sideways kick, once per ship per 2 s. | You leave a mess. Good. | a ship's wake drawn as a sprayed spiral | Tow Truck |
| Mutiny | `mutiny` (new) | new | Ships you throw get up fighting on your side. | A hostile thrown by telekinesis, or let go off the Rope above 200 WU/s, that survives its first impact fights for the pilot for 8 s, then its hull fails (credited). | Cheaper crew than you, frankly. | a hull with its gun turned back on a second hull | Puppeteer |
| Deposit | `kiln_deposit` (new) | new | The first time your hull breaks, Kiln pays for a new one. | Once per run a lethal hit leaves the pilot at half hull instead; a 60 ms hero beat, then a radial shove (radius 220) clears space. Kiln on use: "That's coming out of your deposit." | Insurance. I'd rather not pay out. | a cracked hull with a stamped receipt | Battering Ram |

**Evolutions.** An evolution opens when both branches hold 4 points and the pilot holds 8 (built today). Six are dealt
in Swarm. Each is the pair it grows from, finished. The Battering Ram *build* ends in Freight Train (Rope + Ramming);
the Wrecking Ball *evolution* (Rope + Knockback) is the finish for a pilot who mixes the Battering Ram and Minefield builds.

| Name | id | Branches | Card line | What it does | Build-play blurb (`pilotCards.js` BUILD_PLAY) | Picture | Build |
|---|---|---|---|---|---|---|---|
| Freight Train | `evolution_freight_train` | Rope + Ramming | Whatever you tow smashes like a ram. | Built: a towed body kills any ship no heavier than the pilot. | Tow a wreck through their flank. | Existing art. | Battering Ram |
| Wrecking Ball | `evolution_wrecking_ball` | Rope + Knockback | Anything you knock or throw flying keeps killing. | Built. | Throw one ship through a pack. | Existing art. | Battering Ram, Minefield (cross) |
| Orbital Saw | `evolution_orbital_saw` | Guns + Rope | On the Rope, your shots go through every ship in their path. | Built. | Swing wide. Fire down the Rope. | Existing art. | Tow Truck |
| Turncoat | `evolution_turncoat` (new) | Powers + Rope | A ship on your Rope or in your grip shoots its friends. | An armed fighter in the pilot’s grip lends its guns until half a second after release. It fires at other enemies at its own rate and the pilot earns the kills. | Rope a gunship. Point it at its friends. | A roped ship, its muzzle flash aimed back at two hulls behind it. | Puppeteer |
| Black Hole | `evolution_black_hole` | Powers + Knockback (was Powers + Stealth) | A Bomb inside your Pull leaves a hole that eats the pack. | When a pilot Bomb goes off inside a live pilot Pull, the Pull becomes a hole for 3 s: its pull three times as strong, and any hostile within 40 WU of the centre dies, credited. Replaces the cloak-well effect in both doors (Adventure saves that hold it keep it). | Bomb your own Pull. Watch the pack go. | A Pull spiral collapsing to a black disc, hulls falling in. | Minefield |
| Hedgehog | `evolution_hedgehog` (new) | Guns + Ramming | Anything that hits you gets every barrel back. | When a hostile's shot or ram damages the pilot, every gun fires one free full volley at it; at most once per 0.4 s. | Stand still. Let them shoot first. | The ship with barrels bristling all round, bolts leaving toward three attackers. | Gunline |
| Pile Driver | `evolution_pile_driver` | Ramming + Powers | Ram a ship and your mind throws it into the next. | Built. Adventure only from now (`swarmHidden`). | Ram one ship through the pack. | Existing art. | none in Swarm |

Leaving the Swarm hand: **Meteor Shower** (`swarmHidden`; it needs the Plow sluice build Swarm no longer deals) and
**Pile Driver** (`swarmHidden`; no Swarm build ends in Ramming + Powers). Adventure keeps both. No
evolution id is removed, so no save changes shape.

---

## Part E · Five builds a player would name

Each build is eight picks in order, four in each of its two branches, so the evolution arrives as pick 9. Every list is
dealable: the first hand always offers +1 Shot, Long Reel and one Mind card; tier 2 shows once the branch holds 1
point, tier 3 at 3, the capstone at 5. Legendaries are wanted, never needed.

| Build | The fantasy | Picks 1 to 8 | 9 | Then | Pairs it makes | Legendaries |
|---|---|---|---|---|---|---|
| **Battering Ram** | Rope the biggest thing in the room and swing it through the pack. | Long Reel, Plating, Crane, Plating, Snowplow, Long Reel, Plating, Long Reel | Freight Train | Quick Latch, Lasso, Dozer Blade, Juggernaut, Shoulder Check | Heavy Lift (2), Haymaker (3) | Freight Drop, Volatile Hulls, Deposit |
| **Gunline** | Stand in the middle and fill the room with bolts. | +1 Shot, Shield, +1 Shot, Rapid Fire, Shield, +1 Shot, Shield, Last Stand | Hedgehog | Rapid Fire, Rapid Fire, Gold Thread, Execution; Chain Reactor whenever it shows | Return Fire (2), Hailstorm (11) | Drumfire, Hot Streak, Second Sun |
| **Puppeteer** | Grab their ships and make them fight each other. | Long Reel, Strong Mind, Quick Latch, Cold Grip, Wide Mind, Long Reel, Strong Mind, Long Reel | Turncoat | Wide Mind, Strong Mind, Landslide | Flail (2), Hogtie (4) | Mutiny, Volatile Hulls, Freight Drop |
| **Minefield** | Lay the room out as a trap, then knock them into it. | the first hand's Mind card, Bomb, Knockback, Pull, Billiards, Knockback, Pin, Wall Splat | Black Hole | Shove, Combo, Aftershock, Stagger, Newton's Cradle | Strike (3, with Strong Mind), Dinner Bell (4), Booby Trap (7), Nail Gun (10) | Graviton Heart, Static, Domino |
| **Tow Truck** | Rope a rock, whip round it flat out and hose the pack from the circle. | Long Reel, Bounce, Hummingbird, Bounce, Pierce, Quick Latch, Flame, Cheese Wire | Orbital Saw | Bounce, Pierce, Flame | Pinball (5), Fuse (7), Burn Through (11) | Slipstream, Bumper Walls, Hot Streak |

**The test.** Every card in Part B names its build in "Best in"; all 36 appear in that build's row above (Chain
Reactor as the Gunline's wild pick). No card fails the test, so none is deleted beyond B6.

**The Run Over names the build.** `pickBuildName` (`swarmRanks.js`) answers with one of the five: the evolution held
first (Freight Train, Wrecking Ball and Pile Driver: Battering Ram; Hedgehog: Gunline; Turncoat: Puppeteer; Black Hole: Minefield;
Orbital Saw: Tow Truck); otherwise by the top two ranked families. Singles: gun Gunline, line Tow Truck, mind Puppeteer, power
Minefield, body Battering Ram. Pairs: gun+line Tow Truck, gun+mind Puppeteer, gun+power Minefield, gun+body Gunline,
line+mind Puppeteer, line+power Minefield, line+body Battering Ram, mind+power Minefield, mind+body Puppeteer,
power+body Minefield. No ranked card: Bare Hull.

---

## Part F · Builder jobs

The dependency chain below is historical. Check the [board](../fh2-jobs.json) before taking a job. Split by the live file owner and prove a real contact before adding more ranks or names.

32 rows from `.devshots/fleet/lead-1220/specs/DIRECT-CARD-SET.spec.mjs`, in groups `cardset-cards` (13),
`cardset-pairs` (6), `cardset-legend` (7) and `cardset-art` (6). Every row names this brief. Nearly every design row
edits `swarmRanks.js` or `pilotTree.js`, so the 26 design rows form one `dependsOn` chain in this order and land one at
a time: GUNS, RAPID, WINDUP-KNOCK, GOLD-THREAD, ROPE, LASSO (also after PLAY-SWING), MIND, PLATING, SHIELD-STAND,
POWER-CARDS, PULL-SHOVE, PIN-BOMB, PAIR-PIERCE (also after CONTENT-DUO-CARDS), PAIR-VOLLEY, PAIR-KNOCK, PAIR-ROPE,
PAIR-GRIP, PAIR-POWERS, LEGEND-REWORK, LEGEND-FREIGHT-STATIC, EVO-TURNCOAT, EVO-HEDGEHOG, LEGEND-SLIP-MUTINY,
LEGEND-DEPOSIT, EVO-RESHAPE, BUILD-NAMES. The chain starts after CONTENT-CARDS-DO. The art rows hang off it: ART-NEW
and EMBLEMS after EVO-RESHAPE, REDRAW after ART-NEW, FUSE-SPARK after PAIR-ROPE, LEGEND-TELLS after FUSE-SPARK and
LEGEND-SLIP-MUTINY, BOLT-TINTS after LEGEND-REWORK and GOLD-THREAD.

| Row | Builds |
|---|---|
| CONTENT-CARDSET-GUNS | +1 Shot Broadside, Bounce 3, Pierce 3, gun lines |
| CONTENT-CARDSET-RAPID | Rapid Fire takes Overclock; Overclock, Spin-Up, Drum leave the hand |
| CONTENT-CARDSET-WINDUP-KNOCK | Rapid Fire 3 wind-up on every gun; Knockback 3 |
| CONTENT-CARDSET-GOLD-THREAD | Gold Thread |
| CONTENT-CARDSET-ROPE | Long Reel 3 Yank; Cheese Wire |
| CONTENT-CARDSET-LASSO | Lasso (after PLAY-SWING) |
| CONTENT-CARDSET-MIND | Strong Mind 3; Wide Mind 2 Crush |
| CONTENT-CARDSET-PLATING | Plating takes Ballast, Thick Skin, Ram Plate |
| CONTENT-CARDSET-SHIELD-STAND | Shield 3 burst; Last Stand on kills |
| CONTENT-CARDSET-POWER-CARDS | Pull, Shove, Pin, Bomb ranked cards; Quick Cast and Wide Bore leave the hand |
| CONTENT-CARDSET-PULL-SHOVE / -PIN-BOMB | the four power rank-3 tricks |
| CONTENT-CARDSET-BUILD-NAMES | the Run Over names one of the five builds |
| CONTENT-PAIR-PIERCE / -VOLLEY / -KNOCK / -ROPE / -GRIP / -POWERS | the 16 pairs, three or fewer a row |
| CONTENT-LEGEND-REWORK / -FREIGHT-STATIC / -SLIP-MUTINY / -DEPOSIT | Drumfire, Hot Streak and the five new legendaries |
| CONTENT-EVO-TURNCOAT / -HEDGEHOG / -RESHAPE | Turncoat, Hedgehog, Black Hole, Meteor Shower and Pile Driver out, Rope blurbs |
| FX-CARDSET-ART-NEW | a printed poster for every new card and legendary |
| FX-CARDSET-FUSE-SPARK | the Fuse spark running down the Rope |
| FX-CARDSET-LEGEND-TELLS | freight shadow and Static arcs |
| FX-CARDSET-BOLT-TINTS | Gold Thread's gold trail and Hot Streak's white-hot bolts |

## Changes to existing rows

- **CONTENT-CARDS-DO.** Add `brief: plans/first-hour/briefs/dir.card-set.md`. Its scope becomes the table rules only:
  (1) caps to 3 (`SWARM_RANK_MAX` 3, `SWARM_RANK_MIND_MAX` 3, `maxRank` 3 on `mod_piercing_core`, `mod_bank_shot`,
  `mod_incendiary_payload` in `attackTraits.js`); (2) `adventureOnly` on Steady Hands, Hollow Point, Cue Sight, Run-Up,
  Ballast, Thick Skin and Ram Plate (the CARDSET rows mark Overclock, Spin-Up, Drum, Pass It On, Quick Cast and Wide
  Bore); (3) Stealth `swarmHidden`; (4) the Echo node shows "Aftershock" with `{ id: 'conjurer_echo' }` pinned; (5) its
  room-law cards (item 5) as written. Strike its items 2 and 3: the merges and rank-3 behaviours are built by the
  CONTENT-CARDSET rows. Budget 90.
- **CONTENT-CARD-WORDS.** Add the brief. Write the node-card lines in Part B (rows marked "Built today" and the
  tier/capstone rows) and the kept legendaries' card lines in Part D. The ranked-card lines are written by the row
  that builds each rank. Also rename the branch display name `Line` to `Rope` in `PILOT_BRANCHES`.
- **CONTENT-DUO-CARDS.** Add the brief. Keep its items 2 to 5 (face line, word per pair kill at most once per 3 s,
  Combo counts the Rope and telekinesis, Run Over names held pairs). Replace item 1 with: delete the three pair lines
  Part C retires. Build no `pair:fired` listener: CONTENT-PAIR-PIERCE builds the one listener in `runSession.js`. The
  four built detectors stay. The names, lines, effects and `pair:fired` emits of the other 12 pairs are built by the
  CONTENT-PAIR rows.
- **CONTENT-KILN-LINE-BANK.** Add the twelve "Kiln, on the pick" lines and the Deposit use line from Part D under a
  `legendaryTaken` key, spoken once when the card is taken.
- **DIRECT-POWER-BENDS.** Do not reuse the names Dinner Bell, Nail Gun, Booby Trap or the power cards' rank-3 tricks
  (enemy shots into the Pull, Shove reflecting shots, Pin arcs, Daisy Chain) as bends.
- **CONTENT-POWERS-WHOLE.** No change; its Chain and Sinker are bends and stay out of Part B.
