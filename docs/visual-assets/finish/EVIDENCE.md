# Evidence the next team can use

**28 December 2026 · Local working copy.** This is the starting evidence for a later production run. It includes recently landed art, older gameplay and new focused probes. Nothing below awards a future work order, blesses a frame rate or measures player enjoyment. Check current inputs. A missed contact or changed response is worth understanding even if someone already measured the previous version.

## Start with these observations

| Priority | Witness and limit | First decision |
|---|---|---|
| 1 · Pilot does not look in control | The CPU jet probe recovered opposite direct thrust, identical body columns and zero sustained page demand. A raw input still survived. | E01, E02. Prove the loss at the visible seats during live lateral motion. If it holds, repair the signal. Then seat and shape the jets. |
| 2 · What survives an explosion | Eight injected lethal hits produced two bodies each. The same gun behaved differently with a held victim. Three staged chips really struck other ships and were spent on contact. | E06, E07, D07. Make the next action legible. Determine whether the right remains are born and whether the player ever gets to choose how to use them. |
| 3 · Which way the gun points | Ordinary fitted fire uses a socket where available. Gun tracking, gear pose and fire receipts have different coverage. | E05. Observe one moving slot and solve it around a fixed aperture. Repeat on a sparse fit. Preserve instant fire. |
| 4 · An expensive-looking ship may still arrive late | In a prior chase record three Wasps were ready while seven stayed pending over five observations. Authored meshes appeared to be there. | C02. Measure selection, generation, residency and first actual draw together. A state label cannot prove a proxy or a rejected lock. |
| 5 · The room can hide its own hazards | A dramatic torch against dark Foundry freight can leave the surrounding gantry hard to read. The belt has its own repeated representation. | A01 and C04. Look at the latest baked freight crossing the same light pool. Recover just the edge that explains a moving obstruction. |
| 6 · Reset and return | A moving ship, assembled fitting, UI motion, warm package and hit witness all have different cleanup paths. | C09, D01, D08, D10. Reopen after a loss, refit, camera change and Continue. Watch for the wrong life playing a correct response. |

## Proven cheap experiments

Run the included scripts from the SpaceFace root. They touch no saves, launch no browser, consume no game slot and need the project's installed dependencies. On a very busy machine run one at a time. Keep the exact invocation and a small JSON sample beside the candidate. A logged result describes the executed setup only. Each script is small enough to read before modifying its counterpart in a private directory.

| Command after `node` | What can be learned before reserving the screen |
|---|---|
| `--max-old-space-size=260 docs/visual-assets/finish/jets.mjs --json` | Compare direct and transported lateral demand and corner seats. The original fixture sampled opposite inputs, held slip and release. The mirror chosen for the test is the point of the comparison. It cannot see every possible page consumer. |
| `--max-old-space-size=240 docs/visual-assets/finish/strike.mjs flight free` | Substitute `swarm` for `flight`. Pair `free`, `held`, `slam` and `npc` under each. Watch topology, event order, marker and timing. Actual grip, aim, native impact and full game are absent. |
| `--max-old-space-size=298 docs/visual-assets/finish/scatter.mjs --json` | Actual native contacts on a deliberately aligned layout. Repeat with `--fan=24` and `--radius=190`. Look for a predicted miss before accepting a hit. No hold, random explosion, public run, final effect or reward. |
| The two-cell command in [E03](MOTION.md) | Same ratio of cruise speed on Wasp and Atlas. The two cases used about 348 MiB peak RSS in one local run. Inspect the extended launch separately from spin and actual contact. |

**Eight-case result.** A Pelican at 20/180 hull, no remaining shield or armor, mass 32. Core plus six production owners registered in the real order. One pilot Railgun M overkill from a synthetic event, then an already-held victim past grace, then a synthetic player-stamped collision, then the other-team gun. In Swarm the first action was admitted. Events can nest. A subscriber registered last can observe the fracture before its enclosing kill. Inspect the pending job and first cleanup sweep.

| Stimulus | Adventure | Swarm |
|---|---|---|
| Player gun on a free ship | Deferred primary + companion | Deferred primary + companion |
| Player gun, held mirror | Immediate seam | Immediate seam |
| Attributed slam | Immediate seam | Immediate seam |
| Other-team gun on a free ship | Immediate seam | Deferred primary + companion |

The ordinary primary and `arenaShardOf` companion weighed 20.8 and 11.2. The immediate remainder and seam weighed 21.44 and 10.56. Both paths left exactly one marker-bound body. The listener route through `src/systems/aftermathWrecks.js` and `src/systems/mining.js` can consume the opportunity on a deferred plan before checking the overkill seam. A focused test that supplies a nondeferred plan misses that interaction. Decide whether the difference serves the encounter before changing it. A robust fix preserves the budget, grip, one marker and one death payment. Keep a threshold miss and a denied capacity case.

**What still needs eyes.** The local three-kill study `.devshots/finish27/impacts6/003.png` through `013.png` has overlapping silver wedges and orange rings. It deliberately forces three kills. Use it to isolate the first frame where bodies and payout become ambiguous. Then watch a real contact. The fresh UI fixture pair under `.devshots/finish27/ui72/` at 1280×720 and 844×390 shows why a large print alone is a poor gate. The Bench has a clear boss-room background and action hierarchy. A cold Rig frame lacked the assembled preview. At phone landscape the Shipworks schematic ran out of room and a station footer looked cropped. Check loaded state, scrolling, focus, touch reachability and next action before diagnosing clipping. The `run-over-flown` sample uses a trial state labelled “NEVER HAPPENED”. It cannot stand for an ordinary paid run.

