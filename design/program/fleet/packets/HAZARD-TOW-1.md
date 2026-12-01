# HAZARD-TOW-1 — the Arc Coil: a hazard you latch and tow, so mayhem follows you (Foundry first)

Seat: Opus builder (Claude subagent). Ledger 26 rows 25–28. Owner, 2026-11-30 19:30:
"there should be basically totems that have effects ... swirling electricity fucking shit up ... I could tether one of
these things that's causing massive damage and area of effect ... and tow it, and wherever it goes behind me is mayhem."
He also watched a test where a towed tiny object "is just coming along for the ride, if only it had some powers".
Later kinds (NOT this packet, but the owner you build must take them without a rewrite): a neutron-star chunk that
sucks things in, fire, radiation, a shield generator you tow close for a bubble, and combining two hazards.

## The experience (lead's decisions — build to these, tune numbers by looking at frames)
- **What it is.** Madame Kiln's forge capacitor: a squat drum/pylon roughly a light raider's size (radius ~22–28 WU),
  dark steel, copper windings, one glowing blue-white core band that reads from the top-down camera. Idle, small
  arcs crawl over its skin about once a second, and it hums.
- **It has weight.** About 1.5–2x the starter hull's mass. Towing it visibly swings on the line and changes how the
  ship handles; the starter hull can still tow it. The owner complained that a towed object felt weightless.
- **Dormant (not latched).** It zaps a hostile ship that comes within ~120 WU, one target every ~1.2 s, light damage.
  It works as a trap and a landmark, and it is telegraphed by its crawling arcs.
- **Charged by the line (latched by the pilot).**
  - Reach grows to ~220 WU, shown as a faint ring on the floor/plane while latched, so the player can read it.
  - It discharges every ~0.5 s. Each discharge chains up to 3 hops to further hostiles, using the Storm Lattice hop
    rule: score, then distance, then id. Never insertion order, never a roll. Each hop pays the shared chain proc budget.
  - Damage tuning: a light raider dies in ~2–3 discharges, a Bruiser in ~6, and a boss takes a reduced share.
  - Each hit is a small shove impulse, enough to jolt bodies, not launch them.
- **Never hurts the pilot or allies.** Released, it stays hot for ~2 s, then goes back to dormant. It is indestructible
  (a prop, not a target).
- **Arcs are discrete and readable.**
  - A jagged bolt from coil to target, bright for ~80–120 ms, 2–3 flickering segments, redrawn on each discharge.
  - A spark at the target, consistent with HIT-FEEL-1's impacts.
  - A spatial crack per discharge, a low hum loop while latched, and nothing on the title.
- **Placement: three coils in the Foundry.**
  - One is in sight of the start pocket. A first-run pilot sees it within the first ~20 s, ideally in the first frame
    after the gatehouse.
  - Two are in the wings, where the pack routes.
  - They persist across rounds.
