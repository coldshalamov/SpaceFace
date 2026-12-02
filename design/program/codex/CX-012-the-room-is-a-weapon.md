# CX-012: The room is a weapon. Every arena has kill machines, and a room kill pays more than a bullet

**Director's note · 2026-12-02:** `src/systems/stageKillers.js` does not run in a Swarm run. In Swarm, a machine that kills is an arena toy under the crusher’s law (`_crushBody` in `src/systems/survivalArena.js`), as CX-181 §2 sets out. Read that section before building any Swarm row here; the Foundry rows of this plan are decided there.

Chunk: B/C · Wave 3 · Owners: the arena sets (`src/render/arenaSets/**`), hazards (`src/systems/*hazard*`), and the
kill credit and scrap payout (grep `roomKill`, `killCredit`, `scrap`)

## The owner's words
"it's like Mortal Kombat trying to use the stage as a weapon, or like in Hitman Agent 47 you use the environment to
solve the puzzle." Law 3: rocks, freight, furnaces, crushers, pylons, gravity wells and planets kill what you send into
them, and a room kill pays more.

## Creative call (made)
- **Contextualize:** a room kill must be *discoverable* (you see the machine is deadly before you use it) and
  *rewarding* (it feels and pays better).
- **Approaches considered:**
  - (A) glowing danger outlines;
  - (B) machines that visibly work, so you can see them crush or burn something every few seconds;
  - (C) the kill feed names the machine;
  - (D) a scrap multiplier;
  - (E) a short slow-motion beat. Rejected: R14, no slow-mo as feel.
- **Chosen:** B+C+D. Every kill machine performs its kill on ambient junk on a readable cycle (a crusher stamps a
  crate every 4 s, a furnace mouth flares and eats a drifting can). Players learn by watching, the feed names it, and
  it pays 2×.
- **Amplified:** **signature kills.** Each machine has one named, rare outcome. Throw an enemy into a crusher mid-stamp
  and the feed prints the machine's line; the enemy comes out as a flattened plate that becomes a throwable shield
  for 10 s.
- **Anchor:** Mortal Kombat's stage fatalities and Hitman's accident kills: the stage advertises itself, then rewards
  you for reading it.

## Build
1. **An inventory.** For each Swarm arena and each Adventure combat space on the first-hour route, list its kill
   machines (crusher, furnace, saw, pylon arc, gravity well, conveyor shredder, airlock, planet atmosphere). Every
   Swarm arena needs ≥ 3 kinds and Helios's surroundings ≥ 2. Build the missing ones from existing prop kits
   (`assets/ships/parts/places/`) with the Forge kit (`docs/visual-assets/README.md`).
2. **Advertised cycles.** Each machine works on ambient junk on a 3-6 s cycle, deterministic (`state.rng`, sim time),
   and it is calm (R11): it never kills an enemy the player did not send.
3. **Credit and pay.** A kill whose final damage came from a room machine within 2 s of the player's impulse (throw,
   cannon, Shove, Plow, tow) is a room kill: 2× scrap in Swarm, 1.5× bounty in Adventure. Credit flows through the one
   kill-credit owner. Do not add a second.
4. **The feed names the machine.** Use CX-056's table rows `room-crusher`, `room-furnace`, `room-saw`, `room-pylon`,
   `room-well`, `room-shredder`, `room-airlock`. If CX-056 has not landed, mark the lines `COPY-PENDING`.
5. **Signature kills** (amplified), one per machine type. The crusher's flattened plate is the first; build the others
   to the same pattern, with each outcome's look in a filmstrip.

## Targets
| Target | Measure |
|---|---|
| Every Swarm arena has ≥ 3 machine kinds, and each is reachable by a thrown Wasp from the arena's centre | the arena audit test |
| A Bruiser or Rigger bot's room-kill share is ≥ 25% in rounds 1-10 | `metrics.json` |
| No ambient-cycle machine ever kills an enemy without a player impulse in 30 min of bot play | the bot |
| Filmstrips: one per machine kind, a thrown enemy dying to it | the frames |

## Don'ts
- No chain reactions the player did not start (R11).
- No screen shake.
- Machines are lit by their own sources (a furnace glows from its mouth), never by a halo.
