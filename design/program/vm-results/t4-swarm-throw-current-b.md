# T4 current Swarm throw witness

## Result

On clean master `57b2f0933e709dd34b82175db217e2f8d14b9f7e`, the current ordinary field-free Swarm round still does not prove a manual or assisted throw. The production ready submitted mark is real, trusted `F` input is visible, and the assist arm genuinely latches current-life payload 311, but no `massline:throw` receipt occurs.

Raw archive: <https://app.devin.ai/attachments/f44d8662-0f5c-41e6-aacb-3c2c31f90bdd/t4-swarm-throw-current-b.zip>

## Manual arm

The ready mark selected live ship 315 with `previewMatched`-style acquisition evidence available before input, but the trusted `F` press reached the sim after the mark's short validity window: the press listener recorded `mark: null`, and the only line receipt was `tether:latchDenied` with `reason=no-target` at sim 4.067 / tick 237. No latch or throw was claimed.

## Assist arm

The ready mark selected a valid current-life target and trusted `F` produced `tether:latched` for payload 311 at sim 3.500 / tick 207, with `selectionReceiptId=massline-acquisition:44` and `previewMatched=true`. The probe then swung the same-generation payload above the required 25 WU/s, reaching 34.7–64.0 WU/s across sampled swing points.

Live release-window events did open repeatedly early in the flight for aim target 299, for example at sim 5.200 / tick 313 with clearance 29.514 WU and relative speed 26.710 WU/s. Those openings occurred before the probe's powered swing samples reached their speed/geometry condition. During all 793 later swing/coast samples, `windowOpen` and `prediction.onSolution` remained false, so no legitimate assisted press was available and no Snap was claimed.

The nearest final live geometry was actually inside angular tolerance (`errorRad=0.04598`, `tolRad=0.56513`) but still missed by 46.689 WU with only 1.090 WU/s relative speed and 1.082 WU/s payload speed after the coast. This separates angular alignment from a real future impact window: alignment alone was not enough.

## Still unproven

- No manual throw receipt.
- No assisted `mode=snap` release receipt.
- No impact claim.
- This probe uses the ordinary title/route and trusted key events, but its maneuver timing is still probe-driven; it is evidence about the current acquisition/window relationship, not proof that a human cannot produce the throw.
