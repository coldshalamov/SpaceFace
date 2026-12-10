# fh2-u-ghost-eavesdrop: Run cold beside a group to overhear its plan, then spoof a fake order that reroutes it into your hazards

- **Player gets:** Cold-drifting beside a pack lets you hear where it is going; a spoofed order then sends it somewhere you chose, such as a rock stream or a crusher.
- **Design call:** Stealth's reward is information that becomes a physical opportunity. Trigger it from the built cloak-dark state. An intercept marks the chart and never starts combat. The spoof is one canned order per pack, costs the cold state, and fails if the pack notices you first.
- **Build:**
  1. In src/systems/cloak.js expose a cold-beside-group test with range and time.
  2. In src/systems/bandRadio.js emit the overheard plan and accept one spoof order.
  3. In src/ai/adventureSenses.js make the pack follow a valid spoof.
  4. Add test/u-ghost-eavesdrop.test.mjs: cold and close hears; noisy does not; spoof redirects.
- **Files:** src/systems/cloak.js, src/systems/bandRadio.js, src/ai/adventureSenses.js, test/u-ghost-eavesdrop.test.mjs. **Lane:** sim.
- **Done means on:** A normal Adventure run can overhear and reroute a pack. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-ghost-eavesdrop.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
