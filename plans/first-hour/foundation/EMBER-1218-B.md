# EMBER-1218-B · Overnight continuation

Run [the second manifest](./EMBER-1218-B.json) only when the owner adds this continuation to EMBER-1218. The original parent coordinates both. This extends the original one-batch stopping point by exactly these 36 assignments. The [first campaign's instructions](./EMBER-1218.md) still govern implementation, ownership, resource safety, checks, adversarial review and handoff, with these specific changes.

## Scheduling

1. Keep every assignment, check, repair and review already in progress. Keep campaign A's original baseline, evidence and streaks. A has priority. Whenever a slot would sit idle because no A child is eligible, take the first eligible B packet. Do not run a second parent. If A has already finished, import its final directory and proceed directly with B. If interrupted, resume the existing B directory.
2. **At most ten live subagents total across both campaigns**, including builders, reviewers, repairers and waiting children. Use only the parent's native same-model Ember 1.1 Max subagents. No nested delegation or external agents. Always keep room for the next eligible independent review. Use the same serial check queue for both. While a check runs, independent writers or readers can work. A test file being edited or read by another check is unavailable until released.
3. Each packet has a complete write set in `files`. Check the current checkout immediately before dispatch. The manifests share no write paths. A's SV01 reads the test that B's RP02 edits. Complete SV01's checks first, and keep the two revisions isolated if SV01 reopens. Within B, `after` includes the shared-file order, including RP06 before ST07 in `src/main.js`. Never absorb someone else's edits. If a required file is dirty outside the recorded predecessor, return only that packet to the director. Do not skip other jobs just because A has unresolved work.
4. Take the acceptance rule literally. A builder hands off one frozen revision for tests. Then get three consecutive, independent CLEAN reviews on those exact bytes, one at a time per packet. A real improvement resets that packet's count and requires the fix, applicable tests and three fresh reviews. New reviewers get the problem, live callers, before/after bytes and checks without prior votes. A disagreement about gameplay, architecture, error policy or proof of correctness goes to the director. Keep other eligible work moving.
5. Stop when the finite work is exhausted. Do not pad the night with more reviews, reruns, process work, speculative refactors, new features or weakened checks. If a service limit interrupts work, preserve the precise next assignment and remaining review sequence.

## Scope and priority

The manifest interleaves four groups. Prefer the earliest eligible packet. An earlier packet that needs director input does not outrank runnable work.

| IDs | Player-facing purpose |
|---|---|
| RP01–07 | Recover from worker loss, protect saves at quit and prevent late imports from replacing another flight. |
| PH01–11 | Remove repeated work from damage, impulse, field, status, query and killcam processing. |
| GP01–09 | Reduce Swarm arena and hunt work, keep field cues current, and retain replay, AI and tether behavior. |
| ST01–09 | Stop abandoned transfers, isolate decoder failure, avoid redundant transcodes and release unused cache resources. |

The first campaign's TX11 new-file exception does not apply here. All B paths already exist. Production changes and focused regression tests only. A suspected defect that cannot be demonstrated on the owning path gets a clear no-change or director decision. Do not create a test of an invented rule.

- **Simulation** — Preserve exact arithmetic and iteration order, ties, collision outcomes, fallback behavior, input reach, RNG sequence, event order, timeline and replay format. Exercise real dense and empty cases. Denser combat, a different winner, fewer candidates, changed damage or a different response curve are outside the mandate. Abort an optimization that depends on such a trade.
- **Recovery** — Drive real promises, port lifetimes and late results through existing fixtures. A missing durability receipt cannot become success. Never replay a write on speculation. Keep the current recovery escape when the renderer is gone. No new retry window, timeout, protocol, format or dialog design.
- **Streaming** — Follow the existing CPU-side request and resource owners. Concurrency, budgets, fidelity, LOD, material, shader, camera, asset selection and visual output stay fixed. Preserve shared work when one caller cancels. A cache hit must still be valid for the current asset and device. Never edit assets, vendor code or authoring data.

## Evidence and return

Make a sibling directory `.devshots/ember-1218-b/<UTC-start>/` with its own `status.json`, exact before/after bytes and hashes, dependency versions, tests, child IDs and ordered findings. Record the A run path and original starting HEAD. The B manifest is identified by its own file hash. The existence of a later docs-only commit does not invalidate A. If product files in the base have moved, compare only affected assignments against the new caller before dispatch. Do not copy another checkout.

Run each named focused test through the original isolated `own-tree` command using the pinned base, packet files and all accepted prerequisite edits. No `--test-name-pattern` unless explicitly specified. A check that reads unrelated live edits through the filesystem has to be isolated or reported honestly. Do not run a full suite, launch a game, deploy or rewrite any reference.

When both campaigns have finished implementation, run the original quick simulation check once on the combined **accepted** source set. If the A-only replay already ran, keep its result and check the combined set once. Include accepted source paths from both manifests in `--own`, excluding rejected, unfinished, external and unrelated edits. Never add whole directories to shorten the argument list. Compare the same seed, input, reload step and starting baseline described in A. A difference goes back to the director without re-recording. Tests and source inspection cannot establish a frame rate.

Leave both campaigns uncommitted. Return both absolute run directories, final packet counts by status, exact unresolved IDs, the combined check result and the first risks for the director. Preserve every independent edit and the existing Play build.
