# fh2-engine-sim-35: The AI roster stops rebuilding a string key per ship every tick (until the old stack is deleted)

- **Player gets:** Adventure traffic, which still runs on the old stack until jobs 24-28, stops allocating 60-120 KB a second of key text.
- **Feel / skill / environment:** Feel: smoother Adventure traffic. Skill: none. Environment: Adventure sectors.
- **Design call:**
  - Waste 22 F3: `liveRosterMembershipKey` builds an O(n) string per candidate with `profileSignature` doing a JSON.stringify of firstFireAgainst (aiPorts.js:697-708, 2292-2311, 2351-2369), every aiSlot tick, to compare against itself. Stamp a per-entity `rosterRevision` where doctrine, formation, preferred role, faction behaviour or capabilities are written (centralise the stamp in `setEntityDoctrine` and the capability setters first) and key the retained roster on (id, rosterRevision, team). `refreshLiveRosterMembers` already keeps mutable fields fresh.
  - This is a stopgap on a system jobs 24-28 delete; it is kept small (60 minutes) because Adventure is the slowest scene today (20.27 ms). If job 24 lands first, close this job as superseded.
- **Build:**
1. Stamp rosterRevision at the writers; key the roster on it; delete the string-key builders.
2. Test: mutate each covered field one at a time and the roster rebuilds; with no change it does not.
- **Files:** src/systems/aiPorts.js, src/ai/doctrine.js, src/ai/stack.js, test/aiports-roster-revision.test.mjs (new). **Lane:** sim
- **Deletes:** The per-tick roster string keys.
- **Done means on:** On until the stack is deleted. No flag, no default-off switch.
- **Check:** node --test test/aiports-roster-revision.test.mjs; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
