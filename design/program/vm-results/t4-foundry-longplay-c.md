# T4 Foundry long-play freeze/model-loss soak

Lane 2 result for the 60-minute Foundry long-session job.

## What a player now gets

A full 60-minute ordinary quick-route Swarm/Foundry session on the native Windows/T4 VM completed without a page crash, browser disconnect, console error, persistent freeze, or GPU-context loss. The harness played 1,818 input activities and restarted into new rounds twice after ordinary run endings.

Memory stayed inside the harness growth ceilings, but three watch trends remain: geometries rose from a first/mid/final mean of 2109/2164/2423, textures 211/232/295, and entities 54/74/151. Those increases are significant but below the script's unbounded-growth ceilings. Frame p95 ended at 50.07 ms; worker step ended at 15.15 ms in a crowded wave-9 sample.

## What was checked and what it showed

Checkout: `6da7e81af4e572b177bc3f2975ad99667215e4c9` (`master` after PR #1147).

Command:

```sh
SF_LOCK_MAX_HOLD_MIN=75 node scripts/fleet/game-lock.mjs run -- node scripts/soak.mjs --mode=swarm --minutes=60 --seed=4242 --swarm-route=quick --out=.devshots/vm-lanes/foundry-longplay-c/soak.jsonl
```

The explicit 75-minute lock cap was required because the default 45-minute game-lock cap invalidated the earlier `foundry-longplay-b` attempt at 43.52 minutes.

Renderer lane: worker simulation, real Chromium/WebGL on the Windows/T4 VM. Raw report preserved at `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\foundry-longplay-c\soak.jsonl`.

### Required checkpoints

| Minute | Phase/wave | Heap MB | Geo/tex/prog | Entities | Frame p95 ms | Worker ms | GPU context |
|---:|---|---:|---|---:|---:|---:|---|
| 5 | active, wave 5 | 592.1 | 2301/231/250 | 118 | 34.02 | 9.17 | not lost |
| 15 | active, wave 6 | 703.1 | 2405/237/250 | 135 | 67.04 | 9.49 | not lost |
| 30 | active, wave 3 | 537.7 | 2164/232/234 | 74 | 66.98 | 6.60 | not lost |
| 60 | active, wave 9 | 600.2 | 2423/295/254 | 151 | 50.07 | 15.15 | not lost |

The 30-minute row follows a round restart, which explains the lower wave/entity/resource counts. The final row is the active crowded state at the 60-minute budget, not a teardown sample.

### Growth verdicts

| Metric | Slope | Harness verdict |
|---|---:|---|
| CDP heap | +0.174/min | ok |
| JS heap | +0.160/min | ok |
| DOM nodes | -0.767/min | ok |
| geometries | +1.577/min | ok (watch) |
| textures | +0.891/min | ok (watch) |
| entities | +0.958/min | ok (watch) |
| JS listeners | -36.763/min | ok |

### Freeze and model-loss evidence

There was no fatal stall, no persistent presentation freeze, no browser/page failure, and no GPU-context loss. Four transient worker-lane freeze warnings were logged and recovered:

| Wall time | Worker steps in warning | Shed events | Nearest sampled state |
|---:|---:|---:|---|
| 33.1 s | 1,680 | 2 | draft wave 1, simTime 27.38 s, contextLost false, freezeLane false, replyAge 12.0 ms |
| 13 m 54 s | 46,663 | 30 | active wave 6, simTime 784.15 s, contextLost false, freezeLane false, replyAge 18.4 ms |
| 30 m 42 s | 97,168 | 133 | draft wave 3, simTime 120.45 s, contextLost false, freezeLane false, replyAge 6.6 ms |
| 32 m 30 s | 102,440 | 141 | wave-intro wave 5, simTime 208.97 s, contextLost false, freezeLane false, replyAge 20.4 ms |

`workerSteps` in the warning is the committed-step evidence preserved by the harness. The nearest samples preserve the displayed phase/wave, frame timings, worker step, reply age, GPU-context state, entity count, and resource counts. No missing-model report was tied to these episodes, so there was no entity generation or admission queue state to preserve for a proven model-loss failure. The soak console text truncates the warning payload, so exact queue fields beyond the summary above are a harness evidence gap rather than proof that the queue was healthy.

Fifteen warnings total were recorded, ten distinct. Besides the four transient freeze warnings, the repeated class was `authored GPU residency owner became inactive` for live authored-boundary entities while `entityStillRequired:true`; this is a separate admission-owner warning and did not produce a fatal or context-loss event in this run.

## What is still wrong or unverified

- The run passes, but the texture/geometry/entity watch slopes need a longer or more targeted soak before they can be called plateaus.
- Worker step cost worsened into crowded late waves (15.15 ms at minute 60), and frame p95 remained 50–67 ms through much of the session on this VM; this is performance evidence, not a long-session crash.
- Transient sim-lane freeze warnings are real but recovered. The current soak does not preserve their full untruncated payload or a nearby displayed picture, so a future freeze-focused witness should capture those fields at warning time.
- This was the ordinary quick Swarm route on the T4 VM, not the owner's hardware or an Adventure-only long session.
