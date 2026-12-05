# Session recovery — 2026-12-05

Recovered from the two game-related Claude Code transcripts, excluding the separate storage-clearing session:

- `e4f226d9-5a00-4f1c-b6fe-143b669f7d61` — the long director / game-development session.
- `4b84e707-93f1-4f6e-9cc6-ed1706c7175d` — the frontend improvement session.

Both hit the weekly Claude usage limit at about 15:21 UTC on 2026-12-05. This file is the recovered work list, not a new planning system.

## 1. Director session: what it was doing when it died

The owner's current instructions in the final hours were:

- Wrap the game into one good checkpoint.
- Merge or close the open problem PRs.
- Land real player-visible changes, not more measurement busywork.
- Use the remaining usage on the highest-value work first, then polish.
- Keep the website deployment up to date and working well on mobile and desktop.

At the cutoff it was juggling these active pieces of work.

### A. Website release and mobile boot

Immediate intent:

1. Finish website release 1, put it on a test address, try it with the iPhone browser engine and desktop, then promote it live.
2. Build a second release after 13:30 containing the reviewed iPhone fixes. Release 2 was to go live only if the iPhone-engine check positively passed.
3. Verify the live site on desktop and phone. The real phone was still the final test.

Already done before cutoff:

- iPhone isolation/header work and the phone gate were fixed.
- Five iPhone boot fixes were built, reviewed and published to local/published master:
  - boot movie holds its poster when autoplay is refused;
  - sound unlocks on the first tap;
  - float textures do not request filtering WebKit cannot do;
  - release identity data is fetched lazily rather than just for a tooltip;
  - boot downloads run in parallel.
- A Swarm launch crash on slow devices was fixed: one asteroid finishing in a second form mid-load no longer makes the opening fail with “loading interrupted”.
- A release-build blocker was fixed once for stale landing-skid package fingerprints.

Still open at cutoff:

- Release build 8 had failed because the disk filled. Build 9 was restarted with more time and was being watched.
- `release-two.mjs` was still running as a detached process.
- Lane 2 reported that current master again failed the retail build because whole-ship package fingerprints had drifted. A Fable agent was launched to repin the affected ship packages, but it died immediately on the same usage limit. This is a release blocker.
- Expected affected ships named in the instructions: `kilnback`, `kilnback_lod2`, `leviathan_production_v1` plus LODs, `mothlight_lod2`, `mule_fulfillment_hauler`, `mule_pitborn_junk`, `mule_production_v1_lod1`; also check the Apron Shuttle commit.

### B. First-hour feel finishing workflow

Workflow: `first-hour-finish-wf_118f27f5-374.js`. It was killed when the session hit the limit. Its builders had isolated copies under `build/.fh-*`; an earlier version of some work was also written directly into the shared working tree behind `feelKey(...)` switches.

Landing shape required by the workflow:

- Each change becomes the only behaviour.
- Remove the relevant keys from `src/core/feelKeys.js`.
- Rewrite tests that pin the old rule.
- Simulation changes may move replays, but only for the intended rule; the lander re-records exactly those expected files.
- No game boots, no capture campaigns.

Groups and exact design calls:

1. **Bowling kills** (`build/.fh-bowling`)
   - A hull whipped on the Line into another hull hits the way a thrown rock does.
   - Use the one terrain crumple law, not a multiplier.
   - The swung hull survives to hit the next hull.
   - When the player supplied the throw, kills count as the player's room kill and use the existing 2.5x room-kill credit.
   - Files mentioned: `src/systems/collisionConsequences.js`, `src/systems/combat.js`, `src/combat/impulseKernel.js`, `src/systems/survivalRewards.js`, `src/testing/bots/runner.js`, `test/thrown-hull-bowls-hull.test.mjs`.

2. **Foundry press trap and press sound** (`build/.fh-press`)
   - The start press trips when a hostile or player-thrown body enters its bed at 30 WU/s or more.
   - Timing: 0.35 s tell, then 0.6 s surge.
   - It never trips on the pilot.
   - A crushed hostile counts as the player's room kill if the player threw or whipped something into the bed within the last 3 s; otherwise it is the arena's kill.
   - Receipt/cause label should read “Pressed” if a kill-cause table exists.
   - Audio: hiss on the tell, clang and low thump on the drop. The sim emits events; `src/audio/audioSystem.js` owns sound.
   - Include the smallest render change needed for the tell to be visible in the press animation/render path.
   - Files mentioned: `src/data/foundryArenaPlan.js`, `src/systems/survivalArena.js`, `src/data/foundryMachineCycle.js`, `src/data/arenaModuleLibrary.js`, `src/systems/foundryGate.js`, `src/audio/audioSystem.js`, `test/foundry-press-trap.test.mjs`, `test/foundry-press-audio.test.mjs`, possibly the press render file.

3. **Boss rout, Maw credit, Run Over boss line** (`build/.fh-boss`)
   - When a Swarm boss dies, owed arrivals cancel and the boss pack flees/scatters; the round clears within seconds.
   - This must include Circuit boss rounds; an earlier guard accidentally disabled the rout for every Circuit round.
   - The Iron Maw pays full credit for what the player fed it, 0.35 for what was shot in, and 0.12 for drift.
   - Dying to a boss shows how much hull it had left; Kiln says “One more bite” when it was at 25% or less.
   - Files mentioned: `src/systems/survivalWave.js`, `test/survival-wave-boss-rout.test.mjs`, `src/systems/capitalBossEncounters.js`, `test/rc-02-iron-maw-boss-score.test.mjs`, the Run Over screen and Kiln line source.
   - Note: lane PR #1291 also edits `survivalWave.js`.

