# TRAITS-UI-1 — one readable traits system: the ship ring and stat bars in Swarm, and gear that shows what it does

Seat: DeepSeek (OpenCode Go, max reasoning). Ledger 26 row 30. Frontend: follow `docs/UI_VISUAL_ITERATION.md`.
1. Shoot the real screen: `node scripts/ui-bench.mjs --shot=<id>`. It takes seconds, needs no game boot and no game lock.
2. OPEN the PNG yourself and fix what you see.
3. `--walk` every control you changed.

## The owner's words (2026-11-30 ~19:50)
"In swarm this always has been a somewhat confusing customization screen, it'd probably make sense if there was more of a
recognizable traits system or something, some systematized thing where the player can more understand what ships are
good and roughly what gear does to it, stats and all that. Most games have some kind of an organizational system for
customization." And: "before the swarm mode had a carousel sort of 3 ship ring that'd spin the images toward you when you
clicked it, that was a good UI".

## What exists (the lead looked)
- **The ring is alive, but only on Adventure's New Game screen.** It is `src/ui/orrery/yardCarousel.js` (drag/spin
  turntable; mass sets how it answers), with `src/ui/orrery/hullRing.js`, used by `src/ui/screens/newGame.js` around
  line 879 (shot: `--shot=new-game`).
  - It offers the three starters in `NEW_GAME_STARTERS` (`src/data/newGameDefaults.js`): Wasp, Hitch, Pelican.
  - Six stat bars come from `src/ui/ship/shipStats.js`: ONE stat model with fixed anchors, reading the same derived
    block the flight kernel obeys. The bars are Firepower, Toughness, Speed, Handling, Power and Muscle.
- **The Swarm door has none of this.** `src/ui/screens/crucible.js`, ~2755–2800; shots: `swarm-play`, `crucible-door`.
  It is a plain arrow carousel over all 14 hulls with a tiny icon and one mass-based line (`swarmHullLine`).
- **The Swarm refit has no ship-level stats.** Shot: `crucible-refit-swarm`. It lists slots and shows a gear item's own
  numbers (Fire/Impact), but never what fitting it does to the SHIP.

## Do
1. **Swarm door = the same ring.**
   - Replace the Ship carousel row with the New Game yard ring and the six bars, offering exactly the three starters,
     read from `NEW_GAME_STARTERS`. SHIP-TRIAD-1 (Devin, in parallel) is retuning that trio into Balanced / Light /
     Juggernaut and may swap Pelican for a heavier hull. Read the trio from that one list so the door follows
     automatically.
   - Show the role word (Balanced / Light / Juggernaut, from the starter data) and the six bars for the chosen hull,
     using the Swarm profile's numbers if SHIP-TRIAD-1 has added one.
   - The Saucer's earn goal (`swarmEarned`) stays visible as the locked exotic.
   - Keep the starting gun, arena, difficulty and launch rows working.
   - Reuse the component; do not fork it (AGENTS.md: one good system).
2. **Refit shows the ship.**
   - Add a compact ship panel with the same six bars for the current fit.
   - Selecting a gear item that is not yet fitted (the spare in the slot) shows its effect as a ghost delta on those
     bars, green up and red down, before you fit it. Selecting a fitted item shows what stripping it costs.
   - Compute the deltas with `shipStats.js` on the fit with and without the item. Never with a second calculator.
3. **Gear says what it does in traits.** Each gear row/detail gets one or two trait tags in plain words, derived from
   the same deltas (e.g. "+Speed", "−Handling", "Kick").
4. **Shipworks parity (only if cheap).** The station shipworks already uses `shipStats.js`; if its slot detail lacks the
   same delta preview, add it with the same helper.

## Art
Hull posters exist (`hullPosterUrl`, `assets/ui/renders/hulls`). If a screen genuinely needs new high-def 2D art, say
what and why in the receipt; the lead can commission it (do not generate images yourself).

## Do not touch
- ship tuning data (`src/data/ships.js`, the Swarm hull profile, `NEW_GAME_STARTERS` values: SHIP-TRIAD-1 owns those);
- sim/physics;
- `src/render/renderer.js`;
- hazard files.

## Check (all required)
- **ui-bench shots before/after**, opened and described: `swarm-play`, `crucible-door`, `crucible-refit-swarm`,
  `new-game` (unchanged or better), plus shipworks if touched.
- **`--walk`** each changed screen: keyboard, controller and touch reach every control; text ≥ the 12 px floor.
- **Focused tests:**
  - the door offers exactly the starter trio (+ the locked exotic);
  - delta bars equal `shipStats` with and without the item;
  - tags come from the deltas.
- **Sim and playable.** `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`
  18/18 (the lock is shared tonight; WAIT when queued; never exit because it is busy).
- **Commits** by exact paths, one per step. Never stash, reset, amend or rebase.

## Continue #2 (2026-11-30 22:25) — bars that show the archetype at a glance
SHIP-TRIAD-1 recast the trio: Hitch Balanced, Wasp Light, Mule Juggernaut. But `shipStats.js`'s fixed anchors span the
whole 15-hull roster, up to Leviathan, so the three starters read nearly the same: Swarm 4-3-4-7-3-3 / 4-2-5-7-3-4 /
4-4-3-6-3-3. A player comparing three ships needs to SEE the difference.
- **On the two doors that compare the trio** (the Swarm door ring and Adventure New Game): draw the six bars on a scale
  spanning the offered set, so the trio's min and max map to roughly 2 and 9. Label it plainly, e.g. "compared with the
  other two". Use the SAME raw values `shipStats.js` derives; this is a presentation scale, not a second calculator.
  Keep the absolute scale on the refit and in the shipworks, where gear deltas are read.
- **The role word and a one-line strength/weakness under the bars**, from the starter data: Balanced "steady at
  everything"; Light "fastest, can't take a hit"; Juggernaut "rams through anything, slow to turn".
- **Re-shoot** `swarm-play` / `crucible-door` / `new-game`, open them and describe them; `--walk`; tests for the
  relative scale.
