# Player propulsion

The pilot should be able to read thrust, a turn, a heavy burn and the moment they let go.
Look down both engine axes in chase, then watch a tight turn from above. Each bell needs a
separate path. The ship and its load should stay easy to pick out through the light.

## From the mount to the wake

[The VFX owner](../vfx.js) passes the presented socket poses and achieved drive to
[PlasmaStreamSystem](systems/plasmaStream.js). Exhaust leaves along **−ax**, including
each fitted nozzle’s pitch and cant. Keep the stock player [recipe](recipes/plasmaStreamRecipe.js)
and the fitted [drive colours](../vfxProfiles.js) in agreement.

| Part | What to keep |
|---|---|
| Discharge channel | A raised white-cyan ring and a pin of light in a recessed hub. The physical ring foreshortens with the engine. Its diameter holds steady through boost. |
| [Collar](ribbon/driveForge.js) | A short, translucent shoulder issuing from that ring. Light at the lip follows the drive. Leave room to see the metal around it. |
| [Jet](ribbon/plasmaRibbons.js) | Folded sheets leave the ring, pinch into a hot column and break up downstream. Boost adds reach and heat. The [gas](ribbon/plumeSlug.js) detaches and cools on release. |
| [Wake](ribbon/contrailTrail.js) | A finer, cooler afterimage. The jet takes its spine from this same bell’s path. Without a path, use [heading history](ribbon/exhaustLag.js). |

The plume shader packs several spines into one array. Offset only the two sample addresses
by the instance’s start. Keep the blend fraction local to the bell. A wrong fraction can
point a second jet through the hull even when the CPU samples line up.

The recorder keeps each point where the bell flew. A glide can write faint, zero-thrust
samples. A stop shortens the visible span along the recorded arc. A teleport opens a
separate segment. The distance cap keeps loops out of the fight and the age limit clears
the old light. Keep the older points still through all of this. Travelling waves belong to
the jet. A cold parked ship has no jet or lingering heat.

## See it

Use the [focused test command](../../../AGENTS.md) with the changed files and
`test/plasma-stream-thruster.test.mjs`, `test/fleet-airframes.test.mjs` or
`test/thruster-history-contract.test.mjs` as appropriate. For a close view of the engine,
run the following in the shared game lock.

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/capture-thruster-lookdev.mjs --iter turn --views game,turn --maneuver turn
```

The lab uses a single placeholder hull. Inspect the axial and three-quarter frames with
bloom on and off. In flight, watch a twin-engine Hornet or Wasp under thrust in both
cameras. Check the mounts, the turn and the release. The live renderer uses the
[flight program table](../flightPrograms.generated.js), which must be rebuilt when its
shader sources change.
