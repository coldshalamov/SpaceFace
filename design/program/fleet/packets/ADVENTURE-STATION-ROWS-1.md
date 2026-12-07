# ADVENTURE-STATION-ROWS-1 — the station tells you a job is ready, and Kessler closes the first shift for every starter

Seat: fusion6 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: two first-hour station faults found by ADVENTURE-ONE-VOICE-1 (wonky rows, 12-07):
1. `src/ui/station/concourseModel.js` ~548 `jobsDoorSummary` tests `attention.kind === 'turnin'`, but the one emitter,
   `src/missions/missionAttention.js` ~111/138, emits `'turn_in'`. The Concourse Jobs door therefore never says
   "1 job ready to turn in" when the player docks with a finished job. Design call: one spelling, the emitter's
   (`'turn_in'`). Grep every reader of `attention.kind` (`git grep -n "kind === 'turnin'\|'turnin'" -- src`) and fix
   each. If more than one kind string is compared by hand, export the kinds as one frozen object from
   missionAttention.js and have the readers use it.
2. `src/ui/station/starterWorkdayConversation.js` ~58-70 `firstShiftReceipt` hardcodes `ship_kestrel` and
   `starter-starter_hitch-1`, so Kessler's first-shift closure in the Bar only opens for the Hitch. ADVENTURE-ONE-VOICE-1
   made `paidFirstShift` in `src/ui/station/heliosCampaignHandoff.js` (exported) accept any starter step-1 receipt
   (Hitch, Pelican, Mule, Wasp) and refuse 47-A receipts. Design call: one owner. `firstShiftReceipt` uses the same
   predicate (import it, or move the predicate into one shared module both import). Delete the hardcoded ids
   (`activeOwnedShip(state)?.defId !== 'ship_kestrel'` ~62, `'starter-starter_hitch-1'` + `'mining_quota'` ~70).
   Read the closure lines first: if they name the Hitch's work (mining, the quota), make the one line that names the
   work read from the receipt's own job (its title or type) so a Wasp courier is not thanked for mining. Keep
   Kessler's voice and every other line as written.

Number:
- Jobs door "ready to turn in" line when a finished job is docked: today never → shown (test through jobsDoorSummary
  with a real missionAttention result).
- Kessler first-shift closure: today opens for 1 of 4 starters → 4 of 4 (test each starter's step-1 receipt; a 47-A
  receipt still does not open it).

Budget: 45 minutes.

## Files
`src/ui/station/concourseModel.js`, `src/missions/missionAttention.js` (kinds export only, if needed),
`src/ui/station/starterWorkdayConversation.js`, `src/ui/station/heliosCampaignHandoff.js` (only if the predicate
moves), and their tests. `stationApp.js` and `hud.js` may carry other agents' hunks: do not touch them.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`
  (at most 8 test files per call; `git grep -l "jobsDoorSummary\|firstShiftReceipt\|paidFirstShift" -- test`).
- UI only: no 47-A run.
- `node scripts/fleet/head-link-check.mjs` after you commit.

## Do not touch
`src/systems/**`, `src/data/starterJobs.js`, `src/render/**`, any golden or replay file.