4. **Adventure opening copy and warm** (`build/.fh-adventure`)
   - The Wasp hull is warm before the first haul so it never pops in.
   - The guide never tells a new pilot to shoot the lawful customs cutter.
   - First-haul hint becomes one short line: “Latch a raider or a loose rock. Whip it into the pack.” Its receipt must tell the truth.
   - The first Helios job gets a one-line title and its time limit gets a unit.
   - Device-neutral wording only.
   - Files mentioned: `src/render/contentManifest.js`, `src/systems/onboarding.js`, `src/systems/barkDirector.js`, `test/fight-06-counter-hint.test.mjs`, `src/data/encounters/587-first-haul-ambush.js`, first-haul tests.
   - Avoid lane-PR-owned files: `src/ai/engagementAuthority.js`, `src/systems/encounterDirector.js`, firstHaul window files.

### C. Seven craft-checklist fixes

Workflow: `checklist-rows-fable-wf_d121ff1f-04b.js`; launched at 15:00 UTC and killed by the limit. Copies are under `build/.cl-*`.

1. **Telegraph** (`build/.cl-telegraph`)
   - One tell clock.
   - Delete counterplay's separate `TELEGRAPH_TICKS`.
   - Every counterplay policy reads the doctrine tell clock, including the Swarm floor helper.
   - Enemy answers wind up for at least the game's 0.6 s readability floor instead of 0.5 s.
   - Extend the readable-attacks test across each counterplay doctrine.
   - Files: `src/ai/counterplay/catalog.js`, `src/ai/combatDoctrine.js`, readable-attacks tests.

2. **Pad** (`build/.cl-pad`)
   - Replace per-axis deadzones with scaled radial dead zones on both sticks.
   - Inner zone reads 0; scale to full before outer zone 0.05; preserve direction.
   - Rumble answers only its own haptics setting and gamepad kill switch, not Screen Shake.
   - Android phones use `navigator.vibrate` where available, at most one pulse per 80 ms, scaled by haptics.
   - Files: `src/systems/gamepad.js`, `src/mobile/bridge.js`, tests.

3. **Audio** (`build/.cl-audio`)
   - One rate owner per voice: `baseRate`; only `_applyLoopPosition` writes final playback rate.
   - `_syncRemoteEngines` updates only base rate, making Doppler continuous.
   - Random containers for repeated cues use shuffle-no-repeat and per-play pitch/volume variation.
   - `pickRate` must not mistake take rotation rate for authored rate.
   - Files: `src/audio/*`.

4. **Tonemap** (`build/.cl-tonemap`)
   - Khronos PBR Neutral / `THREE.NeutralToneMapping` is the one tone curve wherever the world or a hull is drawn.
   - Change the three ACES sites in `src/render/renderer.js` near the originally named lines, plus `src/ui/orrery/pipSpannerPreview.js` and `src/ui/shipPreviewMount.js`.
   - Touch nothing else in `renderer.js`.
   - Check a shipworks/hangar preview shot visually.

5. **Chevron** (`build/.cl-chevron`)
   - The objective edge chevron must be provably on screen.
   - Rewrite unit pins to the current metre rule, move fixture to the happy-dom HUD harness, and fix `src/ui/hud.js` if it does not mount with the HUD.
   - Read lane PR #1297 to avoid conflict.

6. **Retry** (`build/.cl-retry`)
   - Every Swarm debrief has one “Run it again - same seed” control owned by one function.
   - Applies to ordinary, daily, ghost and weekly runs.
   - Daily keeps its board date across midnight; ghost re-arms same ghost; weekly keeps seed.
   - Reachable by keyboard, Enter/R, controller north button and touch.
   - Test each run kind getting the same seed and mode back; shoot debrief screen.

7. **Brightness** (`build/.cl-brightness`)
   - Add `settings.video.brightness`, default 1, range 0.6–1.6, step 0.05.
   - Slider labelled “Brightness” on the Video tab.
   - It multiplies each sector's authored exposure and applies live; old saves load as 1.
   - Test multiply, clamp, migration; shoot Video tab.

### D. Cloud-lane PR review/fix/landing

Workflows `lane-pr-fix-and-land` and `lane-pr-fix-and-land-2` were killed. At cutoff there were 13–18 open lane PRs. The final owner-visible intent was to review every one, apply small corrections on their branches without touching the shared tree, then merge the good ones or close duplicates.

Open PRs observed after cutoff:

- #1306 Unify impact squash ownership
- #1305 Unify player aim assist ownership
- #1304 One teaching lane for both doors
- #1303 Prove the Foundry hall light lands shipped on every cold launch
- #1302 Ratchet the simulation off the title's main thread
- #1301 Preload the boot-critical chunks in the retail bundle
- #1300 Stick the touch guide Ready to the foot of the scrolling dialog
- #1298 Cut pre-title simulation helper evaluation
- #1297 Pin the round brief card never hiding a left-edge attacker chevron
- #1296 Hand the sim worker the census bytes the main thread already downloaded
- #1295 Keep the first haul to one fight
- #1294 Step the berth chip right of the top-left column
- #1293 Keep Swarm latch instruction to one voice
- #1291 Pull trapped Swarm stragglers into the fight
- #1290 One fight on the first haul: fire authority honors the window
- #1289 Name the route recovery when a fight lets the lane go

Known notes from the session:

- #1290 and #1295 are duplicate versions of “first haul is one fight”; keep the better one and close the other.
- #1291 edits `src/systems/survivalWave.js`, so it interacts with boss-rout work.
- #1297 is related to the objective/attacker chevron work.
- Lane 1 had been told to stop polishing startup speed and move to aim help, impact squash, glow, then a play-through to the Iron Maw.
- Lane 2 was testing the iPhone boot and was redirected back to its own job: proving the Foundry lighting always lands.
- Lane instructions were changed so neither lane may take the other lane's jobs.

