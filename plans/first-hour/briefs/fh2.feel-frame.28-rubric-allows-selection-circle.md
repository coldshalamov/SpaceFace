# fh2-feel-frame-28-rubric-allows-selection-circle: The reviewer stops failing the selection circle

- **Player gets:** Nothing visible; reviewers stop rejecting the owner's summoning circle as a banned ring.
- **Feel / skill / environment:** Feel: not applicable. Skill: not applicable. Environment: not applicable.
- **Design call:** 00_RULINGS.md 12-07: the selection circle is the one sanctioned ring. scripts/converge/rubric.json L4_no_rings ("no ring drawn around a ship, target, boss") must carry that exception in its text so the L4 blocker does not fail it. Telekinesis marks stay brackets.
- **Build:**
  1. Edit the L4_no_rings criterion text in scripts/converge/rubric.json: add "except the selection circle under the selected unit (owner ruling 12-07)".
  2. Confirm the file still parses and the review script loads it.
- **Files:** scripts/converge/rubric.json. **Lane:** screens.
- **Deletes:** The stale blanket ban wording.
- **Done means on:** Review gate on every change.
- **Check:** node -e to parse the JSON; node scripts/converge/review.mjs --help loads it. No game boot.
- **Budget:** 20 minutes. **Seat:** deepseek.
- **Depends on:** none
- **Wave:** 0
