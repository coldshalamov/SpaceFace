# CX-005: Flight responds instantly. Input to motion within one frame, and the ship never ignores you

Chunk: A/B · Wave 2 · Owners: `design/overhaul/10_ENGINE.md` (the playable-flight spec: read it fully), the input
pipeline (`src/ui/input.js`), the sim worker messaging, the flight model (`src/systems/flightV3.js`), and memory
`freeze-is-the-ack-protocol-2026-11-21`

## The truth
The owner's #1 historical complaint was the world freezing for 3-8 s and then blipping, caused by the worker
ACK/backpressure protocol. It has been fixed and gated (read `10_ENGINE.md` and the freeze memory). The remaining feel
risk is latency: input → worker → sim step → snapshot → render can add frames.

## Build
1. **Measure input-to-photon:** `scripts/measure-input-latency.mjs`, through the lock.
   - Inject a key-down with a timestamp.
   - Detect the first rendered frame where the ship's thrust or heading responds (read back from the presentation
     state). The time between is the latency.
   - Record 200 samples at 30 and at 60 fps.
2. **Cut the latency:**
   - inputs are sampled at the latest possible moment before the sim step is sent;
   - the presentation extrapolates the player's own ship from the latest input (client-side prediction for the
     player only, reconciled at the next snapshot, never for others);
   - no input queuing behind backpressure.
3. **The ship never ignores you:**
   - every input produces visible response within 1 frame (thruster flare, nose turn), even when the physics response
     builds over time;
   - stalls (hitstun, tow lock) show why (a stun spark on the hull).

## Targets
| Target | Measure |
|---|---|
| Median input-to-visible-response ≤ 1 frame + 8 ms, p95 ≤ 2 frames, at 30 and at 60 fps | the latency script |
| The freeze gate stays green: no hold over 100 ms in a 10-min bot run | the existing freeze gate in `10_ENGINE.md` |
| `npm run check:sim` unchanged, since prediction is presentation only | sha256 |

## Don'ts
- Never predict other ships. Never let prediction diverge visibly: reconcile within 2 frames with a smooth
  correction, never a snap over 4 px.
