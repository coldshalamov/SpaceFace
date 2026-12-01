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

## Continue #2 (2026-11-30 22:25) — make the three unmistakable, then verify
Your first pass landed (f15c7efad8, 86877f7594, 4a08f15167, c3fdd66b6b, 4220e07412; the lead completed the golden in
800884a75c — check:sim passes, run sha 1abc1d30...). Mule as the Juggernaut is accepted. The Wasp at 0.53 s (the
physics owner's 6 rad/s yaw clamp) is accepted.
**The problem the lead sees:** in your own table the Swarm bars read Hitch 4-3-4-7-3-3, Wasp 4-2-5-7-3-4, Mule
4-4-3-6-3-3 — three near-identical ships. The flight numbers differ too little to read as archetypes: top speed 210 /
195 / 170, effective HP 424 / 549 / 665, and Hitch and Wasp turn almost the same.
1. **Widen the real differences** (both doors, Swarm profile included; keep the Swarm power budgets equal by measured
   play, not by a formula):
   - **Light:** top speed ~25 % above Balanced; reaches 90 % top in ~0.55 s (Hitch ~0.98); shortest dash cooldown;
     effective HP ~65 % of Balanced; mass ~0.6x.
   - **Juggernaut:** top speed ~80 % of Balanced; 180° turn ~0.85 s; effective HP ~1.8x Balanced; mass ~3x the Light;
     the 360 ram dash. Ram damage and knockback must visibly beat the others.
   - **Balanced:** the middle on every axis.
2. **The bars are presentation; TRAITS-UI-1's continuation makes the door bars relative to the trio.** Your job is the
   numbers. Do not hand-edit bar values.
3. **Verify:**
   - the headless rounds 1–3 Swarm comparison for all three (damage taken and time to clear within ~±15 %);
   - the live look through the lock, ≤ ~10 min turns: `--hull=` captures, ~60 s each; open frames and say whether the
     Juggernaut reads heavy and the Light reads quick;
   - check:sim (if the Hitch moves again, re-record the WHOLE envelope — counts included — and run check:sim to exit 0
     before committing);
   - playable 18/18.

   Append to your receipt.

## Continue #3 (2026-12-01 01:10) — fly them live and look; plus owed live looks
Pass 2 landed (56b96c1379 balance, b2264b14fc capture seam): the trio is genuinely distinct now. Remaining, all live,
through the lock (≤ ~10 min turns; the queue is long — WAIT, never exit because it is busy):
1. **Fly each hull** in a Swarm Foundry capture with `--hull=` (60–90 s each). OPEN frames. Say whether the Mule reads
   heavy (slow turns, rams that bowl enemies) and the Wasp reads quick, and fix what looks or feels wrong.
2. **Owed live looks from earlier tonight**, in the same captures if you can reach them (`--rounds=5 --max-min=8` for
   the boss):
   - the round-5 boss's death (VANQUISH-1: flash, seam fire, slabs with momentum);
   - a Bruiser hit sequence and a rock throw hit (HIT-FEEL-1);
   - an enemy tumbling end over end (TUMBLE-READ-1).

   Describe each frame; fix what looks wrong in those effects (they are your own earlier lanes' work).
3. Playable 18/18. Append "Continue #3" to your receipt; commit each step as you go.
4. **The bars must agree with the archetypes (lead looked at the door after TRAITS-UI-1 continue #2, 01:20).** The door
   now draws the six bars relative to the trio. For the Balanced Hitch it shows Firepower 2, Toughness 5, Speed 6,
   Handling 3, and Power and Muscle "level" — not balanced. Muscle reads "level" for all three, although the Mule is 3x
   mass with ~4x ram momentum. Fix both sides (you own both for this step):
   - **Data:** the Balanced hull sits in the MIDDLE of the trio on Swarm firepower too. Today the Hitch's weapon
     multiplier (1.05) is below the Mule's (1.40) and the Wasp's (2.20), so it clears slowest. Rebalance: Mule weakest
     guns (it fights by ramming), Hitch middle, Wasp strongest. Keep the measured-play budget.
   - **`src/ui/ship/shipStats.js`:** Muscle must read the ship's mass × ram/dash momentum and tow weight, and Handling
     must read the measured turn and acceleration that SHIP-TRIAD tuned, through the same derived block (not a second
     calculator). If an axis truly does not differ across the trio, "level" is honest; Muscle is not that axis.
   - **Target read on the door:** Wasp high Speed / Handling / Firepower, low Toughness / Muscle; Mule high Toughness /
     Muscle, low Speed / Handling; Hitch mid on all. Re-shoot `swarm-play` and `new-game` (ui-bench, no lock), open them,
     describe them.

## Continue #4 (2026-12-01 02:45) — only the live part is left
Pass #3 landed. The lead re-shot the Swarm door: the Hitch now reads 6 / 5 / 6 / 5 / level / 5, balanced. Left, all
live, once Swarm launches again (SWARM-LAUNCH-1, Neon, fixed the shared launch break before this pass started; read
its receipt):
1. Fly each hull 60–90 s (`--hull=`), open frames, and judge heavy vs quick.
2. Redo the Mule fight measurement with a pilot that actually uses the ram dash (your receipt says the last one never
   triggered it).
3. Do the owed looks: boss death, Bruiser and rock hits, a tumble. TUMBLE-ANIM-1 (Neon) is reworking tumbles tonight,
   so just report what you see.
4. Playable 18/18. Then append "Continue #4".