### E. Game-craft vocabulary checklist

The owner pasted a large game-development vocabulary list and asked that it become a practical checklist. The director launched `craft-vocabulary-checklist-wf_985328a4-b45.js`:

- 19 groups, about 300 terms.
- Each term judged as done right / weak / missing / not for this game.
- A second adversarial reviewer had to challenge every verdict.
- Gaps were to be matched against the rebuild plan and written into the plan of record as jobs.

At the cutoff this workflow had been killed. Around 14:30 the session said 18 of 30 judging steps were done. No final checklist landed.

### F. Asset pass

The asset-pass workflow `asset-pass-finish-wf_aa8232e6-964.js` failed immediately with a workflow bug:

`TypeError: (a.slot + a.package).localeCompare is not a function`.

Intent:

- Finish the 422-render-package asset review pass.
- Check texture/material consistency and performance-relevant asset waste without hurting quality.
- Use the handoff at `design/program/fleet/graphics-asset-review/HANDOFF-ASSET-PASS-2026-12-04.md`.
- The shared working tree contains many modified GLBs and render-package inputs/manifests that likely belong to this in-flight asset pass.

### G. Lean engine/backend rebuild

The director's longer-running intent was the stable, performant backend: no hitches, no pop-in, one clock, one render table, one entity store, bulk physics, batched rendering, one readiness owner. The plan of record is `design/program/engine/TARGET.md` plus `PRIORITIES.md` rows E1–E3 and `REBUILD.md`.

Active or incomplete items named in the final day:

- E1 lean gameplay frame: sim-to-render table, instance layer for every dynamic body, static room merge, 4-light pool, change-only HUD, pooled effects.
- E2 lean sim step: staggered AI over one perception grid; scans become queries.
- E3 lean physics: Rapier bulk I/O, collider diet, core-owned transforms, owned sleep.
- Bullets were partially moved out of Rapier (`c807c30c8c8`), but transform-table and sweep-candidate work remained incomplete.
- Shared transform columns existed in the crowd core after `81d5479898b`, but integration remained.
- AI motor cost and fields/flight cost agents had been launched; their results need review/integration.
- One-clock work landed partly (`dd2996360cd`) but its inventory gate still had stale debt rows and `presentationSimClock.js` remained as a shim because `src/render/vfx.js` still imported it.
- Foundry room LODs improved 488k to 316k static triangles but missed the ≤200k target.
- `world-stills` existed but determinism/runtime targets were not met.
- Pop-in/readiness work remained a major owner priority.

These are larger than the immediate checkpoint, but they remain explicit intentions.

### H. Older still-relevant directions from the same session

- Nothing may die or pay without a player cause.
- The Line must latch what the pilot means.
- Swarm must stop being infinitely chaotic.
- VFX must not run on separate clocks or inchworm/blip while bodies freeze.
- The game must stop looking blurry and cheap relative to its own art direction.
- No runtime adaptive quality whipsaw; make the chosen preset run correctly.
- Bounded places commit to gravity; open space remains space.
- The Foundry must be a real enclosed level, not a small platform dropping into space.
- The first hour must feel professional; Swarm is the fast hook and Adventure must open cleanly.
- Avoid capture/measurement loops; build structural replacements and judge by focused checks plus real play.

## 2. Frontend session: what it was doing when it died

Original owner request: “Do a frontend improvement pass across all frontend screens.”

Already completed and pushed before cutoff:

- Menu titles moved onto one scale.
- Controls read as controls across Range, Settings, Jobs, My Ship and the phone flight deck.
- Pilot Tree, Research and Achievements were adapted to sideways phones and short laptop windows.
- Achievement counts line up under their labels.
- Flight HUD sizing became responsive to HUD scale and UI scale, growing from the correct corners while avoiding the radar/instruments collision.
- Settings preview matches the flight HUD sizing.
- Dropdown long choices now end in “…” inside the box while the down arrow stays visible; opened lists still show full choices.
- Phone Contracts foot tabs were tapped through with no errors.
- Large-text settings pictures at small sizes/phones were checked.
- Local and shared master were merged and pushed; the session's own copy matched the shared copy.

At the exact cutoff:

- It was independently reviewing this session's changes.
- Pause menu page test passed cleanly.
- The arrival/station dispatch test still failed with: `the real board has viable dispatch alternatives`.
- It had just started investigating why when the usage limit hit.
- It had already determined several other failures were pre-existing or caused by other agents' unsaved edits, not by its own settings work:
  - graphics presets and language restore were not touched by this session;
  - some controls tests involved other agents' unsaved input edits.
- It checked all 20 dropdowns across all five tabs after picks, presets and a language switch; they kept the right words.

Outstanding frontend intentions:

1. Finish the independent review of the frontend pass.
2. Determine whether the station dispatch failure is caused by this session, another agent's unsaved work, or a stale test; fix the real cause.
3. Re-run the pause menu and station dispatch tests after the fix.
4. Audit earlier stop-hook complaints and confirm whether they are truly fixed or still open:
   - pass initially covered only a subset of screens;
   - crowded star cores on phone and 960px Pilot Tree;
   - Market price row under the pinned tab bar;
   - text-size setting unfixed;
   - automated control walk timed out, so not every control on every screen was pressed.
5. Final cleanup of the session's own temporary captures/processes. The separate disk-cleanup session is explicitly excluded here.

Files the frontend session edited most often:

