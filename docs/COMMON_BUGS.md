# SpaceFace Common Bugs — Debugging Playbooks

> **What this is:** playbooks for the bugs agents keep failing to fix. Each names the exact files,
> functions and ownership seams — and the *wrong* place agents usually look first. Line numbers are
> deliberately avoided where possible because this file must survive implementation growth.
> See [task routing](TASK_ROUTER.md) and [current owners](MODULE_MAP.md).
>
> Verify every claim against the current working tree before editing; code and live checks outrank
> this playbook.
>
> **Why this exists:** these bugs resisted diagnosis for 10-20 prompts each not because they were
> hard, but because the docs didn't explain the architecture well enough. This file is that
> explanation. If you hit a bug not listed here, add a section when you solve it.

---

## Index

1. [My fix didn't apply / nothing changed](#1-my-fix-didnt-apply--nothing-changed)
2. [I get attacked on spawn / friendlies hostile](#2-i-get-attacked-on-spawn--friendlies-hostile)
3. [My new ship/station model doesn't render](#3-my-new-shipstation-model-doesnt-render)
3b. [After "wire up all assets," the player ship is a turd / floating accessories](#3b-after-wire-up-all-assets-the-player-ship-is-a-turd--floating-accessories)
4. [Game refuses to start ("authored ship assets did not preload")](#4-game-refuses-to-start)
5. [Friendlies labeled as heat / threat](#5-friendlies-labeled-as-heat--threat) (the three meanings of "heat")
6. [I changed a faction/rep number and combat didn't react](#6-i-changed-a-factionrep-number-and-combat-didnt-react)
7. [My perf fix made the frame worse / browser diverged](#7-my-perf-fix-made-the-frame-worse--browser-diverged)
8. [The sim/hash check broke after my change](#8-the-simhash-check-broke-after-my-change)
9. [The Massline breaks during ordinary piloting](#9-the-massline-breaks-during-ordinary-piloting)
10. [Check-tooling traps: hidden links, fail-fast aggregates, golden churn](#10-check-tooling-traps)
11. [Chrome Continue is empty after playing in the desktop app](#11-chrome-continue-is-empty-after-playing-in-the-desktop-app)
12. ["check:assets:live is just red" — sometimes it is not](#12-checkassetslive-is-just-red--sometimes-it-is-not)
13. [NPC and enemy ships are empty space that targeting still locks](#13-npc-and-enemy-ships-are-empty-space-that-targeting-still-locks)
14. [Background rocks blip out and come back in a new arrangement](#14-background-rocks-blip-out-and-come-back-in-a-new-arrangement-fixed-2026-09-08)
15. [Vercel build fails on "content hash does not match the shipping manifest"](#15-vercel-production-build-fails-on-content-hash-does-not-match-the-shipping-manifest)
16. [Startup could not finish (Unexpected token …) — a source file cannot parse](#16-startup-could-not-finish-unexpected-token--a-source-file-cannot-parse)
17. [Dozens of console windows pop up on the owner's desktop](#17-dozens-of-console-windows-titled-cursor-agent--codex--claude-pop-up-on-the-owners-desktop)
18. [The game-lock queue stalls while the lock is free](#18-the-game-lock-queue-stalls-while-the-lock-is-free)
19. [An attacked ship vanishes when an effect attaches](#19-an-attacked-ship-vanishes-when-an-effect-attaches)
20. [The HUD italic looks slightly wrong](#20-the-hud-italic-looks-slightly-wrong)
21. [A browser capture dies only on reload](#21-a-browser-capture-dies-only-on-reload)
22. [Windows commit charge grows with no matching working set](#22-windows-commit-charge-grows-with-no-matching-working-set)
23. [Phone web build loops back to the menu on a return visit](#23-phone-web-build-loops-back-to-the-menu-on-a-return-visit)

---

## 1. My fix didn't apply / nothing changed

**Symptom:** You made an edit, the game still behaves the old way. No error.

**There are now TWO likely root causes. Check both before doing anything else.**

### Cause A — You edited a compatibility file instead of the live owner
The legacy flight controller and the legacy AI FSM are deleted; the tactical stack and Flight V3 are the only live backends.

**The live files:**
- Flight: `src/systems/flightV3.js` + `src/core/flight/` (`src/core/flight/propulsionCatalog.js`, `src/core/flight/propulsionKernel.js`, `src/core/flight/driveAuthority.js`, `src/core/flight/orbitAssist.js`, `src/core/flight/flightTelemetry.js`). The flight system is declared once in `src/sim/schedule.js` as system id `flightSlot` with registry name `flight` (alias `flightV3`); generated worker/Node bindings in `src/runtime/nodeSystemFactoryTable.js` and presentation bindings in `src/runtime/presentationRegistry.js` come from `scripts/generate-system-bindings.mjs`.
- AI: `src/systems/tacticalAI.js` + `src/ai/` + `src/systems/aiPorts.js`. `src/ai/engagementAuthority.js` is the final hostility/fire authorization seam; squad votes, perception and target selection are advisory.

**Compatibility/support files (not the live controller):**
- `src/core/flightDynamics.js` is the older authored profile/bank helper, still imported by `src/systems/aiPorts.js` for `resolveFlightProfile` and bank helpers and by some systems/tests; editing it does not change the live player flight step. Restored saves carrying `gameplay.flightBackend` have the field stripped by `src/save/saveSystem.js`; `aiBackend` is normalized to the tactical default.

**Registration:** system declarations (init order, update slots, modes, clocks, aliases, bindings) live in `src/sim/schedule.js`; generated lane bindings are checked by `test/authoritative-manifest.test.mjs`.

### Cause B — The fix already exists in the uncommitted working tree (the new trap)
The repository may contain substantial uncommitted implementation. An agent reading HEAD or a stale
clone can see a different game. **Before diagnosing, run `git status`, `git diff <file>`, and when
useful `git log -L <func>,<func>:<file>`** — your "fix" may already be in the working tree.

**Do NOT run `git checkout`/`git reset --hard`/`git stash`/`git clean`** on tracked files to "get a
clean baseline" — you can destroy unrelated working-tree implementation.

See the Firm list in `AGENTS.md`.

---

## 2. I get attacked on spawn / friendlies hostile

**Symptom:** Player jumps into a sector (especially high-sec) and is swarmed/fired on by lawful patrols or many enemies despite zero wrongdoing. OR a friendly/lawful NPC shows hostile on the radar.

**This bug is subtle and has THREE interacting factors. Read all of this before grepping.**

### Factor 1 — Selection and execution are separate authorities

`src/ai/engagementAuthority.js` owns the fresh hostility oracle
`isHostileForAI(state, self, other)` and the final fail-closed execution gate
`authorizeAIEngagement(...)`. `src/systems/aiPorts.js` consumes the oracle while building tactical
contacts; it is not the policy owner.

The oracle handles explicit incident/retaliation targets, faction first-fire authority, same-team
rules, player-facing scanner hostility, passive/civilian status, and lawful/WANTED behavior. The
execution gate then revalidates authored motive, escalation trigger, response time, doctrine phase,
leash/jurisdiction, station protection, and the first-session attacker cap. A target can therefore be
selected as tactically relevant and still be forbidden to fire.

Do not repair spawn attacks by adding another team check to weapons or by changing spawn counts.
Trace the denial/allow reason at the final authority first.

### Factor 2 — Squad voting is advisory but stale contacts still mislead movement

Even with the gate working, the squad target-vote at `src/ai/squad.js:271-273` has a fallback:

```js
const teamMismatch = contact.team != null && perception.self.team != null && contact.team !== perception.self.team;
const hostile = contact.hostile === true || (contact.hostile !== false && teamMismatch && contact.threat > 0);
if (hostile) record.hostileVotes++;
```

The second clause means an incomplete contact can receive a hostile vote when team differs and threat
is positive. That vote may distort formation, pursuit, or focus selection, but it does not bypass
`authorizeAIEngagement` at the damage/fire boundary. Check that every contact builder writes an
explicit boolean `hostile` and derives threat through `isHostileForAI`; then separately inspect the
final authorization reason for any actual shot.

### Factor 3 — The team-number model (undocumented until now)

Set at spawn, never changes:
- **team 0** = player + wingmen (`src/systems/ships.js` `makeShipEntitySpec` default; `src/systems/wingmen.js`)
- **team 1** = ALL combat-spawned enemies, **including lawful patrols AND fleeing traders** (`src/systems/enemySpawnSpec.js` `makeEnemySpawnSpec` hardcodes `team: 1`; `ai.lawful = !!def.factionLawful` is a separate flag)
- **team 2** = ambient civilian traffic (`src/systems/traffic.js` all `team: 2`, marked `ai.passive`)

So lawful patrols can share the coarse combat team with raiders. Explicit incident targets and the
engagement authority—not team number alone—decide whether they may attack.

### The spawn → aggro flow (for context)

1. **Spawn and authored motive:** world/encounter code chooses actor, location, faction, doctrine,
   motive, trigger, telegraph, and initial activity.
2. **Perception:** `src/systems/aiPorts.js` calls `isHostileForAI` and writes normalized contact hostility/threat.
3. **Squad/director:** advisory layers choose formation, objective, and candidate focus.
4. **Action/damage boundary:** `authorizeAIEngagement` revalidates the current target and returns a
   named allow/deny result before an offensive action can land.
5. **Presentation:** telegraph and response-window evidence must exist before the authorized fire
   phase; absence is a behavior bug even if damage is technically gated.

### How to actually debug this in one pass

1. Inspect the actor's authored `motive`, `engagementTrigger`, `approachTelegraph`, activity start,
   doctrine/phase, leash/zone, lawful/passive flags, incident target, and station context.
2. Record `isHostileForAI` and `authorizeAIEngagement` results for the exact actor/target/tick.
3. Verify `contact.hostile` is explicit and threat is zero when the oracle says non-hostile.
4. Verify the player received the authored response window and a readable reason before fire.
5. Run the focused law/authority, intentionality, doctrine, and spawn-opening checks named in
   `package.json`, plus a normal public-route reproduction. Do not rely on a headless green alone.

### The dead `ai.playerWanted` field

Do not add a second wanted-state writer to AI records. The canonical player WANTED state is owned by
`heat` and read via `isPlayerWanted(state)`; confirm any legacy compatibility field before trusting it.

---

## 3. My new ship/station model doesn't render

**Symptom:** You added a GLB, but the ship looks like a generic placeholder, or invisible, or wrong. No console error.

**Full visual asset catalog (what's live vs reference vs blocked):** `assets/AGENTS.md`.

**Root cause:** The asset pipeline is a **5-step chain with 3 separate registries**, and a broken model **fails silently** (`src/render/assetLoader.js` catch → records failure → returns null → `src/render/partsLibrary.js` falls back to procedural geometry → no throw, no log on screen).

### The 5-step pipeline

| Step | What | File/script |
|---|---|---|
| 1. Author | Sculpt in Blender | `assets/ships/parts/blender/` |
| 2. Export to source | Raw GLB, PNG textures, uncompressed | `assets/ships/parts/` category folders |
| 3. Finalize (stamp metadata) | Stamps `spacefaceAsset` extras, bakes textures, ensures tangents, audits hull tris (≥800) | `tools/art/finalize_whole_ship.mjs` (npm `build:whole-ships`) / `tools/art/finalize_part.mjs` |
| 4. Build release (compress + manifest) | meshopt + KTX2; writes release GLB + `assets/ships/release/release_manifest.json` | `scripts/build-sg04-release-assets.mjs` |
| 5. Runtime load | Fetch + validate contract; null on failure → procedural fallback | `src/render/assetLoader.js` ← `src/render/partsLibrary.js` |

**Runtime loads from RELEASE** (`assets/ships/release/parts/`), not source. `src/render/releaseMode.js` defaults release mode ON; `src/render/partsLibrary.js` uses `PART_RELEASE_ROOT`.

### The 3 registries (all three, or it won't load)

1. **`assets/ships/parts/parts_manifest.json`** — authoring contract; `parts[]` entry + `runtimeSlots.<category>`. Drives the release build.
2. **`assets/ships/release/release_manifest.json`** — release parity manifest. Auto-written by `scripts/build-sg04-release-assets.mjs`.
3. **`src/render/partsLibrary.js`** — runtime declaration. Modular definitions use
   `PART_LIBRARY_CONTRACT.slots.<category>` and `HULL_FILE_BY_DEF_ID`; production whole bodies use
   `WHOLE_SHIP_FILE_BY_DEF_ID`. The current map routes Kestrel and Wasp whole-ship bodies, while
   other ship definitions remain modular unless deliberately promoted.

### The shipId→GLB link lives in `src/render/partsLibrary.js`, NOT `src/data/ships.js`

`src/data/ships.js` defines gameplay stats. `src/render/partsLibrary.js` owns both modular hull and production
whole-body routing; inspect the exact `defId` in both maps before assuming which representation loads.

### Ranked failure modes

1. **Forgot the release build** — dropped GLB in `assets/ships/parts/` but never ran `npm run build:whole-ships` + `scripts/build-sg04-release-assets.mjs`. Runtime fetches from `assets/ships/release/parts/` → 404 → silent fallback. **#1 trap.**
2. **Missing `spacefaceAsset` metadata** — finalize skipped; `src/render/assetLoader.js` rejects it (`validateAssetMetadata`). Use `getAuthoredAssetDiagnostic(renderer, url)` to see the actual error.
3. **Failed hull-body audit** — the whole-ship finalizer rejects accessory-only exports with no
   credible hull body. Check the current finalizer and exact manifest record; do not carry an old
   family-wide blocked claim forward after a ship has been re-exported and accepted.
4. **Missing `assets/ships/parts/parts_manifest.json` entry** — `scripts/build-sg04-release-assets.mjs` won't include it.
5. **Missing `src/render/partsLibrary.js` runtime declaration** — even with a perfect release GLB, the runtime
   never requests an unregistered asset. Add a whole-ship route only after exact manifest,
   classification, framing, and normal-route validation; otherwise retain the modular route.
6. **Missing `src/data/ships.js` defId mapping** — a new ship id with no partsLibrary entry gets a seed-pick hull.
7. **Texture/contract violations** — wrong normal convention (OpenGL green-up), wrong ORM order (R=AO, G=Roughness, B=Metallic), un-chamfered hard edges. All silently rejected.
8. **Desktop Hitch is a stale cached package, not a missing GLB.** Electron keeps origin `127.0.0.1:41788` so saves persist. Hitch loads through the render-package path, not `loadGltfDocument`. If New Game Launch stays grey, Continue has no ship/controls, and isolated Electron is fine, the player Chromium cache still has an old render-package file under the same URL. The live loader must revalidate (`no-cache` / `reload` on hash mismatch). Do not "fix" this by weakening the authored-asset gate.

### To add a new modular part that renders in ONE pass

1. Author + export to the matching category folder under `assets/ships/parts/`.
2. `node tools/art/finalize_part.mjs` (stamps metadata, bakes textures).
3. Add a `parts[]` entry + `runtimeSlots.<category>` in `assets/ships/parts/parts_manifest.json`.
4. Add the file string to `PART_LIBRARY_CONTRACT.slots.<category>` in `src/render/partsLibrary.js`.
5. `node scripts/build-sg04-release-assets.mjs`.
6. Verify: `npm run check:assets:live` + `npm run check:asset-reachability`.

### Detection commands

- `npm run check:assets:live` — boots Chrome, loads a seeded flight, asserts authored ships render (not fallback). Currently 66/66 pass.
- `npm run check:asset-reachability` — scans src/+styles/ for referenced-but-unbundled assets.
- `npm run check:visual-stability` — 360 sampled frames, no flicker/blank surfaces.
- `getAuthoredAssetDiagnostic(renderer, url, slot)` in `src/render/assetLoader.js` — returns the actual contract failure for a specific URL.

### Release build folders

The release asset build (`scripts/build-sg04-release-assets.mjs`) uses three folders beside `assets/ships/release/`; never edit them by hand.

- The release.__lock folder is the build's mutex. Its owner.json file records the running build's pid. A second build refuses to start while that pid is alive, and clears the lock itself once the pid has exited. A lock folder with no readable owner.json blocks every build until it is removed; remove it only when no release build process is running.
- The release.__building folder is the staged release tree. A normal build clears it and rebuilds; `--resume-valid` and `scripts/patch-single-release-place.mjs` read what is already staged there. A failed build leaves it behind. Once no release build process is running a leftover can be deleted; that only discards what those two would have reused.
- Other tools read the presence of release.__lock or release.__building as a release build in flight: the Helios hub Blender builder `tools/blender/build_m4_helios_hub_v3.py` refuses to start, and `scripts/check-career-ladder-ui-browser.mjs` skips its browser route as pending retry. A leftover folder therefore stalls both too, and a test that mints release.__building must remove it.
- The release.__previous folder holds the old live tree for the moment of the swap (release → release.__previous, release.__building → release) and is deleted after. If release is missing and release.__previous exists, a swap failed: rename release.__previous back to release instead of deleting it.

---

## 3b. After "wire up all assets," the player ship is a turd / floating accessories

**Symptom:** You (or another agent) ran a "make sure all assets are loaded" pass. Now the main ship renders as a low-detail blob, or as floating antennas/canopy with no body.

**Root cause — reachability is not visual acceptance, and file size proves neither.** A whole-ship
candidate can be contract-valid yet badly framed, accessory-heavy, materially weak, or wrong for its
role. Conversely, an older family-wide warning may be stale after a production re-export. Inspect
the exact manifest ID, provenance/classification record, release route, and current captures.

Kestrel and Wasp currently have production whole-ship routes. Other definitions and candidates have
different states; do not copy a status from one family member to another.

**Before wiring an asset, always check its manifest entry:**
```bash
node -e "const m=require('./assets/ships/parts/parts_manifest.json'); console.log(m.parts.filter(p=>p.file.includes('<your-file>')))"
```
If the exact record is blocked, fix and reclassify that export before routing it. If it is accepted,
still verify the normal player camera, silhouette, materials, lighting, attachments, and LOD behavior.
Run the asset-status/reachability/live/stability gates and inspect same-framing browser/Electron
captures. Never bypass a failing classification, and never assume a green loader makes the art good.

---

## 4. Game refuses to start

**Symptom:** Console error "Authored ship asset library did not preload; refusing to start flight with procedural fallback ships" (or "Initial authored ship visuals did not become ready"). New Game hangs or returns to menu.

**Root cause:** This is **intentional, not a bug.** `src/main.js` hard-gates entering flight until authored assets are ready (`waitForAuthoredPartLibrary`, `waitForInitialAuthoredVisuals`, `waitForRenderPipelineWarmup`). The game **refuses to silently degrade to procedural-fallback ships.**

**Do not weaken these gates.** If you're hitting this, the asset pipeline is broken — fix the asset (see §3), don't lower the bar. The readiness signal is `ship.mesh.userData.authoredAssetState === 'authored'` for every live ship (`authoredVisualReadiness` in `src/main.js`).

---

## 5. Friendlies labeled as heat / threat

**Symptom:** Comms/UI/radar text calls a friendly "heat," or radar IFF shows a friendly as hostile.

**Root cause — "heat" means THREE DIFFERENT THINGS:**

| Concept | What it is | Owner file | Field |
|---|---|---|---|
| **WANTED heat** (player criminality) | 0..1 scalar — how hard the law hunts the player. Raised by `faction:aggro`. Gates lawful hostility via `isPlayerWanted`. | `src/systems/heat.js` | `state.player.heat` (0.15 threshold in `src/systems/heat.js`) |
| **Weapon heat** (gun overheat) | Per-weapon accumulator; pegs → vent lockout. | `src/systems/weapons.js` | `w._heat`, `runtime.heat` |
| **Sector danger index** (offscreen sim) | 0..1 difficulty for economy drift + spawn sizing. NOT combat threat. | `src/data/sectors.js` `dangerIndex()`, kernel `src/systems/dangerModel.js` | `node.danger` |

`heatFraction` in AI sensor frames (`src/systems/aiPorts.js`) is **weapon** heat, not WANTED heat — another trap.

**If "lawful patrol shows hostile on radar":** that's §2 — the radar/IFF reads the AI's hostility classification. Fix the hostility gate/fallback and the radar follows.

**If comms/UI text literally calls a friendly "heat":** it's a copy/label bug pulling the wrong field. Check `src/ui/comms.js`, `src/ui/chart/chartMinimap.js` IFF rendering, `src/data/enemies.js` labels. Canonical wanted check: `isPlayerWanted(state)` in `src/systems/heat.js`, NOT `ai.playerWanted` (dead field).

---

## 6. I changed a faction/rep number and combat didn't react

**Symptom:** You tuned faction rep / aggro thresholds in `src/systems/factions.js` or the factions data, and combat behavior didn't change.

**Root cause:** The live combat AI decides hostility via `src/systems/aiPorts.js` (`isHostile`) — which reads `ai.lawful` + team + (via `isPlayerWanted`) `state.player.heat`. **It does NOT read raw `state.factions[id].rep` or the `aggro` flag directly.**

**What faction rep/aggro DOES affect:**
- Docking access (`src/systems/world.js` / station interaction)
- Reputation-gated missions (`src/systems/missions.js`)
- The WANTED path: `applyRep` in `src/systems/factions.js` emits `faction:aggro` → `src/systems/heat.js` raises `state.player.heat` → `src/systems/world.js` spawns WANTED hunters and `isPlayerWanted` flips lawful hostility.

So rep affects combat **indirectly** through heat. If a design deliberately adds direct faction
first-fire rules, route them through `src/ai/engagementAuthority.js`; squad voting remains advisory.

---

## 7. My perf fix made the frame worse / browser diverged

**Symptom:** A "performance optimization" made frames worse, or browser vs Electron look/behave differently.

**Root cause:** You violated the performance policy — silently lowered visible quality, disabled an authored asset, or made browser/desktop diverge. Forbidden by root `AGENTS.md` ("Build it the way a game released today would"; player features stay).

**Do this instead:**
1. **Measure before/after** (`npm run check:perf`, `npm run check:flight:clean`). Keep screenshots for render changes.
2. **Prefer structural fixes:** batching, instancing, cache reuse, allocation reduction, frame pacing, avoiding duplicate system work.
3. **Don't roll assets back** as a perf fix — an older or cheaper asset is a visible quality loss; fix the cost structurally instead.

**Specific traps:**
- Removing or banning a visual technique without first attributing its current compositor/GPU cost.
- Per-frame allocations in update loops instead of scratch reuse or bounded pooling.
- Changing bloom/exposure globally without representative material and same-framing review.
- Letting shader precompile coverage drift from the live pooled VFX/material variants.

See [PERFORMANCE-PLAN.md](../plans/first-hour/PERFORMANCE-PLAN.md) and read the current performance
artifact; dated numbers in prose are not the performance truth.

---

## 8. The sim/hash check broke after my change

**Symptom:** `npm run check:sim:compare` reports `hashEqual:false` after your change.

**Root cause:** You changed a sim path affecting determinism. Expected for legitimate sim-shape changes; the question is whether it's *intended*.

**Rules:**
- **Never edit the expected JSON goldens under `test/` to pass.** Fix the code, or flag the golden for a deliberate re-record batch.
- All RNG in sim uses `state.rng` / sector-seeded `hash32` — never `Math.random()`.
- Wall-clock time in sim forbidden — use `state.simTime`.
- The `typeof window` heat vent in `src/systems/weapons.js` preserves determinism — don't "fix" it.
- `canonicalStringify` (`src/core/simSnapshot.js`) is the hash basis — changing serialization breaks all goldens.

**Current 47-A golden status (2026-09-12):** both envelopes were deliberately re-recorded over
`73f2cae0c..824c773bb`. The 2026-09-08 fresh root squashed history, so the last commit that actually
recorded the goldens lives on the pre-squash archive branch (commit `73f2cae0c`); pass it as `--ref` to
the diff tool, otherwise the tool reports that the reference does not reproduce the hash. Verdict for
both envelopes: `CONTENT_ONLY` — zero motion fields changed. The 36 / 38 moved leaves are hull
derived stats (cargoCap, shield, weapon heat), `packagedProp*` identity fields from the packaged
hardware presentation (`PQ-193`), new mission base rewards, and the player `sessionSink` ledger. The
V3 trace counts for alert/presentation cues moved with the re-tuned shield thresholds; combat, tether
and scenario counts did not. The full causal record is in each expected file under `notes`. A future
red golden still requires the procedure in §10d — same-shape determinism alone does not authorize
changing an expected hash.

**If your change is a legitimate sim-shape change:** describe in your PR how you preserved or will re-record goldens.

---

## 9. The Massline breaks during ordinary piloting

**Symptom:** A healthy standard Massline snaps after thrust, boost, a slack catch, reel timing, a
reversal, or an ordinary ship/asteroid maneuver. A check treats that snap as desirable.

**This is a regression.** `tether_standard` is normal-play infrastructure, not a timing consumable.
Its base physical envelope is 10× the earlier 1.05M / 19k / 15k tune, and ordinary endpoints do not
enable automatic load breaks. Pilot cut, destroyed/disabled attachment ownership, target loss, and
other intentional severing paths remain valid.

The only reserved automatic overload seam is an explicitly authored future extreme-load endpoint
with `data.masslineBreakPolicy === 'extreme_overload'` (for station-scale or singularity-scale work).
Do not add that flag to ordinary ships, asteroids, payloads, or World Site recovery targets.

**Owning path:**

- `src/data/combatDefs.js` — `tether_standard` envelope and `automaticBreakPolicy`.
- `src/combat/attachments.js` — endpoint opt-in, frozen policy, and old-save rebase.
- `src/core/constraints/masslineController.js` — automatic-break authority and overload debt.
- `scripts/check-sg02-tether-resilience.mjs` — production `action_attach` resilience plus the explicit
  extreme-endpoint break leg.
- `scripts/check-sg06-live-tether-resilience.mjs` — real slack-catch/dash acceptance.

Run `npm run check:massline`, `npm run check:m1:tether-mass`,
`npm run check:sg06:tether-resilience`, `npm run check:core:first-ten-minute`, and
`npm run check:sim:compare`. Never restore a desired-break test for a normal standard line.

---

## 10. Check-tooling traps

Historical incidents with the `check:*` tooling. None of these need to be carried in mind every
turn; they explain the *shape* of the check commands and what a misleading result looks like. Reach
for this section when a check result surprises you.

### 10a. An invisible link is worse than a red one (deleted `precheck` lifecycle hook)

Until 2026-07-27, `package.json` defined a `precheck` npm **lifecycle** script. npm runs lifecycle
hooks automatically, so `npm run check` silently ran three extra gates first — and when one of them
went red, `check` exited 1 having executed **zero** of its own links, for 333 commits, while looking
like an ordinary check failure. That hook is now deleted and its three gates are the first three
links of `check` itself, where you can see them.

If you ever add a `pre*` or `post*` npm script here, you are re-creating that bug.

### 10b. A fail-fast aggregate under-reports

`check:massline` runs 23 children with a fail-fast loop, so it names only the first red one. On
2026-07-27 it had three. **If an aggregate says one thing is broken, that is a lower bound, not a
count.** Run the children individually or use `check:ci:report` to see the full picture.

### 10c. `check:sim:compare` is not a correctness check

A green `check:sim:compare` does not mean the golden is current. `sf-sim compare` returns ok whenever
the two runs agree with *each other*; `scripts/sf-sim.mjs` tolerates `expectedHash` and
`expectedTraceCount` diffs against the expected envelope. It is a **determinism** check, not a
**correctness** check. Only `check:sim` / `check:sim:v3` (the `--hash --expect` path) gate
the 47-A expected envelopes under `test/`.

### 10d. When a sim golden hash fails, run the diff tool before re-recording

Do not re-record the expected JSON goldens under `test/` just to pass. Run `node scripts/sim-golden-diff.mjs` first
(add `--flight-system v3` for the V3 envelope). It exports a reference commit with `git archive`
(read-only, no checkout, safe while other agents hold the working tree), runs the sim on both trees,
diffs the snapshots, and answers the only question that matters:

- **`IDENTICAL`** — nothing moved.
- **`CONTENT_ONLY`** — zero entity `pos`/`vel`/`rot`/`angVel`/`prevPos` fields changed. The physics
  and flight contract is bit-identical and a re-record is bookkeeping. Write the by-key breakdown and
  the words "zero motion fields changed" into the expected file's `notes`.
- **`MOTION_CHANGED`** — something moved differently. If you did not mean to change flight, physics,
  or weapons behaviour, that is a **regression** and re-recording would bury it.

Nine tenths of the churn in that hash is the economy price-cycle table, which is not physics at all,
so "the hash changed" is never by itself a reason to do anything. The verdict is.

---

## 11. Chrome Continue is empty after playing in the desktop app

**Symptom:** `Play SpaceFace.bat` (desktop) and `Play SpaceFace in Browser.bat` (browser) are supposed to be the same
game. Continue / Load in the browser does not show the desktop campaign.

**Cause:** The game code is shared. The save *drawer* was not. Saves lived in `localStorage`, which
browsers key by profile + address. The desktop app and any browser are different profiles, so those
are two locked drawers, not two views of one campaign.

**The live fix:** both player launchers write the same files under the machine's SpaceFace
`player-saves` folder and expose them on the loopback store. The save system reads and writes those
files directly (`src/save/store/saveFileStore.js`). Isolated evidence probes and `node server.js`
without the launcher env do **not** touch the player drawer.

**Wrong first look:** forking gameplay, ports, or "Chrome vs Electron are different games."

---

## 12. "check:assets:live is just red" — sometimes it is not

**Symptom:** `npm run check:assets:live` fails and the reflex is to skip it, because the working
agreement lists it as red whenever the tree is dirty or `HEAD` is ahead of the upstream master branch.

**Why that reflex is dangerous:** those two conditions are *guards the probe checks first*. It
refuses to run at all and says so, naming the dirty paths or the two commits. If it gets past them
it has actually booted the game, and anything it reports after that is a real observation about the
live route. Read which assertion failed before dismissing it.

**RESOLVED 2026-08-18** (`2f8553e9`). Kept here because the first two diagnoses were both wrong in
instructive ways, and because the shape of the mistake recurs.

### What it actually was: a correct eviction of something the boot had just paid for

Traced frame by frame on the live route, the whole sequence is four rows:

```
t= 5900  tick 0   loading  dist 1347  mesh false  admission pending  state null
t= 6794  tick 0   loading  dist 1347  mesh TRUE   admission pending  state loading
t= 9451  tick 0   loading  dist 1347  mesh true   admission READY    state AUTHORED
t=14567  tick 16  FLIGHT   dist 1347  mesh FALSE  admission ready    state null
```

The player spawns at `(0, 0)`. Helios sits at `(1280, -420)` — **1347 WU away**, roughly nine
screens off the table at default zoom. Admission never failed. `isCriticalStartingHub` makes the
opening hub unconditionally relevant while `mode === 'loading'`, so the full asset decodes and
reaches `authored` behind the loading screen, and `authoredCriticalVisualReadiness` holds flight
until it does. Then flight starts, the mode-gated exception ends, `isEntityRenderRelevant` applies
the distance rule alone, and the first reconcile evicts it at **tick 16 — about one second in**.
The boot paid for the entire decode and kept nothing.

Two policies were disagreeing about the same entity, in the same repo:

- `willEntityEnterAuthoredUpgradeRunway` → `if (isCriticalStartingHub(entity)) return true` at any distance.
- `isEntityRenderRelevant` → that exception exists only while `mode === 'loading'`.

One said always worth authoring; the other said not worth keeping.

`shouldKeepPersistentLandmarkResident` in `src/render/tabletopPolicy.js` already existed for exactly this,
exported and unit-tested, **with no production consumer** — and its test asserted the buggy
behaviour (`{ mode: 'flight' }` → `false`). The fix wires it in and extends it: never build a far
landmark, but never evict one already standing in the sector the player is in. Residency keys on
`authoredAssetState`, not on merely having a mesh, so a procedural fallback cannot pin anything;
leaving the sector still drops it, because the sector ids stop matching.

### What a player saw

The frame is the finding. At 70 WU the HUD offered `[E] DOCK AT STATION` and a target card reading
`Helios Station · TOW · 73% · READY`, over a dock ring drawn around **empty space**. The player
ship, traffic and the planet all rendered. The first station all three careers dock at was a marker.

### Three wrong turns, and what each cost

1. **"It never admits."** The probe reads `entity.mesh` and gets null, so the note concluded no
   root was ever created. A root *was* created, reached `authored`, and was then disposed. Reading
   a null at one instant does not distinguish "never built" from "built and thrown away"; only a
   trace across the `loading → flight` transition does.
2. **"It is the 75 MB."** The asset is 3.7x the next largest release part, which is true and was
   irrelevant. There is no size, texture-budget, or decode ceiling anywhere in the admission or
   residency path — grep for one and you get nothing. A 5.7 MB station and a 7.7 MB gate ring evict
   by exactly the same rule. The size correlated with nothing; it just made the waste expensive.
3. **"Only the trade hub is affected."** The probe filters stations to
   `stationId === 'station_helios' || archetypeGlb === 'place_station_trade_hub'`. **Every other
   station is invisible to it.** "The refinery admits fine" was never measured — it was an artifact
   of that filter. Dumping all 19 stations unfiltered was the single step that decided the
   diagnosis, and it took one boot. Do it before theorising.

### The instrument that was missing

*(Historical. The sector-boundary staging manager this instrument lived in was deleted on 2026-12-06: arriving in a sector no longer stages hidden copies, and `disposeRecord`, `inspect()` and `sectorBoundaryPrewarm` are no longer in the tree. The lesson above stands.)*

A boundary that gives up during prepare is caught in `startRecord`, stored on the record, and then
**deleted from the records map** by `disposeRecord`. A frame later the entity just has no mesh and
nothing anywhere says why — and `inspect()` omitted both fields that carry the cause. It now
reports `error` and `abortReason`, and `state.render.sectorBoundaryPrewarm.failures()` retains a
bounded tail of retired records so the reason survives the disposal that erases them.

(In this particular bug that tail came back empty, which was itself informative: stations never
enter the prepared-boundary path at all. They are built by `_drainMeshBuildQueue`.)

### Still red, for an unrelated reason — do not re-diagnose this as the station

With the station fixed the probe now runs past the Helios assertion and stops later, at
`loaderDiagnostics.available`:

```
assets/ships/release/parts/places/place_cold_locker.glb violates the authored-part contract:
- released part has no render package, and the source route is development-only.
```

Three Helios lane-furniture places — `place_cold_locker`, `place_ash_pin`, `place_tally_post` — are
unpackageable, so the runtime loader rejects them. `poi_helios_tally` sits at `(120, 180)`, about
216 WU from spawn, so the starting sector requests one of them immediately.

The cause is in the release build, not the authoring. Node counts, source vs release:

```
place_station_trade_hub    source  33 / 0 unnamed     release  33 / 0 unnamed
place_station_refinery     source  20 / 0 unnamed     release  20 / 0 unnamed
place_gate_jump_ring       source  20 / 0 unnamed     release  20 / 0 unnamed
place_dead_hulk            source  24 / 0 unnamed     release  24 / 0 unnamed
place_nav_buoy             source  18 / 0 unnamed     release  18 / 0 unnamed
place_cold_locker          source 100 / 0 unnamed     release 101 / 1 unnamed   <-- blocked
place_ash_pin              source  27 / 0 unnamed     release  28 / 1 unnamed   <-- blocked
place_tally_post           source  31 / 0 unnamed     release  32 / 1 unnamed   <-- blocked
```

Every place that packages cleanly round-trips its node count exactly. The three blocked ones each
**gain** one node in the release build, and the gained node is the nameless one — it carries a mesh,
a scale and a translation. The only structural transform in `scripts/build-sg04-release-assets.mjs` is
`meshopt`, so that is where to look. **Re-running the release build will not fix this**, scoped with
`--only <ids> --no-clean` or otherwise: the builder is what introduces the node, so a rebuild
reproduces it. The builder needs to name what it creates.

`scripts/generate-render-package-pilots.mjs` then skips them — `semantic node names must be non-empty and
unique (unnamed)` — and reports `all 113 release assets packaged`, because a skipped asset is not
counted as missing. That is the same "green check encodes a false claim" shape as the filter above.

This predates the station fix and was simply masked by it: assertions run in order, and the Helios
one is earlier in the file.

**Two more checks are red from the same missing-package family, and are not the station either.**
Both were verified identical with the residency fix reverted, so do not attribute them to it:

- the sector-prewarm check — "sector archetypes derive from real entity selectors", whose
  failing URL list is exactly the unpackaged set (`wasp_production_v1`, the `ashline_*` and
  `helios_*` bodies).
- `npm run check:authored-place-runtime` — "shared fallback geometry remains valid for failure
  controls".

`npm run check:playable` is green (14/14), and `check:station-archetype-wiring` is green (199 ok).

### Wrong first looks, ranked

- Treating the failure as the documented dirty-tree condition and moving on. That is how this
  stayed invisible.
- Theorising from the one number that stands out before dumping the unfiltered set.
- Reading a probe's *filtered* output as a statement about the whole class it appears to describe.

---

## 13. NPC and enemy ships are empty space that targeting still locks

**Symptom:** The targeting card, reticle, or lock ring sits on blank space. The player ship and some
world props render. Flying toward the lock never reveals a hull.

**There are two stacked causes. Check both.**

### Cause A — the live slot points at an unpackaged remaster file
`wholeShipVisualForEntity` always selects a complete body for hostile `lootTableId` and traffic
`trafficRole`. Live play mounts a **zero-draw** admission substrate (`directAuthoredMount: true`)
and fails closed if that body cannot load. A remaster *_production_v1 GLB that exists on disk
but has **no render package** is rejected by `src/render/assetLoader.js` (`released part has no render package`).
The empty group stays in the scene, so targeting still works.

Traffic was remapped to the packaged names (helios_lark, not helios_lark_production_v1).
Hostiles must follow the same rule: ashline_dart / ashline_lode / ashline_rig
with `SF_WHOLESHIP_ASHLINE_*` identities that match `assets/ships/render-packages/pilots.json`.

Do not "fix" this by showing a junk procedural hull. Point the live map at a packaged body.

A later sweep mapped every remaining combat silhouette the same way (`drone_swarm` → Dart,
`sniper_lance` → packaged Wasp, `bruiser_armor` → Lode, `pirate_swoop`/`corsair_blade` → Rig,
`trader_haul` → Span). Patrol and the dreadnought stay modular because those modular parts are
packaged. Distant Wasp LOD1/2 files are catalogued but unpackaged — live admission must keep LOD0
instead of requesting them. `test/live-ship-visual-package-coverage.test.mjs` is the lock.

### Cause B — flight blocks composition of the empty slot
`mayComposeAuthoredShipLive` refuses ordinary `current-sector` composition in flight so a readable
procedural ship is not rebuilt on the playable thread. Live NPC/enemy ships no longer have that
procedural ship: they are the same empty ownership slot as the player. The player was exempted;
everyone else was settled as `procedural-settled` with **zero drawables**. Mid-fight spawns and
any ship the sector prewarm did not publish therefore stayed invisible.

Empty `authoredAdmissionSubstrate` roots must compose in flight. A real procedural substrate may
still be gated.

**Owning path:** `src/render/partsLibrary.js` (`WHOLE_SHIP_FILE_BY_HOSTILE_ID`,
`mayComposeAuthoredShipLive`, `settleAuthoredShipToProceduralFallback`) and
`src/render/visualOverrides.js` (`directAuthoredMount`). Proof:
`test/fleet-npc-wholeship-routing.test.mjs`, `test/flight-compose-gate.test.mjs`.

### Cause C — the opening mesh defer never released (fixed 2026-08-28, live-confirmed on seed 47)
Even with A and B fixed, whole sessions had ships at **R0_GLASS with no `entity.mesh` at all**:
they sat in the renderer's mesh build queue that never drained. Chain: the opening submission
validation does a strict GPU-resource count match (programs/geometries/textures) between census
and first draw; one benign late geometry admission is classed as unexplained and forces
`ok: false`; the after-paint latch then skipped
`releaseOpeningMeshDefer` **on purpose** ("retain this delta as evidence"). `state.render`
kept `deferNoncriticalMeshStreaming: true` for the whole session, `serviceRenderMeshResidency`
returned `deferred` every frame, and every ship spawned or promoted after the first picture
stayed invisible — while `check:assets:live` style checks still passed because they force
upgrades manually. Read the three flags live to confirm this shape:
`deferNoncriticalMeshStreaming`, `openingSubmissionValidation.ok`, `firstPlayableFrameAt`.

Fix: the paint latch releases the defer unconditionally (`applyFirstPlayablePaintRelease`); the
validation failure stays on `state.render` as evidence only. A `prepareFrame` failsafe releases
the hold after 15 s if the paint callback never fires. Lock: `test/opening-mesh-defer.test.mjs`
(wired into `check:baseline` as `opening-mesh-defer`). Do not re-tighten the latch to gate on
`validation.ok` again — a startup diagnostic may never park flight streaming.

---

## 14. Background rocks blip out and come back in a new arrangement (fixed 2026-09-08)

**Symptom:** While piloting, the suspended background rock / debris field vanishes for a frame and
reappears somewhere else. It is not tied to turn direction. Speeding up, slowing down, or any
camera pullback can do it. A related older shape was a curved empty-sky line at high zoom-out
where chips popped along the wrap-cell edge.

**Cause:** `parallaxLayers` wraps every chip into one `tile × tile` cell. The mid band used to
author a 560 WU cell sized for the parked 144 WU chase view. Ordinary speed-zoom
(`144 × 1.35 ≈ 194`) already needs ~710 WU, so the first 1.2× grow step fired on every cruise.
Growing the cell scaled every authored center (`base * tile / authoredTile`) and changed the wrap
period, so the whole belt teleported. Slowing down stepped the tile back and teleported it again.
The wrap shader's edge-shrink made the old layout wink out first.

**Fix:** size each band's wrap cell for `CAMERA_ZOOM_MAX` (720) at construction and never change
it. Chip centers are spawned in that frozen cell; the shader wraps them in place and does not
rescale. Edge-shrink still hides the off-screen seam. Lock: `npm run check:parallax`
(`test/parallax-wrap-density.test.mjs` + `scripts/check-parallax-layers.mjs`
`checkWrapCellFrozenAcrossZoom`). Do not re-introduce runtime tile stepping or
`uParallaxAuthoredTile` scaling.

## 15. "The ship is a box and then it's a ship" / "asteroids on screen blip out and back" (fixed 2026-09-29)

**Symptom:** A ship on the glass shows as a flat-shaded silhouette (or, before its record lands, a
translucent flat diamond), becomes the real ship, then visibly changes body again a moment later.
Rocks the player is looking at vanish for a few presents and return — most often the rock just
shot, rammed or mined, or every rock of one kind at once. Rocks at the frame edge pop while the
camera lifts over a station.

**Causes (four, all in `src/render/`):**
1. *Whole-ship separate-file LOD swap.* `installWholeShipLodFamilyController` let the per-frame
   selector (`src/render/lod.js`: lod0→lod1 below 95 px projected radius) demote every non-player ship the
   frame after its full body committed — at the default zoom (144) a 14 WU hull projects ~90 px,
   so LOD1 was the *normal* state and every ship decoded, composed, compiled and swapped a second
   GLB on screen. **Fix:** `WHOLE_SHIP_LOD_RUNTIME_DEMOTION = false` (`src/render/wholeShipLodPolicy.js`);
   the live controller routes through `resolveLiveWholeShipLodTransition` ('load' → 'keep') and
   prewarm decodes LOD0 (`selectPrewarmLodLevel`) because admission always builds LOD0. In-file
   LOD toggles and HLOD greeble hiding still shave detail when zoomed out; they load nothing.
2. *Dormant rock promotion.* A field row built mid-flight got `geometryPending = true`
   (renderer `_drainMeshBuildQueue`) but unbound rows were never handed to the live geometry
   admission lane (only the bound-roots loop enqueued). Promotion (`promoteAsteroidFieldRock`)
   bound it, and `shouldSubmitEntityMesh` hid it until the lane finally ran. **Fix:** held live
   builds enqueue at build time, bound or not.
3. *Pool chunk growth.* `asteroidInstancePool.ensureCapacity` disposed the drawing InstancedMesh
   and published a replacement that sat hidden behind the pipeline-admission latch (bloom's
   unready-drawable hide) — every rock of that kind blanked together. **Fix:** the outgoing
   batch stays as `bucket.retiring` and keeps drawing its last matrices until the replacement's
   `pipelinesPending` clears (`settleRetiringBucketMesh`).
4. *Glide dolly blind spot.* `src/render/cameraGlide.js` scales the camera offset by `clearanceScale`, but
   `_entityViewCullBounds` read the composition zoom, so the readable glass, the submit cull box
   and the residency discs under-covered the frame by that factor. **Fix:** `zoom × clearanceScale`.

Also: steady flight's serial admission lane (concurrency 1) let one station/place job hold every
ship behind it for minutes (ledger D48, the 82 MB trade hub). `steadyFlightShipCanPassBusyPlace`
now lets one on-glass/combatant ship ride beside one non-ship job (never two ship composes).

**Locks:** `test/whole-ship-lod-policy.test.mjs` (live transition never 'load'),
`test/perf-submit-lod-archetype.test.mjs` (prewarm = LOD0), `test/asteroid-pool-admission.test.mjs`
(growth bridge). Measure with `node scripts/probe-frame-solid.mjs` on a QUIET host — another
lane's SwiftShader `capture-ui-matrix` run pins the CPU for hours and every browser boot then
times out (the probe cannot tell that from a product defect).

**Probe trap:** `render._cameraClearanceAt.roofAt(x, z)` takes RENDER-LOCAL coordinates (the
chase-camera frame membrane re-origins the scene); `scripts/probe-camera-clearance.mjs` used to
pass sim positions and reported "no roof" for a station that was right there. Cross
`render._frameMembrane.toLocal` first.

## 15A. Vercel production build fails on "content hash does not match the shipping manifest"

**Symptom:** every push's Vercel deployment errors ~3 minutes in; the log ends with
`[bundle] FAILED: assets/ships/release/render-packages/<key>/render-package.json content hash does
not match the shipping manifest` (or a provenance/runtime-table variant).

**Root cause (seen 2026-10-19, two commits at once):** a commit re-authored release GLBs and/or
`assets/ships/render-packages/pilots.json` but skipped the package recompile or the manifest regeneration, so the generated
`src/render/assetIndex.json` still pinned the OLD package hashes. The bundle's
fail-closed manifest gate (`scripts/lib/releasePackaging.mjs`, `renderPackageSourceOmissions`)
then refuses to ship. It is the release layer working as designed — the *commit* was incomplete,
not the check.

**The wrong places to look first:** `vercel.json`, `npm ci`, esbuild — install and bundling are
not where this dies; it dies at the copy/manifest stage after esbuild succeeds.

**Fix protocol** (full detail: [`docs/VERCEL_DEPLOYMENT.md`](./VERCEL_DEPLOYMENT.md)):

1. `npm run check:release-manifest-pins` — names every stale pilot in seconds.
2. Recompile the package and regenerate the manifest in the **same commit**
   (`assets/ships/AGENTS.md` step 4):
   `node scripts/refresh-render-package-pilots.mjs --only=<key>` then
   `node scripts/build-render-package-pilots.mjs --only=<key>`.
3. If a stale lane left correct recompiles dirty in the tree, adopt them (NOW rules) — but commit
   package + manifest together.
4. **Dirty-tree trap:** the manifest must pin COMMITTED packages, not disk. A manifest regenerated
   against uncommitted foreign recompiles breaks the build for every pilot pinned early.

**Also note:** git pushes no longer trigger Vercel builds (deploy policy, 2026-10-19) — deploys
are manual (`vercel build --prod && vercel deploy --prebuilt --prod`).

## 16. Startup could not finish (Unexpected token …) — a source file cannot parse

**Symptom:** the boot screen stalls at 1.0%, reloads once on its own, then shows
`Startup could not finish` with `(Unexpected token 'X')` in the detail line.

**Root cause (seen twice on 2026-10-20):** the game boots the raw ES-module graph, so ONE
malformed `src/` file fails the boot entry's dynamic import of the main module and bricks the whole launch.
Both times an agent lane wrote a truncated editing-tool preview into a file tail —
`src/render/vfx.js` ended with the literal line `... [truncated for diff preview]` and ~6,900
lines gone. The browser's `SyntaxError` names the token, never the file — that is what makes
it look cryptic, not the failure itself.

**Fix protocol:**

1. `npm run check:src-syntax` — V8-parses every `src/` module and names each file that fails
   (the gap: `check-src-reachability` regex-scans imports but never parses, so this damage
   passed every gate). Also runs first inside `check:contracts`.
2. When the diff is pure corruption (tail chopped, marker/preview text pasted in), restore the
   file's committed state — `git show HEAD:<path> > <path>` — but check `git diff` first: keep
   real work, cut only the artifact.
3. The dead-end screen now re-parses the warmed modules itself and shows the culprit file
   (`findBrokenModules` in `src/ui/bootStartupFailure.js`); the console lists every offender.

**The wrong places to look first:** saved games, localStorage, the importmap, vendor files —
boot failures of this shape are almost always an in-tree source edit. A `SyntaxError` reaching
the overlay means a file under `src/`; only `TypeError` (fetch/resolution) points at the server
or a missing asset.

## 17. Dozens of console windows titled `cursor-agent` / `codex` / `claude` pop up on the owner's desktop

**Symptom:** every time a lane launches a terminal agent from Git Bash, a new visible console
window appears on the desktop.

**Cause:** MSYS timeout.exe (and `start`, or invoking a cmd/bat shim directly) starting a
native Windows console app makes Windows allocate a **new visible console** per launch. The shim
chain (batch -> powershell -> node.exe index.js) is the window; the agent binary itself never
opens one.

**Fix protocol:** never launch a terminal agent with bash `timeout`/`start` or a raw cmd shim on
Windows. Use `node scripts/agent-run.mjs --log <log> --timeout <seconds> [--stdin <file>] --
<command> <args>` — it resolves the shim to its real binary (cursor-agent's newest
versioned node.exe + index.js; npm shim entries for codex/opencode/claude; exe directly)
and spawns it with `shell:false, windowsHide:true`, kills the whole tree on timeout (exit 124),
and writes `[agent-run]` marker lines to the log. See `test/agent-run.test.mjs`.


## 18. The game-lock queue stalls while the lock is free

**Symptom:** `node scripts/fleet/game-lock.mjs status` says the lock is free, yet several launches sit
queued for tens of minutes. There is no active capture and no owner session.

**Root cause (seen 2026-12-01):** Windows reuses process IDs quickly. A dead waiter left a ticket in
the fleet game-queue folder; an unrelated Node process then received the same pid, so the queue
judged the dead ticket live by pid alone and every later ticket waited behind it. The observed stall
was 29 minutes with the lock free.

**Fix protocol:** judge a queue ticket by its heartbeat, not by pid alone. A live waiter rewrites its
JSON ticket with a fresh `beat` on every poll; `TICKET_BEAT_STALE_MS` in `scripts/fleet/game-lock.mjs`
is the maximum age. If a ticket's heartbeat is older than that, it is dead even when its pid now
belongs to another process. Do not manually delete tickets as the first move: confirm the beat and
pid start time, or an unrelated reused pid will mislead you too.

## 19. An attacked ship vanishes when an effect attaches

**Symptom:** a ship that is already visible disappears at the moment a muzzle flash, status effect,
shield, telegraph, or hit-flash appears, then reappears when that effect is ready.

**Root cause:** `src/render/residencyManager.js` can refuse a draw whose geometry, texture, or
pipeline is not resident. The old failure mode hid the whole ship root when a newly attached child
was unready: the parent had already been presented, but one cold effect made the entire root blink.
The ledger counters for this class are `visibleUnready`, `presentedRefusedDraws`, and
`visibleUnreadyDraws`.

**Fix protocol:** a body that has been presented is never hidden again because something new on it is
unready. Admit the presented parent and hold only the never-presented child; warm effects through the
normal admission path so they are resident before first use. Keep the old whole-root rule only for a
body that has never been presented. Do not debug this as an AI despawn, a lifetime sweep, or a camera
culling bug until the residency episode ledger has ruled those out.

## 20. The HUD italic looks slightly wrong

**Symptom:** the speed figure looks slanted, but unevenly so: digits shear, spacing feels unstable,
or the text looks stale rather than intentionally designed.

**Root cause (owner report 2026-12-01):** no italic font file ships for that numeral face. Setting
`font-style: italic` made the browser synthesize oblique text by shearing the upright font. That is
not a designed italic cut, and it does not control the figure as one piece.

**Fix protocol:** check whether the exact font family has a real italic/oblique file before using
`font-style: italic`. For the speed readout, `src/ui/orrery/visorInstruments.js` sets the upright
Archivo numeral with tabular lining digits and applies one controlled `skewX(-8deg)` transform to the
whole figure. That keeps the three-digit seat stable while every digit leans by the same amount. Do
not tune individual digit spacing to compensate for browser shear.

## 21. A browser capture dies only on reload

**Symptom:** the first page load succeeds, then a capture or probe dies when `page.reload()` runs.
The browser did not obviously run out of memory, and other processes still look healthy.

**Root cause (measured 2026-12-01):** the Windows game lock wraps browser/game commands in a kernel
job with a commit limit. When the cap was calculated only from commit headroom at launch, it ignored
the system-managed pagefile's ability to grow. One capture's reload needed 4,425 MiB and hit the job
cap even though the host could have expanded the pagefile.

**Fix protocol:** read `[game-lock] Windows job commit limit` and `Windows job peak commit` in the
run output before blaming Playwright or the page. `scripts/fleet/game-lock-win.cs` now counts
only commit that is already backed (the laptop's page file is fixed), keeps `CommitReserveMiB` and
`PhysicalReserveMiB` in reserve, and holds back what running jobs are still owed (`LeaveRoomToGrow`).
A caller can request a tighter bound with `SF_LOCK_MAX_COMMIT_MIB`, but raising the cap is
not permission to run two browser/game instances at once.

## 22. Windows commit charge grows with no matching working set

**Symptom:** Task Manager or a probe shows total commit rising by many GiB while resident memory does
not rise by the same amount. It looks like a leak, but the machine still has headroom.

**Root cause (measured 2026-12-01):** commit is a promise of backing store, not necessarily resident
physical memory. A 10 GiB commit-only allocation made the system-managed pagefile grow from about
41 GiB to 50 GiB while roughly 1 GiB of headroom was preserved. Windows was extending backing store
on demand; the counter movement itself was not proof of leaked heap or GPU memory.

**Fix protocol:** separate three numbers before diagnosing: process working set, process private
commit, and system commit limit/pagefile size. Treat pagefile growth caused by commit-only allocation
as capacity management, not as a leak signature. For game-lock runs, the kernel job's peak commit is
the relevant bounded measurement; host paging behavior belongs to `scripts/fleet/game-lock-win.cs`, not to the
renderer.

## 23. Phone web build loops back to the menu on a return visit

**Symptom:** on iPhone the Vercel build reaches the menu, then going into the game reloads back to it.
The first visit can work; the second fails; the third can work again.

**Root cause (reproduced 2026-12-15):** a cached worker script is revalidated, Vercel answers `304`
without `Cross-Origin-Embedder-Policy`, and Safari refuses to start the worker. The simulation and
asset workers never start, so the game recovers by reloading to the menu. Android Chrome and a
local server do not show it.

**Fix in place:** every spawn uses `freshWorkerUrl()` (`src/core/runtimeWorkerUrls.js`), worker
scripts are `no-store` in `vercel.json`, `test/worker-spawn-address.test.mjs` fails on an unwrapped
spawn, and `scripts/check-deployed-workers.mjs <url>` checks a live deployment for returning visitors.

---

*Found a bug that took multiple prompts to diagnose? Add a section here so the next agent doesn't repeat the hunt. Verify claims against the working tree (`git diff`) before writing them — HEAD drifts behind.*
