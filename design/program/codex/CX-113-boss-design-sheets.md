# CX-113: Boss design sheets. Exact phases, telegraphs, timings, weak points and deaths for all six (implements CX-021)

Chunk: C · Wave 3 · Owners: the capital boss code (`src/combat/capitalBoss*`, `src/ai/combatDoctrine.js`), the Pit
champions from SWARM-BOSSES-1 (landed 2026-12-01: read its receipt), and CX-018's impact kit. The rule: **each boss
is beaten by its verb**. Guns alone deal ≤ 15% of its health per minute. Its verb opens a 6-10 s window of 5× damage.
**Telegraphs** are on the body (CX-015): lights charging, its pose, a short streak. All times are sim seconds.

## Iron Maw (round 5): teaches the Line
- **Body:** a heavy dreadnought with 4 armour plates (2 t each) bolted over a glowing core.
- **Phase 1 (100-50%):**
  - it drives a slow arc and fires a 3-shot cannon burst every 6 s;
  - the burst is telegraphed by the muzzle lights brightening for 1.2 s;
  - a plate's bolts glow when it is latchable (after its first 10% of damage).
- **The verb:** latch a plate and reel at above 70% tension for 1.5 s. The plate tears off and becomes a throwable
  2 t body. The exposed core takes 5× damage for 8 s.
- **Phase 2 (50-0%):**
  - with 2+ plates gone, it rams in straight lines (a 1.5 s wind-up: its engines flare, it crouches);
  - a ram that hits a wall stuns it for 3 s, also a 5× window.
- **Death:** the jaw plate tears off along the seam, the hull splits in two along the seam line, both halves tumble
  (CX-013), and the core flashes on the body only. Feed line: COPY.md.

## Corsair Wing (round 10): teaches Pin
- **Body:** two fast raiders, Port and Starboard, at 40% of a capital's health each.
- **Behaviour:**
  - they strafe in mirrored arcs and swap sides every 8 s;
  - each fires twin lasers, telegraphed by a 0.8 s wing-light chase.
- **The verb:**
  - Pin one: the other breaks off to rescue it, flying a predictable straight line to its partner for 4 s, and takes
    5× damage while rescuing;
  - a thrown or towed partner hitting the other stuns both for 2 s.
- **Death:** the first kill makes the survivor enrage (+30% speed, no new attacks). The last kill shows both wrecks
  tumbling into each other if they are within 400 WU.

## Mirrorjaw Foreman (round 15): teaches Shove and Pull (baiting)
- **Body:** a medium heavy with a mirrored dish jaw.
- **Behaviour:**
  - 3 s after you use a power, it uses the same power from its own position (Pull, Shove, Pin, Bomb or Plow
    equivalents);
  - it lays mines in a ring pattern. The ring is laid flat on the deck, as an arc of mines, not a drawn ring.
- **The verb:**
  - bait it: Pull near its mine field, and its copy Pulls itself and the mines together;
  - its own mines deal 5× to it;
  - Shove its mines back at it.
- **Telegraph:** before copying, its jaw dish glows the copied power's colour for 2 s (CX-052 colours).
- **Death:** its mines chain across its hull, and the dish cracks.

## The Yardmaster (round 20): teaches the room
- **Body:** a command tug fused to the arena's control crane.
- **Behaviour:**
  - it drives the arena's machines: crushers stamp in its chosen pattern, conveyors push, saws cycle;
  - it hides behind machinery and is untargetable by guns from the front;
  - its machine patterns are telegraphed by warning lights on the machines 1.5 s ahead.
- **The verb:**
  - throw or tow bodies into its machines while they are under its control: each machine hit by a thrown body jams for
    6 s and exposes the Yardmaster's cab (5×);
  - lure it over a crusher it is about to stamp, and it takes its own hit.
- **Death:** the crusher it is driving takes it. Its cab is flattened (the Press moment, CX-105 #12).

## The Anvil (round 25): teaches Plow and mass
- **Body:** a stationary fortress, counted as a two-body threat in the pressure contract (CX-021 ruling).
- **Behaviour:**
  - bullets bounce off its front (it is immune from the front 120° arc);
  - it fires slow, heavy shells that become physical rocks when they land (ammunition for you);
  - every 15 s it slams, a shockwave on the deck (a surface wave, no ring) that pushes light bodies away.
- **The verb:** Plow gathers 10+ rocks into a wall. A rock wall hitting its flank at speed deals heavy damage scaled by
  mass. 20 rocks bury it (the moment).
- **Death:** it caves in under the rocks, its lights dying in sections.

## The Forge Regent (round 30): everything
- **Body:** the Forge's core machine, three phases.
- **Phase 1:**
  - armour plates (the Iron Maw lesson);
  - escorts in a Corsair pair (the Pin lesson).
- **Phase 2:**
  - it copies powers (the Mirrorjaw lesson);
  - it drives the arena's machines (the Yardmaster lesson).
- **Phase 3:**
  - frontal immunity, and a rock storm it creates (the Anvil lesson);
  - the arena's lights die except its core (`lights-out`).
- **The finish:** throw any body into its exposed core (the last 10% takes thrown bodies only).
- **Death:** the Forge overloads in three timed light bursts on the core (never full-screen), and the arena lights
  return in sections. Then the CX-108 ledger room, in Adventure context only. In Swarm, the run is won: the Run Over
  screen with `Run won` (COPY: the round plate uses `Production halted.`).

## Build
For each boss: phases as a deterministic state machine, a test per phase transition and per verb window, a
guns-only bot test (it must take over 8 min or fail) and a verb bot test (under 3 min), plus a 12-frame death
filmstrip.

## Targets
CX-021's targets, per boss.
