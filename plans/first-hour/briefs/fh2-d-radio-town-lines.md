# fh2-d-radio-town-lines: Each town sounds like itself on the radio: its own written lines

- **Player gets:** Helios traffic talks like a clean hub, Dione like a working yard, and so on: the same ships, with different words, rhythm and sign-offs per town.
- **Design call:** townRadioVoice.js holds, per first-hour town, a short style card (register, favourite phrases, sign-off, how it counts) and a line bank per radio event kind. Lines are chosen through the existing comms line picker keyed on the nearest town; faction voice stays the primary key and the town is the second. Text only: no new recorded voices. House style is neon clockwork, never fantasy, never steam. A test pins that every town has lines for every event kind the traffic radio emits.
- **Build:**
  1. townRadioVoice.js with style cards and line banks for the towns that have stations in the first hour.
  2. Hook the picker in bandRadio.js to read the town bank.
  3. Test through the live emitter: a line from each town differs and none is missing.
- **Files:** src/data/townRadioVoice.js, src/data/bandRadio.js, src/systems/bandRadio.js, src/data/special500/entries-comms-a.js, test/town-radio-voice.test.mjs. **Lane:** sim.
- **Deletes:** Any generic fallback line a town bank now covers.
- **Done-when:** Radio chatter near each town uses that town's bank in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/town-radio-voice.test.mjs; npm run -s check:sim.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-u-traffic-radio
