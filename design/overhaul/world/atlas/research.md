# How much fits in a fight?

[Atlas](README.md) · [Room to invent in](../FRAMEWORK.md) · [Mechanics](tools.md) · [Swarm rounds](swarm.md)

**Find the interval in which pilots make interesting choices on purpose.** A field can have too little ammunition, plenty of ammunition in the wrong place, or so much that every aim picks the wrong thing. Those need three different fixes. The counts below are experimental settings. There is no measured SpaceFace optimum yet.

## What to count

Stop the design at three moments along a route. Look at **arrival**, **the instant before committing** and **the first recovery after impact**. Use the ordinary camera and a real starter hull. Repeat with the heaviest legal load for this route.

- **Physical stock.** Mark a 330 × 200 world-unit rectangle on the active plane, long axis across the screen in overhead, centred on the intended encounter. This approximates the [fight sheet §3](../../../../plans/first-hour/briefs/dir.hit-game.md) view at 200. Count unique centres inside it by class. Divide by 6.6 for bodies per 10,000 WU². Keep that footprint fixed between variants. Also count what the *actual* viewport shows at first sight and at commitment. Zoom, aspect ratio and roofs matter. Never extrapolate evenly across a whole sector.
- **Useful stock.** Of that loose mass, count pieces the player can intentionally contact with the named tool within the next two seconds from this approach. Exclude blocked, ineligible, already owned and wrong-layer props. Log things reachable outside the rectangle separately. For a chase run, follow the next two seconds of swept corridor at current speed and height instead of treating distant specks as local stock. Record visible mouths, occluded exits and minimum width **and height**. Use a separate count per layer.
- **Units and demands.** Count hulls, then count incompatible responses due in the next two seconds. Twelve ships diving on the same line may ask for one sidestep. A second pair cutting off that sidestep counts again. A closing gate counts even if there is no enemy. Do not make ships wait for attack tokens. Change approach vectors and timing. A one-second warning concealed for 0.7 s gives the pilot 0.3 s.
- **Verbs.** Count distinct useful outcomes available **now**. Pull and a cannon both used to nudge the same switch are one outcome. Bunching the crowd for a throw, moving a door for cover and escaping down a lift are three. Keep all base tools usable. Foreground the one a newcomer can discover here. Record a tactic only if a pilot can say what it will do and repeat it somewhere else.
- **Open space.** For a quick sketch divide the rectangle into 10 × 6 equal cells. Count a centre clear when a starter hull placed there clears fixed solids and active hazards. Divide by 60. Repeat for the cargo and for the most closed phase of a machine. Empty cells on opposite sides of a wall don't make a route. Trace one continuous path, one escape, and the full swept envelope of any promised turn.

## Starting ranges

These are **local windows**, including the pilot's intended arena fight rather than every unit alive in the round. Exclude the pilot. Count passersby separately. Higher numbers are for the peak. A count per window is already a density. For example 4–8 useful pieces here means 0.61–1.21 per 10,000 WU². A named set piece can intentionally exceed a band.

| Window | Opponents / bystanders | Useful loose pieces | Demands / useful outcomes | Clear cells | Time to next different choice at cruise |
|---|---|---|---|---|---|
| Vista | 0 / 0–2 | 0–1 | 0 / 0–1 | 85–100% | 12–25 s with an evolving sight |
| Port | 0 / 4–8 | 2–4 | 0–1 / 2–3 | 55–75% | 3–7 s, stalls may touch |
| Work | 0–2 / 1–4 | 3–6 | 1 / 2–3 | 60–80% | 4–9 s |
| Duel | 1–5 / 0–1 | 2–5 | 1–2 / 2–3 | 65–90% | 3–6 s |
| Pack | 8–15 / 0–2 | 4–8 | 1–3 / 2–4 | 55–80% | 3–6 s |
| Passage | 0–2 / 0–1 | 1–3 | 1–2 / 1–2 | 30–55% | 2–5 s, no gap between walls |
| Swarm | 8–20 local / 0 | 4–9 | 1–3 / 2–4 | 55–80% | 2–5 s, change the larger problem after 20–30 s |

The atlas names a sequence of these windows for each place. Use the place's own total cast. Eight competitors at Hyperion count as opponents despite the gun ban. Six workers can make a busy port if ferries cross the background on different levels. Don't use fake near-field ships a pilot can try to grab. At a quiet reveal, let the last threat die before the sight opens. In a continuous market or trench, run scenery edge to edge, leave the navigable strip clear and alternate which edge demands attention. For a long return trip, pay off what the pilot changed or give a faster route.

