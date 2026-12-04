# T4 Again exact-seal owner

## Result

On clean published master `57b2f0933e709dd34b82175db217e2f8d14b9f7e`, the remaining Again `exact.seal` owner is the **live player Kestrel authored-upgrade pipeline compile**, not the slurry-tank Tap pads or detached payload census.

In the ordinary native 720p run `t4-again-native-proof-a`, the first seal walk at page time **75,839.435 ms** had exactly one pending camera-visible subject:

| pending subject | state |
|---|---|
| entity `1` (`ship`) / `ship_kestrel_DirectAuthoredAdmission_AuthoredAssetBoundary` | `compiling-pipelines` |

The next walk at **76,991.190 ms** was empty, so that player-hull authored upgrade held the seal for about **1,152 ms** of the **1,325 ms** `exact.seal` leg. The same restart reached first accepted thrust **3,858.765 ms** after the Again click.

This is the concrete opening dependency named by the Lane 1 queue: the live player hull is not reusable across the session boundary because the live entity and its authored boundary are recreated for the new run; the existing warm exemplar does not itself satisfy the live root's authored-upgrade completion. The next implementation should either make the recreated live Kestrel boundary adopt the still-valid same-file/same-program prepared result, or begin the live replacement early enough that the exact seal does not discover it in `compiling-pipelines`. Any change must preserve the first hull, effects, controls, exact capture, and session-owner guards.

## Evidence

Route: ordinary title → Swarm launch → Run over → Again, native Windows/Tesla T4 Chrome ANGLE/D3D11 at 1280x720, one game lock, no source edits or compatibility shims. The first controlled Again picture remained valid.

![Again first controlled frame](artifacts/t4-again-seal-owner-current/04c-again-controlled.png)

Opening ledger for the Again recook:

| step | duration |
|---|---:|
| `live.sessionRecookPayloadCensus` | 1 ms, skipped `no-detached-uploads` |
| `live.sessionRecookPayloads` | 1 ms |
| `live.foundryFlightReserve` | 11 ms |
| `exact.current-sector` | 11 ms |
| `exact.seal` | 1,325 ms |
| `exact.capture` | 52 ms |
| `exact.submission` | 364 ms |
| `opening.residency` | 127 ms |

Raw files:

- [probe report](artifacts/t4-again-seal-owner-current/report.json)
- [smoke trace](artifacts/t4-again-seal-owner-current/smoke-trace.log)
- [Again controlled frame](artifacts/t4-again-seal-owner-current/04c-again-controlled.png)

## Still unverified

This report does not implement or validate a fix. The slurry-tank strict-input texture re-versioning documented in the Tap reports remains a separate reuse blocker. The ten-restart series is still not justified until both Tap pads report real selected-program reuse and draw before publication.
