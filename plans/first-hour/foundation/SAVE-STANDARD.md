# The save system the foundation builds (lead design call 12-14, revised after Neon's independent design)

Owner, 12-14: "we need a save game system that isn't scrambling or screwing up things and won't cause problems in the
future and if it does it's easy to just start a new game ... autosaves ... wiping things from other game modes that's
weird ... there's most likely an industry standard that can be applied."

Evidence: `.devshots/fleet/runs/NEON-SAVE-DESIGN.neon1.2026-12-14T19-09-39/RECEIPT.md` (Neon's audit of today's stack with
file:line citations; the lead spot-checked three and all held: gz saves dropped by saveLoad.js:280, five RNG streams not
saved at saveSystem.js:1767-1773, achievements/crucible keys treated as tombstone-deletable in sharedPlayerStore.js:217-224).
Today: ~16,800 lines; six competing slot-list authorities; localStorage + IndexedDB pointer + shared disk mirror kept in
sync by hand; restore mutates the live world in place across ~40 async yields; saves back to v1 "supported".
SAVE-3 (31bba2f40ab) is the stop-the-line patch on today's stack. This standard replaces the stack: target ~2,700 lines,
one owner per layer, and an explicit deletion list.

## The standard

1. **One store, one place on disk.** `saveFileStore` owns `<userData>/saves/`. Electron reaches it over preload IPC; the
   local dev server reaches the SAME folder over one binary route, so Chrome and Electron always see the same saves (why
   the shared mirror exists today). IndexedDB only for hosted web builds with no local server, behind the same interface.
   Nothing else touches storage: racing records and ghosts move in too.
2. **Crash-safe writes.** Write `<slot>.sfs.tmp`, fsync the file, verify the incumbent `<slot>.sfs` before promoting it
   to `<slot>.bak`, rename tmp over slot, best-effort directory fsync. A `.bak`-only slot is a valid recovery, never a
   missing slot. IndexedDB: one readwrite transaction for header + file + backup. A write is refused when the incumbent
   was written by a newer schema. One writer lock per profile folder (two shells or tabs cannot interleave).
3. **Namespaces and campaigns by construction.** `profile/` (settings, achievements, racing), `swarm/` (meta progress +
   run resume), `campaigns/<campaignId>/` (one Adventure playthrough: rotating autosaves, quicksave, manual slots, its
   Ironman flag). A session receives a handle to its own folder only, and the store also checks each file's header kind.
   New game mints a new campaign, so it never rotates over an earlier playthrough's autosaves.
4. **Self-authenticating files, no index.** `.sfs` = fixed binary prefix (magic, lengths) + JSON header (kind, schema
   version, game version, campaignId, savedAt, generation, playtime, slot card) + gzip payload, with SHA-256 over all
   the bytes. The slot list is read from headers every time; no separate index file or cache exists.
5. **Capture off the hot threads.** The sim worker takes a plain snapshot at a tick boundary (never mutating the live
   world) and hands it to one save I/O worker that encodes, compresses, hashes and writes. Every RNG stream is captured
   (today five are not). One registry pairs capture, validate and restore for each section.
6. **Shadow load, atomic swap.** A load builds a complete candidate world off to the side with the New game constructor,
   applies and validates every section, physics and motion, and only then swaps it in. A failure leaves the current
   world untouched and says so, offering the `.bak`, then New game.
7. **Versioning for a game in development.** Pure migrations vN to vN+1, each with a fixture. A supported window (set at
   each Play release to cover what the owner may still hold); older saves and saves naming content that no longer
   exists (retired ships, sectors, nodes) are refused cleanly as "Older version, can't be continued" with Delete, never
   half-loaded.
8. **Slots players understand.** Adventure autosaves (three rotating per campaign) at dock, undock, jump, mission end,
   story beat, respawn, quit to title and a calm timer; never over a quicksave or manual slot. Swarm writes its resume
   checkpoint at each between-wave break and on quit; cleared when the run ends. Export, import and "export broken
   file" keep working; Ironman and New Run+ keep working.
9. **Starting over is always easy.** New game: one confirmation, a new campaign. Delete removes a slot and its backup.
   Settings > Data: erase all Adventure campaigns (hold to confirm; profile and Swarm stay).
10. **Import once.** First launch imports today's `player-saves/`, browser localStorage and IndexedDB pointer saves and
    racing stores into the new layout, writes a sentinel so deleted imports never resurrect, and quarantines
    contaminated or pre-window slots outside `campaigns/` (offered via their earlier copy when one is intact).
11. **Proof.** Identical canonical payload bytes on save-load-save, and identical simulation hash after reload (the
    behaviour-lock reload replays with stored continuation and custody); crash test (a write killed at each step leaves a
    loadable slot); cross-mode test (the Swarm handle cannot write a campaign); a migration fixture per supported
    version; two shells at once.
12. **Deletes in the same change.** saveSystem.js's storage paths, sharedPlayerStore.js, playerSaveStore.cjs,
    saveBlobStore.js, saveStoreGeneration.js, the worker storage shim and storageOps relay, main.js unloadHome, the
    slot index and every fallback slot scanner.
