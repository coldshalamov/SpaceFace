# CX-139: The refusals, consolidated. What Codex must never build, however reasonable it seems

Chunk: M (a guard on every plan) · Read before any plan. If a plan seems to need one of these, it is misread: stop,
re-read it, and log the question in `.devshots/codex/CONFLICTS.md`.

## Never build
1. **A crafting treadmill:** recipes beyond CX-040's three refining tiers.
2. **Loot rarity tiers** as the main information (colour-coded white, green, blue, purple). Rarity can appear only as
   flavour on a name.
3. **Dialogue trees or conversation menus.** Characters speak one radio line at a time (CX-061, CX-108).
4. **Cutscenes** longer than 5 s. **No slow-motion** as a feel effect (R14).
5. **Screen shake, camera punch-zoom, full-screen flashes, chromatic-aberration pulses** (R10).
6. **Rings** around ships, targets, bosses, pickups or glyphs (2026-11-28).
7. **Runtime adaptive quality,** dynamic resolution or governors that change during play (the owner's rule). One
   preset is chosen at boot.
8. **HP scaling** for difficulty. Difficulty is composition (CX-089).
9. **An empire-management dashboard** or spreadsheet screens (§7). No screen whose main content is a rate per minute or
   a list of 100 items.
10. **Accounts, servers, online leaderboards, analytics, telemetry uploads, cloud saves,** or any network call beyond
    loading the game's own files.
11. **Monetisation** of any kind: stores, currencies for money, ads, loot boxes, battle passes, daily login rewards.
12. **Push notifications, pop-ups asking for ratings, newsletters.**
13. **New modes** beyond the plans (Swarm, Adventure, Line Trials inside the Swarm door, the Pit at your yard). **No
    multiplayer.**
14. **New factions, currencies, characters or regions** beyond CX-108, CX-101 and CX-063.
15. **A second system** for an existing idea (CX-081): no second physics, cargo, heat, AI, mission or UI system.
16. **Starter-tool limits:** no overheat lockouts, no ammo starvation, no tools that quit after a second.
17. **Chain reactions the player did not start** (R11).
18. **Billboard sprites, flat radial halos, or blur blobs** standing in for light or effects.
19. **New fonts, colours, or motion curves** outside the tokens (TASTE-RULES).
20. **Copy** not in COPY.md or a plan's table, or the word "demo".

## Targets
An audit test greps for the checkable ones:
- network calls outside asset loading;
- `screenShake` or camera-offset-from-impact;
- `font-synthesis` not set to none;
- `backdrop-filter`;
- rarity colour enums in UI code;
- dynamic resolution flags;
- `Math.random` in sim code.

It fails if any appear.
