# Again exact-seal upgrade ownership — T4 native evidence

## What a player now gets

The resident census fix in [PR #1169](https://github.com/coldshalamov/SpaceFace/pull/1169) is merged, but ordinary Again still misses 3 s because the next gate is authored visual admission. Native evidence shows the exact seal waiting about **1.1–1.3 s** for already-running authored-upgrade jobs before the first restart picture can freeze.

## What was checked and what it showed

- Ordinary native D3D11 one-cycle Again samples after the resident-census fix, under the game lock.
- `exact.current-sector` is now only **7–8 ms**; the payload census is no longer the gate.
- First ownership sample: `exact.seal` **1,146 ms**; upgrade walk found three preexisting `compiling-pipelines` jobs and requested none: player `ship:1` plus `pickup:304` and `pickup:305`.
- Drain trial: `exact.seal` **1,271 ms**; six preexisting `compiling-pipelines` jobs were visible (`ship:1`, ships 315–317, and later truncated evidence). Forcing `drainPendingPipelineAdmissions` during the settle did not shorten the wait and the sample was slower end-to-end (**3,897 ms** to submitted thrust), so that trial is not a shipping candidate.
- The wait is therefore not newly minted by the seal walk and not simply an undrained admission queue. It is already-running authored pipeline preparation needed before the exact first picture may freeze camera-visible roots.

## What is still wrong or unverified

- No safe small cut is established here. Committing those boundaries before pipeline preparation would risk fallback/payload identity changing after the exact census; skipping them risks the first visible hull/pickups.
- The concrete next owner is authored pipeline preparation/admission concurrency or duplicate GPU preparation inside the preexisting ship/pickup jobs, not `live.sessionRecookPayloads`.
- Results are Windows/T4 D3D11 VM evidence only.

## Artifacts

- [Raw report bundle](https://app.devin.ai/attachments/778dc888-c1bd-4eea-b343-b4e0da82a435/t4-again-seal-upgrade-artifacts.zip)
- VM raw paths: `C:\Users\Administrator\repos\spaceface-current\.devshots\play-route\t4-again-upgrade-evidence\report.json` and `...\t4-again-upgrade-drain\report.json`
