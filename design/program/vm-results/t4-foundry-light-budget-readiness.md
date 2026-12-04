# Balanced Foundry light-budget readiness

Lane 2 owner evidence. This is not a matched graphics measurement because the candidate named by the board is not yet executable on current `master`.

## What a player now gets

No player-facing behavior changes. The finding is that the board's light-budget comparison cannot be run as written yet: there is no production or probe switch on current `master` that installs the specified candidate — key + player work spotlight + two event-priority point slots before shader warmup — as a distinct Foundry arm while leaving the baseline unchanged.

## What was checked and what it showed

Current checkout inspected: `6da7e81af4e572b177bc3f2975ad99667215e4c9` (`master` after PR #1147).

The lane row says the current scene has ten direct light rows plus ambient and no native shadow pass, and asks for a Foundry-only candidate allocating a key, the player work spotlight and two existing event-priority slots before shader warmup. Current code does not expose that candidate:

- `src/render/nocturne/runtime.js` supplies three physical point slots (`NOCTURNE_GPU_POINTS`) and the player headlight owner supplies three physical spot slots (`HEADLIGHT_POOL_SIZE`). `src/render/nocturne/director.js` uses those supplied arrays and owns directional slots. Logical light counts can change without changing the compiled shader slots. Total lights in a native Foundry frame were not measured.
- `src/render/nocturne/runtime.js` already focuses the light budget on the player hull and runs headlights, event/content lights, shadow selection and exposure on the ordinary route. This is the closest existing implementation of the requested event-priority/player-work allocation.
- `src/data/lookMoods.js` authors the Foundry key offset, key/rim/fill/ambient rig, furnace priority and work-lamp priority. There is no alternate Foundry-only light-budget profile or mode beside those values.
- `src/render/renderer.js` already uses the Foundry key offset, updates the key-light shadow frustum/follow target, and refreshes the native shadow map for Foundry when dirty. The lane row's "no native shadow pass" statement is stale or at least incomplete for current `master`.
- `src/render/arenaSets/foundryLightBake.js` already owns a stored hall light bake with house/fire/door layers at 5 WU per texel; it is a separate stored-lighting path rather than an alternate direct-light candidate.
- `src/render/precompile.js` / `src/render/vfx.js` already warm the fixed visible point-light budget before ordinary presentation. No separate candidate prewarm allocation was found.
- No `--light-budget`, Foundry light candidate, or comparison arm exists in `scripts/probe-adaptive-combat-pace.mjs`, `scripts/run-vm-lane.mjs`, or the nearby probe scripts.

## Owner for the next matched cut

The concrete owner is the existing NOCTURNE/key-light boundary, not a new renderer system:

1. `src/render/nocturne/director.js` — fixed-residency slot selection and priorities.
2. `src/render/nocturne/runtime.js` — player-hull focus, headlights, event/content registration and shadow policy.
3. `src/data/lookMoods.js` — authored Foundry key/work-lamp/furnace values.
4. `src/render/renderer.js` — key-light placement and native shadow refresh.
5. `src/render/precompile.js` — shader-warm light census/staging.

The candidate needs a small, explicit implementation seam there before measurement: a Foundry-only arm that can be enabled without changing simulation, population, resolution or input, plus screenshots/metrics for player rim, headlight beam crossings, combat flashes, cadence and frame gaps.

## What is still wrong or unverified

- The current Foundry scene was not re-measured for this readiness note; this is source ownership evidence, not a timing result.
- Because the candidate does not exist as an executable arm, there is no valid visual or cadence comparison yet.
- The lane text should be corrected after implementation: current `master` has both a NOCTURNE shadow budget and a Foundry key-light native-shadow path, so "no native shadow pass" is not accurate as a blanket statement.