**Two non-obvious location checks.** Some historic artwork for Sedna predates the current route buoy. Reopen the actual approach before requesting a replacement. At an initial Stepwell placement both extraction centres coincided and both delivery centres coincided. The two positions were about 43.67 and 28.43 units from an independent radius-42 hulk, with target radii 16.2. Broad centres are insufficient to diagnose a collision or impossible interaction. Look for a physical path and independent picking. Try Nyx and Nereid for the same reason. Six wonders use shared status language. Add the one missing local response before commissioning a new landmark.

## What a high-return repair looked like

| Prior local change | Evidence to carry forward |
|---|---|
| `fd9c1a530e` and `3483519455` | Hush Gap, Vesta Furnace Crown and three liner sections in two forms each. Eight changed render GLBs, net **823,136 bytes smaller**. Rebuilt affected cooked sectors and flight programs. No measured game speed claim. |
| `bf86a59dca`, `b55215d54a` | The two-part corvette went from 22 draws to two in the comparison and 30,940 to 16,647 triangles. Follow-on work covered compatible wrecks and cathedral detail levels. Their tiers are alternatives. Never add the totals together as simultaneous frame savings. |
| `27c83847f0` | Match bevel and plate mapping to the paint strip. Review the severe-stretch outliers in another family before generalising the remedy. |
| `32cecd3edf` | The belt cargo, rack trim and lamps share a batch. Expensive individual replacements may leave the observed product unchanged. |
| `be6e3d31c9` and the local plume comparison | A blue-white compressed jet over separately tracked wakes. In the controlled ten-pose comparison the mean of the paired per-pose GPU medians for combined wake and jet moved from 1.746 to 1.611 ms, about 7.7% lower. Wake alone can move the opposite way. Whole-game cadence is a separate question. |

**Look at the liner comparison before cutting another primitive.** The failure was a single stretched block carrying the identity of a wreck. The repair opens a passenger drum with floors, cut windows, internal structure and damage. Repeating it exposes the flaw in a naive rebuild. More decorative vertices can change the model-derived gameplay body. The first new flight-level estimates were 22/24/22 shapes against accepted 9/15/15. The retained structural references and exact contact checks keep the old physical surfaces. Then the view from the flight plane exposed a misleading 10.4-unit sightline through the new art. A crossbeam, braces and a narrower crushed drum closed that centre gap. The off-centre slice still has a small opening. Confirm actual clearance before treating a decorative hole as a traversable route.

Verify `tools/art/aftermath/linerPanel.mjs`, `linerHulls.mjs` and `tools/art/keep-structure.mjs`. Each of the six liner release versions uses one material with four packed texture assignments and a single primitive per detail level. `tools/art/paint-vesta-furnace.mjs` instead varies hot spill and cooled risers on the same Crown geometry. `tools/art/bake-hush.mjs` gives a dark occluder a cold asymmetric limb. Neither needs a texture simply to satisfy an image-count rule.

**What was checked locally.** The eight-package pass had 120 passing focused tests, a separate census check covering 306 rows, and a before/after comparison of outlines, offsets, mounts and gameplay data, including 292 adopted shapes. The parts manifest logged 9,665 successful checks, zero failures and 1,508 diagnostics. The render-package freshness check reported all 445 fresh. The flight and impact group produced 59 passing checks across `chase-flight`, `chase-flight-presentation`, `massline-tangent-release`, `massline-orbit-assist`, `inf-chain-kill`, `pq-154-00-fracture-seams`, `hull-overkill-fracture`, `hit-answer-channels`, `swarm-juice-hitstop-rearm` and `gamepad-hero-rumble`. These are bounded receipts, not full CI or a current player verdict.

## Earlier player-route performance

Each interval here covered 20 seconds on Intel D3D11, manual Medium, cap 60, selected resolution 900. The **actual** world was 1280×720. Measurements are intervals between accepted world submissions. Display scanout and physical hand latency were not measured. The runs came from a shared laptop at different times. Do not attribute their differences to a particular change.

| Earlier camera | Frames submitted / s | Median interval | p95 | p99 | Worst | p95 picture age | Sim s per real s |
|---|---:|---:|---:|---:|---:|---:|---:|
| Swarm overhead | 17.35 | 48.8 ms | 99.5 | 163.4 | 601.2 | 150.8 ms | 0.884 |
| Swarm chase | 17.35 | 50.1 ms | 105.8 | 157.2 | 683.2 | 129.0 ms | 0.955 |
| Adventure overhead | 17.70 | 52.5 ms | 93.7 | 123.4 | 151.5 | 100.5 ms | 0.807 |
| Adventure chase | No matching sample | — | — | — | — | — | — |

The pilot can feel a late correction even when the correct code already ran in the simulation. Look for old poses, lost admissions, slow submission, simulation time falling behind and bursty resource work. The three capture folders are `flight62S/swarm`, `flight62C/swarm` and `flight62A/adv` under `.devshots/finish27`, each with `cadence.json`. See also `ab69/proof.json` for the controlled plume comparison, `probe67W/swarm/run.json` for the earlier ten-Wasp chase sample (simulation seconds 11.18 through 17.52), and `feel72.log` for the focused tests. Scratch evidence can be absent on another machine. The packaged guide includes selected examples. Reproduce source and current action before reopening a historical claim.

A local 17 submissions/s during combat is a serious concern. A smaller package, a clean test suite or a dramatic new plume does not settle it. The next campaign should recover graphics-related stalls where it can identify their cause and separate any broader worker, physics or pacing investigation with a reproducible trace. It cannot claim performance fixed simply by finishing the art.