- **One first-time hint, once per profile.** "Latch the Arc Coil — tow it through them." It fires when the pilot first
  comes within ~400 WU. Use the existing hint route (the one ADV-FIRST-FIGHT-1's mass hint uses), not a new toast
  stack (plan note: toasts already pile up).

## Architecture (fit the engine; one owner)
- **One generic sim owner.** Create `src/systems/hazardTotems.js` and a data table `src/data/hazardTotems.js`, keyed by
  hazard kind (`arc` now).
  - Deterministic: `state.simTime` / ticks, no rng, no wall clock. It never imports Three.js.
  - The owner reads "who is latched to me" from the tether's existing state. It never writes tether state.
- **Existing routes only.**
  - Damage goes through combat's single damage route.
  - Shoves go through `queuePhysicsImpulse` (the SG-02 command membrane), never `e.vel` or Rapier.
  - The chain uses the hop rule and the proc budget already in `src/systems/stormLatticeArena.js`. Extract the shared
    piece if needed; do not copy it.
  - Do not route this through `src/systems/fields.js`. Its rule is that nothing auto-spawns a field.
- **Latchability is the first thing you verify.** Find which entity type the tether latches AND tows with real mass in
  the Foundry today (rocks? salvage? crates?). The coil must be that kind of body. The `fieldEmitter` family is
  tether-skipped (see the `shieldPylons.js` header), so do not reuse it.
- **Gravity.** FLOOR-GRAVITY-1 is landing a floor law in the Foundry: loose bodies fall to a real floor, and carried loads
  ride the line (fa2a5b8f3b, 5f2f135a1f). The coil is a loose body under the same law as everything else. It rests on
  the floor and rides the line when towed, and it must work with the floor law ON or OFF. Read those commits; do not
  edit the physics owner.
- **Render.**
  - A small VFX module (e.g. `src/render/vfx/hazardArcVfx.js`) and the coil's look, plus at most a few-line Edit-tool
    hunk in `src/render/renderer.js` to wire it.
  - New materials/programs warm behind the veil with the existing prewarm cohort, so the first discharge compiles
    nothing on glass (gate line programsOnGlass = 0).
- **Spawn call site.** Spawning lives in your module. Add one small call-site hunk where the Swarm run sets up arena
  props for the Foundry. Choose spawn points from the hall facts (`data.foundryHallBox`, bays, the start pocket), read
  only.

## Do not touch
These belong to the live FLOOR-GRAVITY-1 builder or are shared:
- the physics owner (`sg02DynamicBodyOwner.js`, `src/core/physics*`);
- the Foundry level/set builders (`src/render/arenaSets/foundrySet.js` and the foundry level files — read them only);
- `fields.js`;
- anything Adventure.

If you need one of these, say so in the receipt; do not edit it.

## Show safety: a flag, default OFF, with a ship decision
- **Flag OFF must change nothing.** Put the whole feature behind one flag. With the flag OFF:
  - no entity, rng draw or id shift in the Foundry;
  - the pinned reference fight (check:backend) and the baked title attract tape are byte-for-byte unaffected.
- **Bar for ON.** The lead flips it ON for the show only if ALL of these hold by **2026-12-01 12:00 ET**:
  - frames show a coil that looks like a thing, discrete readable arcs, and a tow through a pack that is mayhem;
  - playable 18/18 with the flag ON;
  - no on-glass compile at first discharge;
  - the first-run pilot meets it.

  Otherwise it ships OFF and is finished after the show.
- **Say how to turn it on** in the receipt: a URL/dev flag for captures, and the one line that flips the default.

## Check (all required)
- **Focused tests:**
  - chain order is deterministic (score → distance → id; no revisits);
  - it never targets the pilot or allies;
  - dormant vs latched reach and cadence;
  - the proc budget is paid;
  - flag OFF spawns nothing;
  - the coil's entity type passes the tether's latch eligibility.
- **Captures, through the lock with the flag ON.** Use `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=2 --max-min=6 --out=<run>/coil`
  plus whatever flag you add, extending the probe's pilot to latch a coil if needed.
  - OPEN the frames yourself: the coil at rest, latched and swinging, arcs chaining through a pack.
  - Describe what you see; fix what looks wrong.
- **Sim and playable.** `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`
  18/18 with the flag OFF (default), plus once ON if the playable script can take the flag.
- **Lock etiquette.** Other lanes (ADV-SMOOTH-1, PLAYER-BUILD-1, LOAD-1) share the one game lock tonight. Keep each turn
  ≤ ~10 min and wait your turn; never run a second game outside the lock.
- **Commits.** Commit by exact paths (`git commit -m ... -- <paths>`; `git add --` for new files), one commit per step.
  Never stash, reset, restore others' files, amend or rebase. The tree is shared with other live builders.
- **Receipt.** Write `.devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md`:
  - what a player gets;
  - the numbers you tuned;
  - the frames you looked at;
  - the flag;
  - what is still wrong.

## Continue #2 (2026-11-30 23:40) — make the tow read as MAYHEM, then prove it ON (seat: DeepSeek)
Read `.devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md` first. The first builder delivered the coil, flag OFF
(commits a31dd2babc … 64a571900e). Four of six ON items are met. The lead opened run4 frame 018: the coil reads well
(steel drum, blue core ring, orange windings, the reach ring). But the bolt is a short spark near the ship and the
pack is elsewhere. Live, it discharges only ~0.2 times per second of towing. The owner's words: "swirling
electricity fucking shit up ... wherever it goes behind me is mayhem". Lead decisions:
1. **It looks like a storm you drag, even when nothing is in reach.** While towed and for its 2 s afterglow, continuous
   swirling arcs crawl around the coil, and short ground-strike arcs jump to the floor, walls and loose debris inside
   the reach ring, a few per second, randomised by tick + id (deterministic; presentation only).
2. **It hits the crowd.** Each charged discharge (0.5 s) strikes EVERY hostile inside the reach at once, up to ~6 bolts,
   then chains up to 2 hops beyond.
   - Towed reach goes 220 → ~280. The coil trails ~100 behind the ship and chasers come from behind; that is the point.
   - Keep the per-target damage table (light raider 3 hits, Bruiser 6, boss share), the proc budget and the
     deterministic order.
3. **The hum.** A low loop while towed. If the audio owner has no way to start a loop from outside, add the smallest
   API to it (one function, start/stop by id) with a test.
4. **Show the teaching card once per profile**, using Swarm's own seen-tips/profile store if one exists; otherwise keep
   once per session and say so.
5. **Prove it ON:**
   - a Swarm capture with the page hook (`--page-hook=scripts/hazard-tow-page-hook.js`), 2–3 rounds: discharges per
     second of towing, hostiles hit, programsOnGlass 0, errors 0;
   - a soak with the flag ON: 3 rounds, then Again ×3 (reuse the soak script HITCH-HUNT-2 / SOAK-1 used): 0 errors, and
     the coils re-seat on every run;
   - OPEN frames of the towed coil in a pack and describe whether it reads as mayhem.
6. **Report only:** what draws the thin white lightning seen with no coil nearby (a pilot power?).

**Receipt "Continue #2":** numbers before/after (discharges/s, hits/s), frames, soak, and a one-line ON/OFF verdict with
the flip (`HAZARD_TOTEMS_DEFAULT_ON` in `src/data/hazardTotems.js`). The lead decides by 2026-12-01 12:00 ET.
Keep out of: physics owner/Foundry builders, SHIP-TRIAD/TRAITS-UI files, `src/render/renderer.js` beyond tiny hunks.
Lock ≤ ~10 min turns; WAIT when queued. Commit by exact paths.

## Continue #3 (2026-12-01 02:35) — the live ON proof (seat: DeepSeek)
Pass #2 built the storm, the 6-target strike, reach 280 and the hum (flag OFF; commits a0e703eda3 … 09323f358a). The
live ON capture and the Again soak were blocked by the shared Swarm launch break, which SWARM-LAUNCH-1 (Neon) fixed
before this pass started (read its receipt).
1. **Capture with the flag ON:** `--page-hook=scripts/hazard-tow-page-hook.js`, Swarm, 2–3 rounds. Report discharges
   per second of towing, hits per second, programsOnGlass 0 and errors 0. OPEN the towed-coil-in-a-pack frames and
   describe whether it reads as mayhem.
2. **Soak with the flag ON:** 3 rounds, then Again ×3. 0 errors; the coils re-seat every run.
3. **Append "Continue #3"** to the receipt with a one-line ON/OFF verdict. The lead decides by 12:00 ET today.
