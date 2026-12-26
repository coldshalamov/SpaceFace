# Build a place that rewards the obvious bad idea

[Atlas](README.md) · [First experiments](research.md) · [Alien and flight](flight.md) · [Room schedule](swarm.md#round-by-round)

![A launch post with an iridescent column, an adjustable bank plate and the Plow gathering loose iron](art/implements.webp)

The regular miner should want the same tool as the outlaw. Give it an honest job, let a worker demonstrate it, then put its working end in the path of trouble. The first experiment changes **placement**. A new ability comes later if the pilot's reasonable expectation keeps failing.

| Hand action | Ordinary work | Dirty trick with the same action | What makes it fair |
|---|---|---|---|
| Gun / cannon | Shoot a clamp or knock a loose weight onto a scale. | Bank a burst behind a shield or hit an enemy with the weight. | Show the material response and expose a direct angle as well. A hose cuts, a cannon displaces. |
| Rope | Lift a marked end, take slack out of a chain, launch off a moving car. | Swing a stolen line through its owner, catch a wreck, risk one more. | Show contact on the actual surface, strain on the line and the landing zone on a drop. Mass decides who moves. |
| Telekinesis | Put loose parts back in a rack, move an eligible mine from a traffic lane. | Box a staggered row, send it through an opening together. | Illuminate only eligible bodies, keep the count visible in the fingers of the alien. Never promise a whole field at once. |
| Pull | Gather scrap over the weighing deck. | Make three attackers arrive in one place just before a gate drops. | Dust converges toward the real centre. A rooted pier remains a pier. |
| Shove | Separate barges or get a crate off a hot surface without touching it. | Knock a charging line sideways across a stream. | The front crosses the bodies in order. Leave a hot gutter or back wall close enough to matter. |
| Pin | Give a drifting load a temporary pivot at a broken crane. | Stake a leader and let the rest flow round it into your line. | A tooth bites and the band brightens. A hard stop has an expiry cue. The resulting corner should still work as an ordinary turn. |
| Bomb | Break a scored slab, clear a soft seam or knock ice loose. | Let an attached charge ride a runner back into the formation before the second press. | Show the armed body and the cover shadow. Expose a slower demolition option for the same route. |
| Plow | Clear a shift lane in one forward pass. | Fire the whole seam into a ship column while the operator hides behind the new gap. | Bow direction stays legible separately from cursor aim. Empty tools, heavy rejects and useful loads must look different. |

Keep the [existing power actions](../../../../src/systems/powerVerbs.js) and the player's aim-first setting. Use the same preview and eligibility as the action. Suggested shapes are a dimple for Pull, open fan for Shove, single tooth for Pin, two closing jaws for Bomb and a rippled bow for Plow. Spend particles on **one** primary cue at a time. A little light left behind on a thrown object gives credit without competing with the next aim.

## The Plow

**An actual placement result.** The [stock definition](../../../../src/data/fields.js) gives a 260 radius, 0.56 rad half angle, 25-body capacity, 2,500 maximum mass per body and +340 WU/s down the nose. The [capture plan](../../../../src/systems/plow.js) excludes mines, seated equipment and ordinary ships. Landslide can add light hostiles. Compare [the Jackal](../../../../src/ai/mineLayerVerb.js) and [the round-eight lesson](../../../../plans/first-hour/briefs/dir.hit-game.md). A field of mines is a reason to fire. It does not supply the Plow's rocks.

A read-only call to the production planner on `db947716683` gave these counts for a synthetic nine-body seam. The cruiser faced +x. Moving the whole seam toward its path changed no tuning and added no bodies.

| Lateral offset in WU | 120 | 80 | 40 | 0 |
|---|---:|---:|---:|---:|
| Asteroids selected in one scan | 3 | 6 | 8 | 9 |
| Mine bodies selected in one scan | 0 | 0 | 0 | 0 |

With a starting velocity of (80, 0) the launch helper returned (420, 0). These are acquisition and initial velocity results only. No solver step, live enemy collision, controller, visual or timing result is implied. The radius-12 fixture is for comparing placement. Repeat on actual hulls before sizing an encounter.

<details>
<summary>Reproduce from the repository root with Node in module mode</summary>

Run the following as module input with `node --input-type=module`. Change the offset, mass, approach or number of rows to study a proposed placement.

```js
import { plowPlan, plowLaunchVelocity } from './src/systems/plow.js'
import { FIELD_DEFS } from './src/data/fields.js'

const pilot = { id: 1, type: 'ship', pos: { x: 0, z: 0 },
  vel: { x: 80, z: 0 }, radius: 12, rot: 0 }
const state = { playerId: pilot.id, player: {}, tick: 0, simTime: 0 }
for (const type of ['mine', 'asteroid']) {
  for (const offset of [120, 80, 40, 0]) {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      id: i + 2, type, radius: 10, mass: 250, alive: true,
      pos: { x: 90 + 40 * Math.floor(i / 3), z: offset + 35 * (i % 3 - 1) }
    }))
    state.entities = new Map([pilot, ...rows].map(b => [b.id, b]))
    const plan = plowPlan(state, pilot, FIELD_DEFS.cone.radius)
    console.log(type, offset, plan.filter(r => !r.push).length, 'of', rows.length)
  }
}
console.log('Launch velocity', plowLaunchVelocity(state, pilot))
```

</details>

**Play the wave.** In round 8, set three staggered rows of three loose slag chunks on the entry shoulder. Use the 40 offset above as the first trial. Show the miners' empty sled before the Jackal flares. Leave a safe bypass opposite its mine line. Put the second rank of attackers just past the first and let both cross the bow. The pilot can shoot or throw the eligible mines separately. Do not require the Plow to capture them or depend on a mine detonating from a rock until that collision is confirmed. In Adventure recycle the same seam at Rhea's intake, then let miners ask for a larger clear at Ceres.

1. On the first press, draw the actual wedge briefly. Show a rising lip at the outermost occupied slots, each stone still readable. A heavy reject rolls aside. A small punch for the first catch, a lower note at three and a short grinding chord at six leave the pilot free to look at the target.
2. Bank with the hull, aim the guns freely. On the second press send the existing bodies forward together. Let the front row hit before the rear. A scrape, a beat of quiet, then impacts traveling down the line. Give the parted crowd 1.5–2 s of space to flow around the opening. Keep a clean centre on the ship. No full-screen whiteout or camera seizure.
3. If the wave fizzles, count the loss at **in wedge → caught → still aboard after a turn → launched → hit first rank → reached second rank → noticed**. Zero early means stock, eligibility or aim. Loss on a turn means inspect slot overlap and spring limits. A full launch stopping at one light hull calls for a bounded test of retained forward impulse on light impacts. A heavy hull or real wall must still stop the wave. Many real hits that nobody notices call for timing and sound. Don't apply all changes at once.

Use actual credited contacts and the same kill payout path. A released haul's separate continuation rule is not evidence that every Plow rock should pass through a target. Avoid stealing the later Snowball, Hopper, Wake or Plaster bends. Success is a pilot turning aside for a seam even when their guns are ready.

## The bank

**A reflector you can set with the Rope.** A salvage sorter uses a polished rotating steel cheek to redirect a cutting shot into bins. One striped handle and two mechanical detents. A welder fires at it once before the gang arrives. The scuffed back absorbs. The bright bevel, a matching groove on the far wall and a brief reflected tick on a compatible sight explain the angle without a giant aiming line.

Sketch one overhead corner in local (x, z). A shooter at (−140, 0) fires east to a face centred at (0, 0) running northwest to southeast. With a unit normal (1, −1)/√2, the outgoing shot travels south toward (0, 140). A pillar at (−70, 70), radius 30, blocks the direct diagonal and misses both legs. Put three light attackers down the return leg and a heavy behind them. Use a stream of shots or a gun already rated to penetrate. No new piercing rule. Leave a clear flanking lane round the outside. The other detent points north toward an empty test bin. In chase, drop under the bracket to see the protected handle or flank the heavy.

Start fixed in the Foundry, then let a pilot rotate one in Io's service hull. Reuse [physical ricochet and its bounce budget](../../../../src/combat/surfaceReflection.js) and [impact resolution](../../../../src/combat/attackHit.js). Start with one allowed rebound, no aim correction in this teaching rig, matte stops behind both lanes, no extra projectiles or damage multiplication. Only advertise an angle for ammunition with a usable bounce. Stop a false line at a closing shutter. A successful first shot should lead to a chosen second bank on a different wall.

## The launch post

Use [the existing totem sketch](../blocks/totem.md) with a plain post 230–300 away, an exposed 300 run-in, a 60-radius catch clear of hard contacts and a 600 return lane. The rainbow lip is distinct from an ordinary anchor. Rope it after throwing the haul. The alien becomes a directional arrow while the centre stays exact. The axis shows the first hard stop, including a moving wall. Full charge starts at 1.5 s. F fires immediately at any charge. Ordinary posts obey tangent release. Only this powered machine supplies an aimed impulse.

Use a retracting axle. On catch it sinks flush. The spinning shoe reels the ship from radius 60 to the centre as the charge fills. The lit sweep keeps its 60 radius while the shoe closes. Fire from the **actual hull position** on the F edge, including a half-charged shot off centre. The pilot can keep aiming at full charge with no moving launch origin and no need to time the spin. Keep the axle down until the ship clears it. Preview the first solid stop along the real trajectory. Sweep the whole path at the proposed 700 WU/s and stop at a boss or wall. Spend protection with the charge, let it decay if held, never fire automatically and keep the 30 s dark recovery. In chase hold a horizon along the arrow. In reduced motion show a stable hull indicator and a continuous orbit streak. A good recovery feels like an escape *and* a chance to bowl down the line that chased you.

## Invent the next room

Take an object people already move. Give it a trade, a visible force and an embarrassing failure. Let a worker fail safely, then offer a second way to use the same force. Change a single consequence and draw the way home before dressing the walls.

For example, move Dione's scale to a market. Weighing a crate launches an empty basket up to the stalls. Stealing a heavy crate drops the basket over the patrol route. From above time the interception. From below catch the lip and ride up to the fence. A stuck basket must be lowerable from either side. If the room still works when the basket is replaced by an ordinary button, either the moving mass needs a real second use or the room can go.
