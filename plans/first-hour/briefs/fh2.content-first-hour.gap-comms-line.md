# fh2-gap-comms-line: Every Adventure voice line arrives the same way: name plate, text, skip, and a key to hear it again

- **Player gets:** Voice lines appear in one comms strip with the speaker name and portrait, auto-advance, Space to skip, and R to replay the last line. Mission complete and fail use the same strip with a stinger.
- **Feel / skill / environment:** Feel: people talk to you without stopping the fight. Skill: none. Environment: lines wait for a lull, never over a boss.
- **Design call:** Use `comms.js` and `speakerCard.js` as the one component. Line shape {speaker, text, holdSec, priority}. Queue max 3; a lower-priority line is dropped, not delayed past 8 s. Hold = max(2.5 s, 0.045 s per character). R replays the last line, Space skips; pad: Y or Triangle replays. Complete and fail stingers are tagged hero for ducking.
- **Build:** 1. Line queue and priorities in `comms.js`. 2. Speaker card layout, skip and replay inputs. 3. Move episode beats and mission outcomes onto it. 4. Test queue, priority and replay.
- **Files:** `src/ui/comms.js`, `src/ui/speakerCard.js`, `src/ui/calloutVoice.js`, `test/gap-comms-line.test.mjs`. **Lane:** screens
- **Deletes:** The one-off toast and prompt text paths episode beats used.
- **Done means on:** All Adventure episode beats.
- **Check:** `node --test test/gap-comms-line.test.mjs`; `node scripts/ui-bench.mjs --shot=comms`
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-episode-frame
- **Wave:** 2