- `src/ui/orrery/mobileScreenLayouts.js`
- `src/ui/orrery/constellation.js`
- `src/ui/orrery/crestOrbit.js`
- `src/ui/orrery/constellationMedals.js`
- `src/ui/map/holoField.js`
- `src/ui/orrery/visorHudSkin.js`
- `src/ui/orrery/physics-raceLayouts.js`
- `src/ui/orrery/settingsLayouts.js`
- `src/ui/orrery/shipLayouts.js`
- `src/ui/orrery/constellationCssSource.js`
- `src/ui/orrery/tokens.js`
- `src/ui/orrery/settingsPreview.js`
- `src/systems/mobile/view.js`
- `src/ui/screens/pause.js`
- `src/ui/station/screens/market.js`
- `src/ui/accessibility.js`
- `src/ui/station/screens/shipworks.js`
- `styles/ui.css`
- `src/ui/textScaleOwner.js`
- `src/ui/hudLayout.js`
- `src/ui/views/settingsControls.js`

## 3. Immediate recovery order

1. Assess and protect the shared working tree: it contains uncommitted in-flight engine, gameplay, UI and asset work. Do not wipe it.
2. Restore or explain tracked deletions under `build/steam/`; they look unrelated to the game work and may be accidental cleanup damage.
3. Fix the current retail-build package fingerprint drift; this blocks every release.
4. Finish/validate the four first-hour groups and seven craft-checklist rows, using `.fh-*` and `.cl-*` plus the shared-tree reference diffs.
5. Review/merge/close the lane PRs, resolving duplicates and conflicts.
6. Finish the frontend session's station-dispatch investigation and independent review.
7. Get the website release through preview checks and production; then verify desktop/mobile.
8. Resume the asset pass after fixing the workflow bug or re-scoping it manually.
9. Continue the lean engine rebuild in the correct order, but do not let it block the immediate playable checkpoint.
10. Write the craft vocabulary checklist outcome into the plan only after the checklist itself is recovered or rerun.

## 4. Live recovery state for the new controller

- Worker A (first-hour feel groups) is Devin subagent `aef51e94`, working only in `build/.fh-*` and `build/.recovery-out/first-hour/`.
- Worker B (craft-checklist groups) is Devin subagent `a093c97f`, working only in `build/.cl-*` and `build/.recovery-out/checklist/`.
- The reviewer slot has not yet been filled; launch it after the workers produce output.
- The two earlier read-only log-analysis subagents failed because the `subagent_explore` profile had no API provider. A probe proved `subagent_general` works.
- Release build `rc-8621f33bf129` passed packaging, headers and player smoke. Its preview upload then failed with Vercel `Not authorized`; this is an authentication blocker, not a game-build failure.
- `release-two.mjs` was still waiting for release 1. `release-chain-8621f33bf129.log` is the release log of record.
- Open PRs after cutoff: #1289, #1290, #1291, #1293, #1294, #1295, #1296, #1297, #1298, #1300, #1301, #1302, #1303, #1304, #1305, #1306.
- `git diff --check` currently reports trailing whitespace in the uncommitted crowd-core and instance-layer changes; do not treat that as the only issue, but clean it before landing those files.
- `src/core/feelKeys.js` already has off-by-default keys for bowlingKills, pressTrap, mawCredit, bossRout, pressAudio, waspWarm and firstHaulCopy. Uncommitted shared-tree changes implement parts of those behind the keys.
- Local `node scripts/check-release-manifest-pins.mjs` fails 24/422 pilots, exactly matching the 24 uncommitted re-authored release GLBs: cockpit-slab, engine-industrial, engine-ion-small, engine-ion-twin, fin-crystalline, fin-delta, fin-radiator-grid, fin-stabilator, fin-swept-smuggler, fin-wedge, greeble-antennas, greeble-armor-plates, greeble-hatches, greeble-nav-lights, greeble-pipes, greeble-rcs, greeble-vents, hull-capital, hull-corvette, hull-fighter, hull-freighter, hull-frigate, hull-gunship, hull-interceptor. Correct route per assets/ships/AGENTS.md: refresh pilots and rebuild those packages, then regenerate `src/render/renderPackageManifest.js`, keeping the package + manifest + GLBs in one commit.
- The release build that passed smoke was for commit `8621f33bf129` before the newest ship-pin drift. Vercel deployment is blocked on authentication (`Not authorized`), not code.
- Pin-repair detail: the 24 stale release GLBs have no corresponding modified canonical source GLBs under `assets/ships/parts`; they appear to have been edited directly in release output. `refresh-render-package-pilots` refused because `release_manifest.json` was updated only for the three wholeship packages, not these 24. Before repinning, determine whether the direct release edits are intentional asset-pass output. Do not overwrite them by rebuilding from canonical sources without preserving their visual/material changes.
- The tracked `build/steam/` deletions were restored.
- Frontend failing check reproduced: `node --test test/al-station-1-arrival-4242.test.mjs test/ui-bench-arrival-reset.test.mjs` gives 17 pass / 2 fail. The failing leaf is `station purchases restore credits, cargo, mission dispatch options and exact labels`: before any purchase, `[data-adventure-option]` count is 0, so "the real board has viable dispatch alternatives" fails. Buttons are rendered by `src/ui/station/screens/contracts.js` around line 1026. This is the exact interrupted frontend-session failure.
- Post-crash controller action: restarted the cloud-lane watchdog and merged PR #1311 (render-manifest repin) as the urgent retail-build unblocker. Validate it on a clean copy before treating the release blocker as fixed.
- Post-crash integration: merged #1293 (one Swarm latch instruction), #1294 (berth chip clears top-left furniture), #1303 (Foundry shipped-light receipt), #1307 (portrait gate only over flight), #1309 (living boss meter never reads 0%), #1310 (market alerts wait for first dock), after #1311. Clean-copy pin validation passed 422/422 at the post-#1311 base. Remaining open PRs still need triage, especially stacked/duplicate branches.

