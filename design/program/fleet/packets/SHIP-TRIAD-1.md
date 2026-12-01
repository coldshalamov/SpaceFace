# SHIP-TRIAD-1 — three starter ships that make sense: Balanced, Light, Juggernaut (both doors)

Seat: Devin SWE-2.1 Max (devin3). Ledger 26 rows 29 and 31.

## The owner's words (2026-11-30 ~19:50)
"The 3 ships ... are kind of lame ... one of them is the starting basic ship, one is basically just shit, and one turns
way too fast and is hard to control. It feels like 3 random ships instead of 3 ships that make sense. ... They should
have a point: a balanced ship, a quick light nimble ship that's fast, and a heavy juggernaut ship that's like a tank."
He also said the ship handling and customisation "has been set for a long time and not by a particularly smart agent".

## What exists (the lead looked)
- **The three ships he means are Adventure's New Game starters.** The "Spin the yard" ring (`src/ui/orrery/yardCarousel.js`
  in `src/ui/screens/newGame.js`) offers them, defined in `NEW_GAME_STARTERS` in `src/data/newGameDefaults.js`:
  - Hitch (`ship_kestrel`), "Starter Scout";
  - Wasp (`ship_wasp`), "Light Fighter";
  - Pelican (`ship_pelican`), "Prospect Miner".
- **The six stat bars** come from `src/ui/ship/shipStats.js` (one presenter reading the same derived block the flight
  kernel obeys): Firepower, Toughness, Speed, Handling, Power, Muscle. Hitch reads 4/2/4/6/3/4.
- **Flight model.** `src/systems/flightV3.js` is the live flight model (torque-limited yaw against body inertia).
  `src/systems/flight.js` has not been touched since 10-03. Per-hull data lives in `src/data/ships.js`: mass, hull,
  shield, boost/dash, and thruster.
- **The Swarm door** (`src/ui/screens/crucible.js`, around lines 2755–2800) is a plain arrow carousel over ALL 14 hulls,
  cheapest first, with a one-line mass blurb (`swarmHullLine`). Its default is Hornet (`SWARM_DEFAULT_HULL_ID` in
  `src/ui/crucibleLaunch.js`). TRAITS-UI-1 (another seat) moves the ring and bars there. YOUR job is the ships themselves.

## Do (lead's decisions; tune numbers by measurement and by flying them)
1. **Three archetypes, one trio for both doors.** The trio is `NEW_GAME_STARTERS`.
   - **Balanced — Hitch.** The janky, low-level, honest starter. Every bar mid (4–5), nothing extreme, forgiving to fly.
     Today its Toughness is 2: raise it. Rewrite its blurb/line to say "balanced" (it now says "Light on the line").
   - **Light — Wasp.** The fastest and quickest to accelerate; short dash cooldown; fragile, low Muscle.
     **It must stay controllable.** Measure yaw response on a 90° snap at full input:
     - overshoot under ~5°;
     - heading settles within ~0.15 s of release;
     - 180° in ~0.4 s (Balanced ~0.55 s).

     Today it "turns way too fast". Fix that with the yaw controller's limits/damping for this hull, not by making it
     sluggish.
   - **Juggernaut — the heavy.** About 3x the Light's mass, top Toughness and Muscle, slowest turn (180° ~0.8 s), lower
     top speed. Its dash is a short heavy ram: high impulse, long cooldown. It tows anything, and the Arc Coil barely
     swings it. Ram damage and knockback come from mass in this game (sim already); check that a ram visibly bowls
     enemies.
     - **Pick the hull by how it reads from the top-down camera.** If Pelican (a miner) reads as a heavy, armoured
       brute, keep it and recast it. If not, use the starter-tier hull that does (Mule `ship_mule`, mass 55, ram dash
       240, is the obvious candidate). Look at `assets/ui/renders/hulls/*.holo.webp` and a live frame.
     - Update `NEW_GAME_STARTERS` (name, role word, blurb, line, loadout that fits the role).
2. **Mode budgets.**
   - **Adventure keeps the starters weak.** They are tier 0–1 by design, so change shape, not power: the three must be
     equally viable for the first hour, just different.
   - **Swarm needs its own power level.** Its curve was tuned around Hornet (hull 260 / shield 240), and starters are
     far weaker. Add a Swarm-only profile: one table that scales the trio to the same power budget Hornet has in Swarm
     today (effective HP x damage output). Round 1–10 difficulty holds for all three. Keep the shape differences.
3. **One owner for the numbers.** The per-hull stats live in `src/data/ships.js` plus your Swarm profile table.
   `shipStats.js` bars must move when you change them (it re-reads the derived block). Do not hand-edit bar values.

## Do not touch
- the Swarm door / refit screens (TRAITS-UI-1);
- the physics owner `sg02DynamicBodyOwner.js` and Foundry builders (FLOOR-GRAVITY-1);
- the arc-coil files (HAZARD-TOW-1);
- `src/render/renderer.js` beyond tiny hunks.

## Check (all required)
- **Headless measurement table in the receipt.** For each of the three hulls, Adventure and Swarm profiles: 180° turn
  time, overshoot on a 90° snap, settle time, top speed, time to 90 % top speed, dash impulse/cooldown, mass, effective
  HP, and the six bar values before/after.
- **Swarm power check.** With each hull, a headless Swarm fight. Use `scripts/bench-sim-fight*` (the FLOOR-GRAVITY-1
  receipt shows `--arena`) or the reference tape: damage taken and time to clear rounds 1–3 within ~±15 % of each other.
- **Live look through the lock** (≤ ~10 min turns; the lock is shared tonight — WAIT when queued):
  - Fly each hull ~60 s in Swarm: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=1 --max-min=4 --out=<run>/<hull> ...`
    (add a hull argument if the probe lacks one).
  - Open frames; say whether the Juggernaut reads heavy and the Light reads quick.
- **Sim checks.**
  - `npm run check:sim`. The 47-A golden is an Adventure flight in the Hitch (verify). If it moves only because you
    retuned the Hitch on purpose, re-record the golden in the same commit and say so.
  - If Swarm's default hull or the Hornet profile changes, the check:backend reference fight's ship band may move:
    re-pin it with the reason (as 3554433aa4 did).
  - `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- **Commits** by exact paths, one per step. Never stash, reset, amend or rebase.
- **Receipt:** `.devshots/fleet/runs/<this run>/RECEIPT.md`.