**First sketch.** At 120 WU/s a 4–9 s work interval puts choices 480–1,080 WU apart. A loaded ship at 80 takes 6–13.5 s on the same line. Move a costly decision closer, offer a freight shortcut, or let a worker demonstrate something during the extra time. A turn at line length 90 with a 40-radius load and 10 of margin needs a clear diameter of 280 around a stationary pivot. At 112 it needs 324. Add the pivot's travel. A 160-wide gallery can take a straight tow but shouldn't teach a full swing.

## What the first measurements change

These are the first pass's data and geometry checks, before play. [What a throw really does](#what-a-throw-really-does) and [the empty road](#the-empty-road) are the second. They can reject a layout. They cannot tell us how a throw feels.

| Input | Calculation | Decision |
|---|---|---|
| [Helios starter field](../../../../src/data/sectors.js), after [anchor application](../../../../src/data/sectorAnchors.js) | The 42 authored scatter slots and radius 240 give 2.32 per 10,000 WU² if uniform, before extra boulders. The raw radius of 380 would give 0.93. The [sector-entry survey](#field-survey) found 66 actual bodies assigned to this field. | Change the approach before adding rocks. Test an outward run and a return sweep through the same patch. |
| [Ceres](../blocks/ceres.md) | A 104-wide load has 28 WU per side in the 160 tunnel and 8 in a 120 bore. It cannot pass a 92–100 gap in-plane. The 120 bore is below a trial 10-per-side safety margin. | Widen the **ore-rated** wall and drill cuts to 128 clear, keep narrow smuggler cuts visibly distinct. Put turning bulbs at the bends. Free climb means an exposed ridge cannot enforce a cargo gate. Keep ore under rock until the lift, then allow a skilled overflight. |
| [Vesta](../blocks/vesta.md) | Per 500 WU the closure front at 110 takes 4.55 s. A ship at 120 gains only 0.38 s, a tow at 80 loses 1.70 s. Across five intervals that tow loses 8.52 s. | Offer a visible first lead of 4 s after entering on the bell. A plain loaded run then runs out of lead before the fourth gate. Show a vent and a drop route before gate three. Keep a no-bell practice pass. Test using actual slab clearance times. |
| [Foundry lesson](../../../../src/systems/plow.js) | A mine-only approach has zero capturable mines even with 25 free slots. | Give the pilot an upstream seam. Compare the same mine-layers, minefield and power with the seam beside the route and across it. See [the Plow test](tools.md#the-plow). |

## What a throw really does

Measured on 22 December in the game's own flight, Rope and field code, in still space. Nobody was flying. These settle what's *possible*. They say nothing about what's fun.

| What | Result | What it changes |
|---|---|---|
| Swing, starter ship, line 90 | About 185 degrees a second, whatever's on the end. 3.71 radians a second at line 60, 3.24 at 90, about 2.07 at 140 | The rhythm of the game is fixed by line length. Shorter is a quicker beat |
| How fast the load leaves | 12: 206 · 24: 147 · 60: 79 · 120: 45 · 240: 24 · 500: 12 | Damage starts at 45. Nothing over 100 can be slung by the first ship |
| How fast *you* leave | 162, 187, 236, 264, 282, 292. Off a fixed post, 302 | **Past 60 the ship is the ammunition.** Heavy things are posts |
| Straight tow until 45 | 24: 0.7 s · 60: 1.1 · 120: 1.9 · 240: 3.6 · 400: 5.9 · 500: 7.3 | Heavy things can be bowled, given 50 to 170 of clear run-up |
| Letting go into a mouth 250 away | One ship: 44–74 ms. A mouth of 100: 124 ms. 300: about 400 ms | Anything a stranger must hit on purpose is 300 wide |
| Eight wrecks against one crate | With the hit sheet's felt weight: leaves at 196, about 14 times the punch. With honest weight: about three times, and it stops growing after two | **"One more?" is only a real question because of that rule.** Protect it. And start light: the same eight on a core of 120 hit less than half as hard |
| Gravity wells | A loose thing of 900 falls exactly as fast as one of 12. Heavy ships resist, wreckage doesn't | Heavy things can *only* fly at [Proteus](../blocks/proteus.md) and in [Lagrange](../blocks/lagrange.md) |
| Letting go gently beside a well | 98 to 106 of 181 directions land in the same place, nearly opposite | A trick shot a beginner gets first time |
| The planned climb | 32 a second at a cruise of 195 is nine degrees | [Climb with the nose](../blocks/ground.md) or don't promise dives |
| The [Foundry's](../blocks/foundry.md) turning floor | The rim does 94 a second | It was already a weapon |

Boost adds a lot (60 leaves at 157, 120 at 89) but the test ignored its energy, so treat that as the ceiling. Bigger ships weren't steady in the rig. Ask again in play. The scripts are in [probes](probes/).

## The empty road

**The owner said the game feels very empty. It is, and the distances are why.** Between a gate and a dock, 81% of the way has nothing authored in the overhead view. Build every place in these pages and it's still 69%, because the places are off to one side of a very long line. The worst stretch is 21 seconds, or 51 with a load on.

So bring the doors to the party. Each gate below moves straight in toward its place until something of that place is 450 away, and stops.

| | Now | Places built | Gates moved, nothing built | Both |
|---|---:|---:|---:|---:|
| Usual leg | 4,586 | 4,586 | 3,189 | 3,189 |
| Nothing in view | 81% | 69% | 62% | 49% |
| Longest blank | | 21 s | | 10 s |
| The same, towing | | 51 s | | 25 s |

**The third column is the point.** Moving gates is numbers in one file. It does more than building all the places, and it can be done first.

<details>
<summary>Where every gate would go</summary>

| Sector | Gates |
|---|---|
| Helios Prime | Ceres Belt: stays · Tethys Junction: (1960, 1380) · Vesta Forge: stays |
| Ceres Belt | Helios Prime: (1870, -1230) · Tethys Junction: (2040, -10) · Pallas Drift: (-1020, 1600) · Hyperion Cut: (-1610, -840) |
| Tethys Junction | Helios Prime: (-1950, -1120) · Ceres Belt: (-2520, 120) · Vesta Forge: (-2310, 1610) · Io Reach: (1390, 2240) · Nereid Shoal: (2230, 530) · Dione Lane: (1820, -940) |
| Vesta Forge | Helios Prime: (900, -1890) · Tethys Junction: (2710, -410) · Charon Expanse: (1980, 2860) |
| Pallas Drift | Ceres Belt: **stays** · Io Reach: (2650, 640) · Sker Haven: (80, 2070) · Nyx March: (-1530, 200) |
| Io Reach | Tethys Junction: (-850, -2110) · Pallas Drift: (-1170, -470) · Charon Expanse: (-1130, 590) · Veil Nebula: (1190, 1200) · Nereid Shoal: (2530, -1400) |
| Charon Expanse | Vesta Forge: (-1100, -720) · Io Reach: (1720, -430) · Ashfall Reach: (790, 2540) · The Bolus: (-40, 2970) |
| Sker Haven | Pallas Drift: (1030, -1310) · Veil Nebula: (1770, 830) · Kepler Scar: (-1650, 610) · Rhea Cinder: (60, 2410) |
| Veil Nebula | Io Reach: (-1040, -2230) · Sker Haven: (-2450, -120) · Ashfall Reach: stays · Proteus Well: (2030, -1370) · Triton Wake: (2380, 520) |
| Ashfall Reach | Charon Expanse: (1230, -790) · Eris Margin: (850, 1520) · Sedna Dark: (2220, 1900) · The Bolus: (580, -150) |
| Nyx March | Hyperion Cut: stays · Kepler Scar: stays · Pallas Drift: (3250, 890) |
| Hyperion Cut | Nyx March: (-760, 2690) · Ceres Belt: (2410, 1630) |
| Kepler Scar | Nyx March: (1350, -2200) · Orcus Shadow: (370, 990) · Sker Haven: (1370, 0) |
| Rhea Cinder | Haumea Rift: (1720, 1060) · Sker Haven: (-500, -1520) |
| Haumea Rift | Rhea Cinder: (-1170, -610) · Eris Margin: (1970, 100) · Phoebe Echo: (990, 970) |
| Nereid Shoal | Io Reach: (-1890, 1010) · Tethys Junction: stays · Proteus Well: (1200, 2020) |
| Proteus Well | Nereid Shoal: (-1980, -2680) · Triton Wake: (-370, 1000) · Veil Nebula: (-2000, 250) |
| Eunomia Gulf | Sedna Dark: (-2190, 1050) |
| The Bolus | Charon Expanse: stays · Ashfall Reach: stays |

</details>

- **Bold stays on purpose.** The last tow of the game comes in from Ceres to Pallas and wants its five thousand units.
- **Roads keep their length:** Triton, Phoebe, Sedna, Eris, Orcus and Dione *are* the journey. Give those something to do on the way, which is what their pages now have.
- **It shouldn't all go.** 49% is about right. Empty is where you see the planet, hear your engine and [play with your load](../blocks/open-space.md). The trouble was twenty seconds of it at a time.
- Counted: authored pieces, stations, zones and points of interest, at the ordinary overhead zoom. Not counted: traffic, loose rocks, planets, or anything you'd see from behind the ship. A big flat sheet like Nyx or Haumea counts as something, which flatters those two.
- Some gates may be used elsewhere by position. The job says to look first.

## Two hands

The owner's picture is a ship in one hand and the alien in the other. Only a few places asked for both. This is the question for each: **what's the ship doing, and what's the pointer doing, in the same swing?** Not the same instant. Load with one, decide with the other. And some places should give a hand a rest.

| Place | The hand on the ship | The hand on the alien |
|---|---|---|
| Helios | Threads the lanes | Picks who's under the hole |
| Ceres | Lines up a straight | Listens at the wall, and marks where |
| Vesta | Stays ahead of the slab | Shoves sideways |
| Tethys | Matches the train | Picks the wagon |
| Hyperion | Leans | Watches whose line is stretched |
| Pallas | Gets past them | Nothing. It's behind you now |
| Io | Rides a turret round | Decides what the guns look at |
| Charon | Fights round the bed | Plants the next one |
| Sker | Stays off the drop | Picks the chain |
| Nereid | Tows like glass | Finds the outline |
| Kepler | Has no engine | Is the only steering you've got |
| Nyx | **Stops** | Draws in the dust |
| Eunomia | Flies the row | Rests. It's a show |
| Rhea | Matches the bale | Catches it |
| Proteus | Sets the speed | Aims at something that isn't where it's going |
| Haumea | Pulls away, looking the wrong way | Watches the edge |
| Phoebe | Never stops | Loads left, right, left |
| Sedna | Carries a lamp | Sees where they'll look next |
| Orcus | Gets out of the line | Picks what to teach it |
| Eris | Holds on | Picks what to give up |
| Triton, Veil | Rides | Rests |
| Dione | Races the barge to the scoop | Lets go of it on the way |
| Ashfall | Goes down | Sends things round |
| Bolus | Keeps the beat | Feels for the gate |
| Foundry | Swings | Picks the machine |
| Lagrange | Herds | Feeds |
| Cryo | Keeps on white | Draws holes |

## Field survey

**Same fourteen rocks. Turn around and the Plow goes from zero to eight local picks.** On seed 4242 the west edge of Helios's starter field gives that result without moving a single rock. The reverse problem appears in Ceres. There is one rock in the middle window and it is behind the ship. The Plow picks three farther away. A player who thought the bow was empty could be right about everything they saw.

![Seed 4242. Helios has eight local Plow candidates and six farther out. Ceres has none local and three farther out.](plow-survey.svg)

### What to change

- **Helios should teach a turn.** Let a working tug leave the seam empty, hook around the western shoulder and push a bow of ore back the way it came. Set the receiving trough on that return bearing. Keep the first-pay route and the Hitch's outside turn clear. A pilot looking outward gets a fair empty indication. If they copy the turn, the stones in front of the hull explain why the second attempt works. Test a visible five-piece group before increasing the supply.
- **Ceres should teach a read.** Leave the quiet middle open. Have the miner at the eastern lip show the gathering action on a visible clump. Save the centre for the second pass. If the planned catch reaches outside the actual picture, let a small tooth on the bow mark that side and a sound count the first real contact. No false on-screen rock and no aim drift. Compare against simply moving the demonstration to the rim. Keep the simpler version if pilots can already predict the load.
- **A camera check matters.** The white frame is a common design ruler, never a claim about a particular display. Record actual in-view versus outside-view picks at the shipped zoom and on portrait touch. If a strong wave arrives from nowhere, change where the player first meets the tool before changing its physical range.

### How much the approach changes

Eight fresh seeds per field. Entries are **minimum to maximum** across those seeds. Each row is an independent read of the same starting distribution. East means +x. Edge means one authored field radius from the centre. Only rock centres belonging to the named field count.

| Field and position | Heading | Rock centres in 330 × 200 | Plow picks inside | Plow picks overall |
|---|---|---:|---:|---:|
| Helios east edge | West | 9–11 | 5–7 | 10–13 |
| Helios centre | West | 14–19 | 5–8 | 10–15 |
| Helios west edge | West | 11–15 | 0 | 0 |
| Helios west edge | East | 11–15 | 6–9 | 13–16 |
| Ceres east edge | West | 3–6 | 1–4 | 6–10 |
| Ceres centre | West | 1 | 0 | 2–5 |
| Ceres west edge | West | 3–6 | 0 | 0 |
| Ceres west edge | East | 3–6 | 2–5 | 5–9 |

**Why the field card alone is misleading.** Helios had **66** rocks with that field ID per seed. The [world generator](../../../../src/systems/world.js) places 42 scatter slots, three teaching boulders and 21 additional boulders to fill the size tiers. Ceres field one had **56**. Use [the combined field view](../../../../src/world/livingWorldViews.js) so live bodies and dormant records both count, without doubling promoted rocks. Rocks can sit beyond the nominal radius. Divide the count in the window by 6.6 for a local density. Dividing all 66 by the area of a perfect disc would describe a different field.

**Limit of the measurement.** These are fresh sector-entry layouts on `db947716683`, using the simulation setup from [the starter seam test](../../../../test/starter-seam-haulable-core.test.mjs), a radius-12 probe and the production [read-only Plow plan](../../../../src/systems/plow.js). No time steps, steering, HUD, physical capture, after-turn retention or release. The probe is a mathematical position. It does not guarantee a collision-free approach. “Picks” counts bodies selected in one scan, a narrower question than all the actions available over two seconds.

<details>
<summary>Repeat the survey or sample another named field</summary>

Run the module below from the repository root. In PowerShell assign the block to a single-quoted here-string named `$sample`, then run `node scripts/test-kit/own-tree.mjs --own=design/overhaul/world/atlas/ -- node --input-type=module --eval $sample`. Each printed row gives the field, seed, total stock and four triples in table order. Each triple gives local stock, local picks and total picks. Replace the two IDs together to sample another field with an authored centre and radius.

```js
import { createSimulation } from './src/core/sim.js'
import { createBus } from './src/core/eventBus.js'
import { physics } from './src/core/physics.js'
import { world } from './src/systems/world.js'
import { mining } from './src/systems/mining.js'
import { forEachFieldRock } from './src/world/livingWorldViews.js'
import { plowPlan } from './src/systems/plow.js'
import { FIELD_DEFS } from './src/data/fields.js'
import { SECTOR_BY_ID } from './src/data/sectors.js'
import { sectorLocalToGlobalForSector } from './src/data/sectorCoordinates.js'

for (const [sectorId, fieldId] of [
  ['sector_helios_prime', 'f_helios_starter'],
  ['sector_ceres_belt', 'f_ceres_1']
]) {
  const field = SECTOR_BY_ID.get(sectorId).fields.find(f => f.id === fieldId)
  const center = sectorLocalToGlobalForSector(field.center, sectorId, {})
  const R = field.clusterRadius
  for (const seed of [47, 747, 1047, 2047, 4242, 4747, 7047, 9047]) {
    const sim = createSimulation({ seed, bus: createBus(), systems: [physics, world, mining] })
    try {
      const { state } = sim
      state.mode = 'flight'
      sim.registry.get('world').newGame()
      const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
        mass: 24, hull: 100, hullMax: 100, collides: true })
      state.playerId = pilot.id
      sim.registry.get('world').enterSector(sectorId)
      const rocks = []
      forEachFieldRock(state, rock => {
        if (rock.alive !== false && rock.data?.fieldId === field.id) rocks.push(rock)
      })
      const byBody = new Set(rocks.map(r => r.id))
      const scan = (dx, rot) => {
        const pos = { x: center.x + dx, z: center.z }
        const inside = b => Math.abs(b.pos.x - pos.x) <= 165 && Math.abs(b.pos.z - pos.z) <= 100
        const local = rocks.filter(inside)
        const caught = plowPlan(state, { ...pilot, pos, rot }, FIELD_DEFS.cone.radius)
          .filter(row => !row.push && byBody.has(row.body.id))
        return [local.length, caught.filter(row => inside(row.body)).length, caught.length]
      }
      console.log(fieldId, seed, rocks.length, scan(R, Math.PI), scan(0, Math.PI), scan(-R, Math.PI), scan(-R, 0))
    } finally { sim.dispose() }
  }
}
```

</details>

## Run the first study

Start with the build the pilot can actually fly. Keep [the owner's first swing and five-stranger tests](../../../../plans/first-hour/briefs/dir.hit-game.md) uncoached and separate from repeat trials. One real person stopping at the same snag twice is a reason to look. Two strangers stopping there outrank a tidy average.

1. **Fixed question.** In the Foundry opening, how much reachable mass lets a first-timer make a deliberate second throw without losing the ship? Same starter, 10 Wasps, entry, seed family, speed, brightness and total rocks. Compare **2, 5 and 8** useful pieces by moving the others outside the approach. Keep a clear centre and an escape. Use equivalent layouts, swap left and right. Don't label difficulty.
2. **Order.** First exposure counts once per person. For a first comparative pass use six returning volunteers, one each in ABC, BCA, CAB, ACB, CBA, BAC order. Give each a neutral warm-up, then the same short bout per setting. Rotate layout assignment independently next pass. Keep device constant within person. Include pad, mouse and touch, and record experience. This small pass finds failure modes. It cannot estimate a population optimum or rank devices.
3. **Watch before asking.** At entry can they locate ship and nearest danger within a second? Record first intended grab, wrong grabs / attempts, time until a second deliberate hit, largest voluntary hold, voluntary release vs forced break, cause of damage, and what they choose to do after the result. Ask “What did you think would happen?”, “What made that work?” and “What would you do on another go?” Offer a neutral choice to stop or continue before asking for a rating. Record enjoyment and feeling in control separately on 1–7 scales.
4. **Find the edges.** Plot each pilot's results in order, including quits. A low setting is suspect when two pilots spend over 3 s searching twice or keep firing because nothing useful is in reach. A high setting is suspect when two pilots lose the ship, mistake the same threat or grab unintended mass on more than one in five attempts. These are iteration triggers, not universal limits. If both happen at once, regroup the mass and clear sightlines before changing totals.
5. **Choose.** Among settings without repeated problems prefer the interval with deliberate repeat use, understandable losses and voluntary replay. If 2 starves, 8 obscures and 5 works, test 4 and 6 next. If all are fun, keep the broad range and spend it differently. If nobody wants another try even with clean control, change the payoff or the mechanic. If veterans and new pilots disagree, introduce the denser route as a voluntary risk. Don't average away a touch failure.
6. **Transfer.** Keep mass fixed and test one versus two versus three simultaneous directions of attack. Then vary the number of meaningful routes at a fork. Finally test flat bypass versus underpass, with the same destination and reward, in both directions. Watch for accidental switching, losing the exit, steering reversal, nausea, and whether they seek another entrance unprompted. Stop a motion trial at discomfort. Repeat the winning idea at a different site before making it a house rule.

Log one line per bout. Use anonymous pilot codes, no personal details. Preserve build, seed, hull, view, device, load, window counts, order, attempts, misses, timing, chosen exit, explanation, replay choice and observed hitch. Keep a hitch or input failure visible as a defect and rerun that comparison after repair. Compare ordinary target hardware frame pacing at matched visual quality. A fast empty scene is no substitute for the intended fight.

## Why these questions

- [Ryan, Rigby & Przybylski, 2006](https://selfdeterminationtheory.org/SDT/documents/2006_RyanRigbyPrzybylski_MandE.pdf) connect perceived competence and autonomy to enjoyment. Ask if a pilot chose a solution and can repeat it. A completion rate alone misses both.
- [Rosenholtz, Li & Nakano, 2007](https://pubmed.ncbi.nlm.nih.gov/18217832/) relate visual clutter to search performance. Compare the same population against differently grouped backgrounds. Check occlusion at the actual size of a phone.
- [Franconeri, Jonathan & Scimeca, 2010](https://pubmed.ncbi.nlm.nih.gov/20534781/) isolate spacing in tracking tasks. [Later work on motion](https://pmc.ncbi.nlm.nih.gov/articles/PMC7998010/) also discusses speed and trajectory. Test crossings and closing speeds. There is no defensible translation from lab dots to a hard cap on enemies.
- [Bederson & Boltman](https://www.cs.umd.edu/projects/hcil/jazz/learn/papers/CS-TR-3964.pdf) studied animated navigation in a spatial information display. Keeping a visible landmark during a zoom is a hypothesis to test in flight. Their task did not involve dodging through a shutter.
- [Booth, 2009, pp. 78–89](https://steamcdn-a.akamaihd.net/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf#page=78) describes alternating threat and relief in a shipped cooperative game. Borrow the rhythm. Here the pilot should be able to **cause** the lull by cutting a lane or dropping a load.