## 5. Post-crash live controller state (16:45 UTC)

- Current worker A: `9c4941a9` (first-hour groups), worker B: `939adc02` (checklist groups), PR reviewer: `1073dad1`, dirty-tree assessor: `591ea36a`.
- Worker B has already marked `telegraph` and `pad` ready in `build/.recovery-out/checklist/report.json`; both are partial outputs, not yet integrated. Worker A is mid-`press` and has not finished any group yet.
- The controller fixed the interrupted frontend failure in `test/ui-bench-arrival-reset.test.mjs`: the dispatch-option assertion was stale because commit `b3de65f2209` deliberately removed duplicate “Dispatch this job” rows. The test now snapshots posted job rows instead. Verification was still running when noted.
- Asset rebuild `d6d3eb` is running on the 35 texture-budget rows from the interrupted asset pass; log `build/.asset-pass-rebuild.log`. It was at 25/35 hulls and had not yet reached parts/weapons. After it finishes: refresh pilots and rebuild/repin affected render packages, then run `node scripts/check-release-manifest-pins.mjs`.
- PRs merged post-crash: #1311, #1309, #1307, #1310, #1293, #1294, #1303. Do not remerge them. Current origin/master is after #1303 (`23369e3a811` or newer).
- Cloud-lane watchdog restarted as local pid recorded in `.devshots/codex/vm-lane-keepalive/lane-watchdog.pid`; lane2 was reprompted. Lane prompts remain in that folder.
- `build/.validate-main` is a clean export used to prove release pins 422/422 after #1311, but it is now behind the newer merges.
- Additional post-crash merges: #1305 (one aim-assist owner) and #1306 (one impact-squash owner). These were lane1's explicit AIM-1 and SQUASH-1 rows. Potential integration note: worker B's pad output also edits `test/fb-aim-pad-response.test.mjs`, so reconcile that test when landing pad.
- Asset-pass repair detail: the first package rebuild failed because stale `sharedKtx2Hashes` entries no longer exist after texture resizing. Following `docs/visual-assets/TEXTURE_GRAPHICS_HANDOFF.md`, the controller cleared that field for 30 of the 35 changed pilots in `assets/ships/render-packages/pilots.json`. Next correct sequence: compile those 35 with `--scoped-inputs`, run `promote-zero-popin-packages.mjs` to rederive sharing, compile the same keys again, then run the pin gate.
- Frontend follow-up: after fixing the stale dispatch assertion, the same bench test exposed a real small-viewport defect: at 700x461 the Resupply button exists in DOM but is inside `.sxb-crown` with computed `display:none`, so it cannot be clicked. This is likely a station layout regression from the frontend pass and still needs a real fix; do not hide it by weakening the test.
- A clean export of post-merge origin/master was being prepared as `build/.validate-main-current` for batch validation; if interrupted, recreate it with `git archive origin/master`.
- Asset pin gate now passes in the shared tree: `release-manifest-pins: 422 pilots consistent with on-disk release assets` after clearing/re-deriving shared texture hashes and two scoped package compiles. This is complete but uncommitted.
- Worker B progress at 16:52 UTC: ready groups are telegraph, pad, audio, tonemap, retry and brightness. Chevron remains incomplete. Outputs are in `build/.recovery-out/checklist/`; they are not integrated. Beware conflicts: tonemap/brightness overlap later lane render/settings work; pad's test overlaps merged #1305; audio overlaps worker A's press group in `src/audio/audioSystem.js`.

## 6. Controller state at 16:55 UTC — read before continuing

### Completed since crash
- PR reviewer `1073dad1` finished. Machine report: `build/.recovery-out/review/pr-triage.json`.
- Merged #1305 and #1306. Important: #1306 was merged before the reviewer warned it has two real bugs. Do not revert; fix forward. Bugs: contact tier never accepted by `record()` because only solid/crushing map to compression; and reused mutable `ship:contactSquash` payload can be overwritten before deferred presentation delivery. Add tests and fix in the shared tree after merging origin.
- Asset pass is complete and uncommitted: 35 release GLBs rebuilt smaller; shared texture hashes cleared/re-derived; scoped render packages compiled twice; `node scripts/check-release-manifest-pins.mjs` passes 422/422 in the shared tree. Do not rerun blindly; inspect diff and commit as a coherent asset slice after merging origin.
- Telegraph worker-B output has been copied into the shared tree and `node --test test/cw-tells-readable-attacks.test.mjs` passes 14/14. Behaviour-lock check was running; because this intentionally changes sim timing, re-record moved replays if the only movement is the intended 0.6s tell floor.
- Worker A press group is ready in `build/.recovery-out/first-hour/press`, not integrated. It touches `src/audio/audioSystem.js`, `src/render/renderer.js`, `src/render/arenaSets/foundrySet.js`, `src/ui/killFeed.js`, core/data/system files and tests. Behaviour lock intentionally moves Swarm/boss replays from tick 200; lander must review and re-record moved replays. Worker A is still working bowling/boss/adventure.
- Worker B ready groups: telegraph (already integrated), pad, audio, tonemap, retry, brightness. Chevron still incomplete. Outputs under `build/.recovery-out/checklist/`. Integrate carefully against newer merges; do not overwrite #1305's input/aim-assist work or #1303's Foundry bake proof.
- Dirty-tree assessor `591ea36a` still running. Workers `9c4941a9` and `939adc02` still running.

