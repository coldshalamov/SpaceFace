# scripts/lib/balance/

Offline balance tooling beside the check scripts that run it; never loaded by the player bundle or
the game. Economy reference: `docs/systems/economy.md`.

Measurement harnesses, not a registered system and not a second wallet. `careerCohorts` and the
courier, hunter, and prospector public routes drive the live economy, cargo, missions, and ships.
Travel, mine, and TTK durations are labeled adapters.

- Pacing knobs that belong to the harness stay in this folder; `src/data` and mission and economy
  constants are not retuned because a horizon is outside its band.
- Credits and cargo move only through the registered writers; harness code makes no direct
  `player.credits` or `player.cargo` writes and no manual `simTime` skips.
- A measured run blocks `Math.random` and `Date.now`.
- Each horizon is its own run, not three samples of one career.
