# fh2-wire-impact-dedupe-consequences: a new contact always delivers its full crash consequence

- **Player gets:** A rock or body thrown into an enemy does its full crash damage, kill and stunt credit again. The impact dedupe (92c566a1915 / dfbcd765041) over-corrected: the swarm-chain replay's impacts fell from 887 to 53, but `combat:collisionConsequence` fell from 44 to 17.
- **Design call (lead, binding):**
  - Every new contact pair (contact begin) emits exactly one `physics:impact` AND its full collision consequence, whatever the dedupe does.
  - Only repeat impacts within one sustained contact are suppressed.
  - Tear-off chips and the "pair already in contact" gate must never swallow the consequence of a new contact or of a hard new hit on a pair that was already touching (a rock thrown into an enemy it was resting against still crashes).
- **Done when:** swarm-chain collision consequences, kills and damage are back near the pre-dedupe values (about 44 consequences, 13 kills, 25 damage, from the 01:51 recording) while raw impacts stay far below 6330 (53 to a few hundred is fine). Prove it with `node scripts/engine/behaviour-lock.mjs` in a private `--dir=.devshots/lock/impact-conseq` (swarm-chain replay) and report the three numbers. One focused test through live physics step, then the collision consequence path: two bodies in sustained contact emit one impact, and a new hard hit from a fresh contact (and a hard re-hit after separation) delivers its consequence.
- **Build:** read `src/core/physics.js` around `_emitOneSg02Impact` and the `_impactContacts` map (92c566a1915), plus `src/core/collisionConsequences.js`. Find which gate drops consequences (the contacts.has skip, the collisionTearOff skip, or the consequence being coupled to the impact emit) and decouple them so the consequence always runs for a contact begin. Fix the cause; do not cap counts. Mind line endings: physics.js is mixed in the shared tree (a past commit flipped it whole); keep your diff small, no whole-file rewrites.
- **Files:** src/core/physics.js, src/core/collisionConsequences.js, src/systems/aftermathWrecks.js, test/physics-impact-once-per-contact.test.mjs. **Lane:** sim
- **Budget:** 60 minutes.

## Risk tier and checks

Tier 3. Moves the swarm-chain replay (back toward the old values): the lead must re-record the goldens afterwards. Manager runs `check:sim:quick` twice and a read-only terra refutation.