### PR triage — use this order
1. #1289 tiny route recovery copy fix.
2. #1295 better first-haul-one-fight implementation.
3. #1297 test-only chevron pin.
4. #1312 Swarm final-cohort HUD truth fix.
5. #1304 one teaching lane.
6. #1308 bloom owner.
7. #1296 census handoff.
8. #1302 boot-diet ratchet only after clean retail build.
9. #1300 after correcting generated mobile CSS sidecar.
10. #1301 only after #1302 and same sidecar correction; benefit unproven.
Close #1290 after #1289 as duplicate of #1295. Close #1298 as superseded/too broad. Hold #1291 until Worker A survivalWave boss-rout is integrated. #1300/#1301 both need `styles/mobile.generated.css` regenerated from `src/systems/mobile/mobileCssSource.js`; they currently only patch the source fallback.

### Merge-upstream state
- Local HEAD is still `f52fe06b030`; origin/master after controller merges is `e6d6a6e30f8` or newer.
- Intersection between dirty files and upstream-changed files was only `src/render/renderPackageManifest.js` and `src/ui/floatingText.js` at that moment. `renderPackageManifest` overlap is expected asset-pin work; regenerate/preserve correct local pins. `floatingText` overlap is #1310 vs local dirty foreign/first-hour work and needs manual reconciliation.
- `git merge origin/master` is required before final integration/commit. Do not reset dirty work.
- Behaviour-lock command `fef78a` may still be running; check it before re-recording.

### Open defect
- `test/ui-bench-arrival-reset.test.mjs` stale dispatch assertion was fixed correctly, but the next assertion exposed a real layout defect: at 700x461 Resupply exists but `.sxb-crown` computes `display:none`, so the control cannot be clicked. This is not fixed. Do not weaken the test; fix station layout.
- Worker B `939adc02` completed all seven checklist groups. Chevron is now ready too: `src/ui/hud.js` mounts objective arrow/selected-target edge marker, focused objective/chevron tests 4/4 pass, but whole legacy test file has unrelated stale pins. All outputs remain unintegrated except telegraph.
- `git merge origin/master` succeeded at `e6d6a6e30f8` after a careful non-destructive two-file handoff. Backups and 3-way results are in `build/.merge-prep/`; merged local versions were copied back to `src/ui/floatingText.js` and `src/render/renderPackageManifest.js`. Inspect for conflict markers before use. Local branch now includes #1305/#1306 and all prior lane merges while preserving dirty work.
- Context handoff: next controller should first read this file, then check background worker `9c4941a9`, assessor `591ea36a`, behaviour shell `fef78a`, and `git status`. Telegraph is integrated; upstream merge succeeded; all other worker outputs remain to integrate. No final reviewer gate has started.

## 7. Dirty-tree assessor result `591ea36a`
- Full machine report: `build/.recovery-out/review/dirty-tree-assessment.json`.
- Asset pass confirmed complete: 35-part texture rebuild + 3 wholeship rebuilds + regenerated packages/manifests + 22 shared KTX2 images; pin gate 422/422 passes. First atomic land candidate after comparing generated churn with upstream.
- Lean transport complete/off by default; 19/19 focused tests pass.
- Physics/free-flight/body-table cluster coherent; 32/32 focused tests pass. It rewrites central physics ownership, so land only after merged-tree sim/behavior review. Deletion of `test/sg02-native-active-readback.test.mjs` belongs to this cluster.
- Instance layer + lean HUD/massline/threat/marker work coherent/off by default; 77/77 focused tests pass, but visual frame unviewed.
- Entity-query/faction/plants conversion is optimization, not unrelated content; 12 arena-faction failures reproduce in clean master and are pre-existing.
- First-hour shared-tree bowling/press references pass 25/25 but must not be landed while Worker A is active; use them as diff donors. Boss rout partial; adventure absent.
- `src/core/fields/fieldStepAccelerator.js` is substantial but unreferenced dead integration; hold.
- `facts.mjs` and `.devshots-*.log` are disposable noise. Untracked stills are evidence.
- `build/steam` deletion concern resolved: no deletion currently.
- Additional merges completed: #1289, #1295, #1297, #1312. Behaviour-lock after telegraph integration passed 17/17, so no replay re-record was needed for telegraph. New worker `be758357` is fixing merged #1306 squash bugs. New preparer `8b1660aa` is building non-destructive integration candidates for worker-B pad/tonemap/chevron/retry/brightness.
- Additional merges completed and pulled locally: #1304 teaching lane, #1308 bloom owner, #1296 census handoff. Manual 3-way handoff preserved dirty `simLaneMain.js` and `hud.js`; backups in `build/.merge-prep2/`. No conflict markers. Local HEAD is `ac54a14e2c6` plus dirty recovery work.
- Asset pass committed locally as `8638667486e Rebuild modular ship assets within texture budgets` (181 files). Pin gate still passes after commit. This commit is local; decide push timing after integrated verification.
- Worker A `9c4941a9` completed bowling, press, and adventure outputs; boss was not started. Outputs are under `build/.recovery-out/first-hour/` and detailed in its report. Bowling/press intentionally move behavior lock goldens; adventure adv-47a passes. These outputs are not integrated yet. `contentManifest.js` in adventure was deliberately resynced to the newer shared shape plus only the Wasp addition.
- Phone sticky Ready fix committed locally as `ff09b964504 Keep the phone guide exit within reach`; #1300 closed as manually landed because it conflicted with merged mobile CSS. First-hour integration preparer `1f2bb7fd` is running. Checklist integration preparer `8b1660aa` is running. Squash fixer `be758357` is running.
- Additional local commits: `6a7ac5469b6` telegraph doctrine clock. Open PRs now only #1302, #1301, #1291. #1290/#1298/#1300 closed. Lean transport/entity-query validation is running before committing those already-dirty engine clusters.
- Engine/asset local commits now landed: `8638667486e` asset texture budget rebuild, `6a7ac5469b6` telegraph clock, `ff09b964504` phone sticky Ready, `3124f036727` faction entity lanes, `4e7841d7732` lean presentation path, `123f05aaaf3` physics body tables/free flight. Physics focused tests 32/32 and `npm run -s check:sim` passed after merge. Lean render tests 77/77 passed. Entity-query focused tests 110/110 passed (excluding the pre-existing arena-faction failure file). Lean transport is not committed because merged #1296 exposed a real merge regression; worker `331ab5d5` is repairing it.
- Squash fixer `be758357` completed: fixed merged #1306 contact-tier and mutable payload bugs in `bodyImpactCompression.js`/`shipMicroMotion.js`; 45/45 focused tests plus mutation check. Not yet committed.
- Squash correction committed locally as `4a37a9f13b8`. Note another active asset-pass agent independently committed `b8df556f933` for Aftermath review documentation; preserve that lane's work.
- Entity fixture retag follow-up committed after the main entity-lane commit. `test/arena-faction-activity.test.mjs` still fails in the same pre-existing areas; those failures are not caused by the entity-lane conversion and remain a separate bug to investigate.

