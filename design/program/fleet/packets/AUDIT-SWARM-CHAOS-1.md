# AUDIT-SWARM-CHAOS-1 — why Swarm turns into noise (READ-ONLY investigation)

Seat: Gemini Neon. READ-ONLY: change no tracked file. Write findings with file:line evidence to
RECEIPT.md in your run folder. You may run node tests and small node scripts; do not boot the game.

SpaceFace Swarm is the demo mode: a fast replayable arena run of composed enemy encounters. Its core
pleasure is PHYSICAL: rope/throw rocks and enemies into each other (Katamari-ish weight), so enemies
dying from collisions the PLAYER caused is good and intended. What the owner reports is bad:
1. "Infinitely chaotic: things exploding instantly, so much jostling that enemies start blowing up for
   no reason, and I'm gaining experience and levels for nothing."
2. Earlier agents chased proxies like "action in the first 10 seconds" and piled units around the
   spawn point. The owner wants dozens of distinct, composed threats, not hundreds, and not a pile.
3. Some ships may turn too fast or be tuned wrong; some guns may be tuned wacky.

Investigate and report:
A. SPAWN: where Swarm encounters spawn (file:line), the distance/angle rules from the player, wave
   budgets per round, and whether anything still crowds the player's start or spawns on top of others.
B. COLLATERAL DEATHS: every way an enemy can die without the player — enemy-enemy collision damage,
   rock/debris impact thresholds, chain explosions, hazards, friendly fire — with the damage formulas
   and thresholds. Estimate how often each fires in rounds 1-6 (use any existing headless Swarm
   harness, tests or fixtures; grep for swarm/crucible tests and probes such as scripts/probe-*swarm*).
C. CREDIT: how XP/Scrap/level/kill credit is attributed. Does a death with no player involvement pay
   the player? What would an "assist chain" rule look like (credit only if the player's hit, rope,
   throw, or a body the player launched started the chain within N seconds)?
D. TUNING OUTLIERS: list every Swarm-reachable player hull and enemy hull with turn rate, max speed,
   accel, mass; every player gun with dps, projectile speed, spread, heat. Flag outliers (plain
   judgment against the rest of the roster) with a one-line reason and a suggested value.
E. Proposed fixes, ranked, each with files and expected effect. Keep the physics comedy; remove the noise.
Max 1500 words.
