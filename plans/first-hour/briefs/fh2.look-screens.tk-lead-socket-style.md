# fh2-look-screens-tk-lead-socket-style: The Telekinesis socket is larger and reads as the main power

- **Player gets:** The lead tile is a bigger socket in the same frame as the others, so the main power is found first by eye.
- **Feel / skill / environment:** Feel: weight at the head of the row. Skill: none. Environment: none.
- **Design call:** Advisor call 3, UI ruling 3. CSS only. Socket = 1.4x the width of a normal tile in the same deckplate frame; the fill rises bottom to top in the power colour at 0.85 opacity; full = a 1 px lit rim, no pulse, no new motion. Phone: socket at least 56 x 56 px and 12 px clear of the stick and wheel zones.
- **Build:**
1. Add the socket size and fill rules in `hudStyles.js` for `[data-rail-lead="1"]`.
2. Add the phone rules in the mobile CSS source.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
4. Shoot `power-rail-tk` at 1536x864, 1280x720 and `--phone`; open the PNGs.
- **Files:** `src/ui/views/hudStyles.js`, `src/systems/mobile/mobileCssSource.js`, `styles/hud-flight.generated.css`. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Every flight with the power bar.
- **Check:** `node scripts/ui-bench.mjs --shot=power-rail-tk --walk` at both desktop sizes and `--phone` (open the PNGs).
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-tk-lead-socket-row
- **Wave:** 1

## Correction after gate 26a (lead, 12-08 15:45) — rebuild post-show
3a3ad7c6de5 landed its rules on `.sf-pslot[data-rail-lead="1"]`, which only `createPowerRail` emits, and `createPowerRail` has no caller on the game route. The live power bar is the ORRERY cluster (`src/ui/orrery/flightCluster.js`, `.orr-cluster__key`), and it never reads the entry's `lead` flag, so the player sees none of it.
Build it on the live tile: in flightCluster.js (~:949) add `is-lead` to the key's class when the hudAdapter entry has `lead:true` (hudAdapter.js ~:245 already sets it with `ready`). Put the size, the fill rising with recharge (driven by `ready`) and the lit rim on `.orr-cluster__key.is-lead`. Design call: on the 48 px round sockets on the arc, the lead is a 1.25x socket at the arc's head; the fill is a darker amber so the glyph and key label stay legible; the rim draws on a pseudo-element above the fill. Do not use `overflow:hidden` (it clips the name below the socket). Then delete the three inert `.sf-pslot[data-rail-lead]` hunks (hudStyles.js, styles/hud-flight.generated.css, mobileCssSource.js + styles/mobile.generated.css). On phones, size the Telekinesis tap target in the touch deck, not `.sf-prail` (it is hidden in mobile flight). Check with `node scripts/ui-bench.mjs --shot=flight` and open the PNG.