## 8. Live controller handoff at ~17:30 UTC
- Local commits in order include asset pass `8638667486e`, telegraph `6a7ac5469b6`, phone sticky Ready `ff09b964504`, entity lanes `3124f036727`, lean presentation `4e7841d7732`, physics tables/free flight `123f05aaaf3`, Rapier pins `cc829e5123e`, foreign asset review `b8df556f933`, squash fix `4a37a9f13b8`, entity fixture retag `3ad49a54d41`. These are local commits; do not assume pushed.
- Open PRs: #1302 boot diet, #1301 preload, #1291 trapped stragglers. #1302 validation worker `276ff4d4` running. #1291 waits on boss outcome.
- Active workers: checklist preparer `8b1660aa`, first-hour preparer `1f2bb7fd`, boss worker `6fc2d813`, frontend station worker `a6636ff0`, lean transport repair `331ab5d5`, field accelerator `155e0010`.
- Worker outputs not yet integrated. Simple retry/pad integration was being assessed manually when this note was written. Beware `test/fb-aim-pad-response.test.mjs` overlap with merged #1305.
- Dirty status reduced to about 37 files. Remaining important dirty clusters: first-hour reference files, boss files, lean transport files, frontend test edit, field accelerator, scratch/noise. Scratch/noise should not be committed.
- Checklist retry committed as `c5c3bcd1c16` (54/54 focused tests). Checklist pad committed after 16/16 focused tests; read exact hash from git log. These were manually integrated before the preparer finished because the target files had no newer upstream edits.
- Checklist tonemap+brightness manually integrated and committed after combined focused tests 14/14. Read exact hash from git log. This combined `renderer.js` carefully: brightness output was used as base and the three ACES tone-curve sites were converted to Neutral, so future press integration must preserve both brightness exposure multiplication and Neutral tone mapping.
- Exact checklist commit hashes: pad `ce557b3fd2d`, retry `c5c3bcd1c16`, tonemap+brightness `dc1d6a6962d`.
- Chevron integration in progress: missing `root.appendChild(arrow/targetEdge)` was inserted into current `src/ui/hud.js`; stale `u` expectations in `test/objective-edge-arrow.test.mjs` were updated to metre labels. Verification running. This is not committed yet.

## 9. Handoff after the second orchestration continuation
- New local commits since the prior handoff: chevron mount `f137f9312ee`, skid release reproducibility `bb419e6f90e`. Release pins now pass 422/422 after rebuilding skid packages.
- Warning: chevron commit has huge line-ending churn because Python rewrote `src/ui/hud.js` and `test/objective-edge-arrow.test.mjs`; semantic change is only the two `root.appendChild` lines plus metre-label expectations. Do not rewrite pushed/shared history, but do not repeat this pattern.
- New active workers: first-hour finisher `d1f361c1`, lean transport `be87dbf3`, station arrival `4126074f`. They were launched because prior subagent state was lost after continuation.
- First-hour combined focused tests already passed 129/129 before final unflagging, but bowling/press were still behind feel keys and adventure copy/warm was missing. Worker must finish this.
- Skid asset lane is committed. `aftermath-wreck-liner-bow.json` remains foreign asset-review evidence, not ours.
- `c2ff2100a21` added the missed skid pilots/input pins; it belongs with `bb419e6f90e`.
- At 22:12 UTC the three new workers were still running and had not yet written files. If they disappear, use the exact test names in their briefs. The first-hour unflagging still requires deleting key-off tests/branches; `test/thrown-hull-bowls-hull.test.mjs` and `test/foundry-press-trap.test.mjs` explicitly pin key-off old behavior and must be rewritten when the keys are removed.

