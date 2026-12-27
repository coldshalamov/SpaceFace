# Impact visuals

`src/combat/damage.js` resolves the hit. `collisionImpactScale` uses pre-solve
`feelDeltaV`. An unsigned `impactRead` axis stays (0, 0).

Phased explosions use the integer mixer. Structural fragments have solid geometry
and fixed pools.
