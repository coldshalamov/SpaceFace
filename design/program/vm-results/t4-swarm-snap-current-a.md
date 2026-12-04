# T4 current Swarm assisted Snap probe

## What a player now gets

A genuine assisted Snap is still unproven on the current native Windows/T4 route. The ordinary production latch path works, the payload reaches the requested swing speed, and the probe tracks a steady distinct current-life station target, but no matching live on-solution window opens in three coasting cycles. Per the lane instruction, no maneuver was changed after that; the nearest live geometry is recorded below.

## Method and source

- Measured source: `5166efdad9e42108b4fe2beac586065e6c43518d` (`5166efda Seat the Foundry tally on the gatehouse roof`).
- Native non-headless Chrome, 1280x720, ANGLE D3D11 on Tesla T4, one game lock.
- Ordinary title entry into Swarm Round 1, field-free fight.
- Production ready submitted line mark plus trusted `F` for latch.
- Payload: asteroid 311, generation 311.
- Chosen steady throw target: station 299, generation 299, 189.42 WU away.
- The probe used ordinary mouse aim and key input; it did not move or spawn any victim.

## Receipts

- Ready mark acquired: yes.
- Latch: passed, matching the production ready current-life submitted mark.
- Swing speed: passed in all three cycles; first speed-ready sample was 66.09 WU/s at tick 455, above the requested 25 WU/s.
- `massline:throw`: none in the assisted proof.
- `mode=snap` with `prediction.onSolution=true`: none.

## Nearest actual live geometry

Across all coast samples, `windowOpen` and `onSolution` were never simultaneously true. The best sample while the actual chosen station target 299 remained the aim target was:

| cycle | aim | errorRad | tolRad | ratio | missDistance | relative/payload speed | tick |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | station 299 gen 299 | -1.1013 rad | 0.4965 rad | 2.22x outside | 27.07 WU | 41.66 WU/s | 832 |

Later cycles drifted farther or the aim target was taken over by combat targets. Cycle 1's best station-299 sample was 3.57x outside tolerance; cycle 2 had no station-299 coast sample. The best sample under any aim target was still outside tolerance: ship 316 at error 0.9825 rad versus tolerance 0.0953 rad.

This is not a production defect verdict by itself. It is the requested nearest legitimate live geometry: the tested swing did not enter an assisted window, so no ordinary `F` press was sent as a claimed Snap proof.

## Raw evidence

[Raw report and screenshots](https://app.devin.ai/attachments/eb55aac1-811b-472c-808a-e5f280795060/t4-swarm-snap-current-a.zip)