## 10. Live controller handoff at ~22:50 UTC
- Major recovered slices are now committed locally: first-hour `58c9e1c5159`, audio rate ownership `99b9ddb0bb0`, lean transport `052eb15bdef`, station arrival bench `4e98990d65b`, latch-vitals `9ea097e9727`, press kill label `f94d25b4659`. First-hour worker confirmed final focused 191/191 after PR #1291 merge.
- Upstream PRs #1313/#1314/#1316/#1291/#1302 were merged and merged cleanly into local master. #1301 was closed as an honest-null/conflicted preload experiment. Only #1315 remains open, but its change is already implemented locally in `9ea097e9727`; close it after pushing.
- `npm run build:bundle` currently fails only the new boot-diet ratchet: 261 vs 260. Baseline comparison in `build/.validate-main-current` showed the added module is `src/combat/aimAssist.js`, pulled by main-thread `src/systems/input.js`. Worker `42fc901a` is structurally extracting the input capture seam.
- Behavior lock before field accelerator: 16/17 fail, mostly at tick 200 from intentional press/bowling behavior; adv routes also move, likely intentional adventure/physics-port changes. Do not re-record until field accelerator and physics parity settle, then deliberately review/re-record all affected replay goldens.
- Lean transport verified by worker: 19/19 focused, including lean mode save completion. It remains behind `TRANSPORT_LEAN_DEFAULT=false`.
- Active workers: field accelerator `71493658` (wiring exists; focused tests 60/60 pass so far), press visual tell `07c925c1`, input capture seam `42fc901a`, craft vocabulary `036d28ed`, lane parity physics regression `5b4b7d4d`.
- Known regressions/pre-existing failures to fix or consciously accept: `test/d210-lane-parity-practice.test.mjs` 2/2 entity_mirror_not_writable; `test/clock-two-lanes.test.mjs` camera timing 2 failures; arena-faction pre-existing failures; fb-whip-grade-named label mismatch; impact-event-grammar render-pool occupancy; foundry-start-press-motion nocturne lighting; station-contracts phone Passenger transport buried.
- Dirty/scratch: foreign partial asset evidence `aftermath-wreck-liner-bow.json`; field accelerator files; noise untracked `.devshots-*.log`, `facts.mjs`, `design/program/engine/stills/`, `test/.tmp-worker-save-debug.test.mjs`. Do not commit scratch noise.

## 11. Urgent continuation note at ~23:20 UTC
Committed after prior note: field accelerator `a5c543dc5fe`, whip callout `85c7a8a1229`, visible press stroke `8d6a7a0cdfd`, lane parity accessor fix `d05371f19ee`, field-profile parity `1f7fa199d57`, press coverage `c7fe06d38b9`, faction arena ownership `22c8e8c1b83`. Their focused tests passed.
Critical: exact upstream `origin/master` also fails the boot-diet gate at 261/260, so this is an upstream bad merge, not local regression. Input worker `42fc901a` is mid-extraction: uncommitted `src/core/inputCapture.js`, `src/ui/pointerToolLane.js`, large `src/systems/input.js` extraction and many caller redirects. Do not revert. Wait/collect it, run focused input tests and build bundle.
Do not trust the currently dirty behaviour-lock goldens: a record was started while input extraction was half-written, causing five boss replay module-load crashes. After input extraction is complete, rerun `node scripts/engine/behaviour-lock.mjs record --jobs=4`, inspect for real reload gaps, then commit goldens deliberately.
Other active uncommitted work: clock worker changed `src/core/anvilOrchardNative.js` and `src/core/transformTable.js`; faction worker expanded `test/arena-faction-activity.test.mjs`; press worker made small extra test edits. Active agents may still finish: input `42fc901a`, clock `12f39c64`, faction `86570342`, craft audit `036d28ed`. Old worker IDs may complete after summary.

## 12. Checkpoint wrapped at ~23:20 UTC
Checkpoint commits are local on master. Retail bundle now builds successfully; boot-diet count is 257/260 after the input-capture extraction. Behaviour lock passes 17/17 after deliberate re-record; three save/reload gaps remain explicitly marked known gaps. Release pins pass 422/422. Focused field/faction/press/lane/input tests passed.
Bad incomplete clock/accessor work from a rate-limited agent was preserved as `build/.recovery-out/incomplete-transform-accessor.patch` and reverted because it caused 24/30 orchard custody tests to fail. The original two `clock-two-lanes` camera timing failures remain open. `impact-event-grammar` pool-shape failure and the station-contracts phone overlap report also remain open. Scratch files remain untracked and were not committed.

## 13. Final clean checkpoint handoff
The checkpoint is a clean pushed master. Player-visible recovery includes the opening-hour combat lessons (bowling kills, the working and visible Foundry press trap, boss-round closure, warmer Adventure opening), lean simulation transport behind its flag, field-step acceleration, input-capture extraction, physics lane/save repair, faction arena continuity, station arrival repair, latch-prompt placement, pad/haptic cleanup, tone/brightness ownership, objective edge markers, impact squash repair, and the honest Pressed kill label.
Verification at the checkpoint: retail bundle passes with boot-diet count 257/260; release pins pass 422/422; behaviour lock passes 17/17 after deliberate opening-hour re-record with three reload gaps explicitly marked; focused input/camera/clock/impact/field/faction/press/lane suite passes 119/119; `check:sim` passes.
The chase camera clock regression was fixed before closeout: the presented player anchor now follows on the wall clock while the world advances, holds when the world holds, and feed-forwards presented velocity so steady flight keeps the authored lead. The stale impact-shake assertion now pins the owner's zero-camera-shake rule. The impact-pool test was corrected to the fixed-capacity contract.
Scratch artifacts were not committed as source: capture logs, `facts.mjs`, the obsolete worker-save debug copy, and generated world-stills are local evidence/scratch. The world-stills path is now ignored because `scripts/engine/world-stills.mjs` explicitly treats it as untracked generated evidence. The broken incomplete transform-accessor patch remains preserved in ignored recovery output.
Still open: no three-consecutive-reviewer gate was run; the station-contracts phone bench warning needs a real layout pass; the craft-vocabulary audit did not complete; one upstream PR (#1317) remains open. No known regression test from the checkpoint verification remains red.
