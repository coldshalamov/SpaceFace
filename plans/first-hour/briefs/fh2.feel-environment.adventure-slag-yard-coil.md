# fh2-feel-environment-adventure-slag-yard-coil: A coil in the first raiders' scrap yard

- **Player gets:** Near the first raid site in Adventure, an Arc Coil stands in a derelict scrap yard, humming. A pilot who learnt to rope it in Swarm can tow it into the raiders; one who has not still has the guns. Adventure picks up the same verb the Foundry taught.
- **Feel / skill / environment:** Feel: the real world gets the same crackling machine the arena has, now out in a living system. Skill: the hook for "the god-tier build a player reached in Swarm becomes the thing to climb toward in the real world"; the coil is the first piece of arena kit met outside the arena. Environment: placed where a player expects industrial equipment, never in a lawful harbour (Helios stays calm).
- **Design call:**
  - Dossier 04: hazard totems are a Swarm and special-places idea; Adventure has none. One place only, in the first hour, so the verb carries over.
  - Place: the raid site the player reaches after the rope lesson (the yard-raid round site from `fh2-content-first-hour-yard-raid-round`; confirm the site id with `git grep` in `adventureArenaSites.js` and `sectors.js`; if that brief changes the site, follow it). Not Helios, not any lawful harbour, not in the player's approach lane.
  - The spot table gains an Adventure entry keyed by site id (`HAZARD_SPOTS_BY_SITE`) consumed by the same director; spawn happens when the site activates and the coil persists for the site's life. The coil's hint card is shared with Swarm (shown once per profile).
  - Replays: if the site is flown in an adventure replay, that replay moves (spawn, rng, ids); re-record only that one and say so. If the site is in no replay, nothing moves. Prefer the site that moves the fewest.
- **Build:**
  1. Add the site spot row and the activation hook to the director.
  2. Write `test/hazard-adventure-site.test.mjs`: the coil spawns when the site activates, not before; it never spawns in a harbour sector; its tow works under Adventure physics (open space, no floor law).
  3. Name the adventure replays that move. This job lands after the Adventure onboarding owner (`fh2-content-first-hour-47a-towed-sample` and the yard-raid round) so the 47-A golden moves once in the post-show re-record, not twice: if `test/47a.telemetry.save-v27.expected.json` moves here, re-record it in this commit only if the onboarding jobs have already landed; otherwise stop and report.
- **Files:** `src/systems/hazardTotems.js`, `src/data/hazardTotems.js`, `src/systems/adventureArenaSites.js`, `src/data/adventureArenaSites.js`, `test/hazard-adventure-site.test.mjs` (new), `design/program/engine/replays`. Read only: `.devshots/dossiers/04-adventure.md`, `src/data/sectors.js`, `plans/first-hour/briefs/fh2.content-first-hour.yard-raid-round.md`. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** A new Adventure save that reaches the first raid site meets a coil there on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/hazard-adventure-site.test.mjs test/adventure-arena-sites.test.mjs test/hazard-tow-1.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check. Never a game boot.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-space-totem-director, fh2-feel-environment-switches-closeout, fh2-content-first-hour-47a-towed-sample
- **Wave:** 4
