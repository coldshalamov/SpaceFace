# Round 5 Iron Maw seam-fire expiry validation — Windows T4

Measured source: `081d9a9bea050ff7f407a84e4f6850ec95913ac2`, the two-commit seam-expiry branch on clean public master `8fe5092c8b88251a8c8e196c392abe469e812905`.
Machine/route: native Windows Tesla T4, Chrome ANGLE D3D11, 1280x720, one game lock, authored Round 5 Iron Maw route. This is a measurement capture: it uses the dev round jump and in-process bot input, not trusted human keyboard input. No victim was moved or spawned.

## Player-visible result

The terminal seam-fire cues now expire instead of staying resident forever. The fight clock still freezes at terminal victory, as intended for scoring, but the overlay canvas turns hidden after the transient cue lifetime and remains hidden through the rest of the route.

## Exact proof

- `capitalBoss:start`: tick 91.
- Fatal `capitalBoss:mawDeath`: tick 1388, SIM 23.133, terminal `victory`.
- The terminal fight clock was frozen at 1297.
- Overlay canvas state after death:
  - tick 1394: `canvasHidden: false`
  - tick 1430: `canvasHidden: false`
  - tick 1480: `canvasHidden: true`
  - it remained `true` through the round-clear sample at tick 5751 / SIM 95.850
- The authored death seam lifetime is 48 ticks, so tick 1388 + 48 = 1436. The coarse native samples cannot isolate the exact expiry frame inside the 1431–1480 sampling gap, but they bracket it and prove the post-terminal frozen fight clock no longer keeps the cue alive indefinitely.

The capture also reached `swarm:roundClear` and `run:waveCleared` for wave 5 at tick 5751. One unrelated resource 404 console message appeared; no page error was captured.

Focused source regression before the native run: `node test/capital-boss-plate-pool.test.mjs` passed 5/5, including both terminal swallow-flare and death-seam expiry cases.

## Caveat

This validation answers expiry, not composition quality. The bot was still moving very fast around the kill, so the native stills are not new evidence that the seam reads beautifully. The earlier defect evidence in `t4-round5-maw-death-proof.md` remains the projection/framing proof; this run proves the repaired lifetime behavior with exact clock/overlay state.

## Artifacts

Full archive (report JSON, key stills, measurement script, and native video): https://app.devin.ai/attachments/ee824e48-45ac-416f-84f1-124990b502c0/t4-round5-maw-death-fix-proof.zip
