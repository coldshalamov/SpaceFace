# COMBAT-READ-2 — the fight reads: no effect hides the target, knocked ships tumble like bowling balls, kills land

Seat: Gemini Neon (vision, 3D). Swarm rounds 1-5 are the hook of tonight's live show. Three things still read wrong:

1. **A big cyan sheet hides the fight.** In the owner's live screenshot from Swarm round 3 (2026-12-01 09:36), a large
   translucent pale-blue sheet, laced with white-blue lightning, sweeps across about a fifth of the screen right where
   the `RMB / F · LATCH` callout points, covering the target. An earlier pass (SHIP-TRIAD-1, receipt
   `.devshots/director/marathon/SHIP-TRIAD-1.RECEIPT.md`) noted the same: "the cyan Line sheet occludes targets".
   Identify exactly which effect it is (the Line's tether or throw, Plow, a shield break, or an arc effect) from those
   frames and the code. Then make it read as a strong, thin, bright shape that never blankets the target:
   - a silhouette and a core line, not a wide translucent sheet;
   - additive glow kept tight;
   - the target always visible through or beside it.
2. **The tumble reads weak.** The owner's combat vision: knocked enemies tumble end over end like bowling balls, and
   that tumble is the payoff of a hit or a throw. SHIP-TRIAD-1 found "the tumble reads weak in stills". TUMBLE-ANIM-1
   (Neon, earlier) built the tumble, and REVIEW-RENDER-1 fixed two freezes in it today. Make the tumble readable in
   motion at the game camera: rotation visibly end over end, a short motion trail or spin smear, debris and sparks off
   the spin, and a clear settle. Judge it on filmstrips: 6 frames across one tumble.
3. **Kills land.** A kill should have one clear moment: a flash localized on the ship (never full-screen), a burst,
   debris that carries the ship's momentum, and a wreck or scorch that persists briefly. Check what exists, and make
   it land at the game's scale. Ruling R14 applies: faster, never dumber. Do not add slow-motion.

## Do
- **Before:** one Swarm capture through the lock:
  `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=3 --max-min=6 --out=.devshots/director/marathon/combat-read-2/before`.
  Find frames for each of the three items.
- **Fix 1, 2 and 3.** Work in the effects lab if one fits (`status-lab.html` from PR #1136/#1138) for fast iteration.
  Use the real game for the final judgement.
- **After:** the same capture into `.../combat-read-1/after`. Look at it.
- **Cost:** no new per-frame allocation, at most 1 extra light, and no first-use shader compile (prewarm anything new
  through the existing warm path).

## Checks
- `npm run check:sim`. The sha256 is unchanged unless `git log -3 -- test/47a.telemetry.save-v27.expected.json` shows a
  re-record today. This is presentation only, so a moved hash is a bug in your change.
- `npm run check:src-syntax`.
- Receipt: `.devshots/director/marathon/COMBAT-READ-2.RECEIPT.md`, with:
  - the cause and fix per item (file:line);
  - the before and after frame paths;
  - **the 8 frames the lead should open.**

## Rules
- Shared checkout: commit by exact paths, with the message `COMBAT-READ-2: <item> — <one line>`. Never stash, reset,
  amend or rebase.
- Stay out of the five powers' presentation: `src/render/vfx/**` power files and `src/render/forceLanguage/**`.
  PRO-POWERS-LOOK-1 (the other Neon seat) owns them. If the cyan sheet turns out to be Plow, coordinate by writing
  your finding into your receipt, then fix only the Line or the other effect.
- Do not touch `src/render/residencyManager.js` (VANISH-1), the HUD (HUD-POLISH-1), or physics.
- Never write the word "demo".
