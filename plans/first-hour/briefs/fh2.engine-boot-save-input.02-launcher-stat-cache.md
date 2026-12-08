# fh2-engine-boot-save-input-02-launcher-stat-cache: Play starts 1.4 seconds sooner: the launcher stops re-reading 98 MB on every launch

- **Player gets:** Typing the Play command reaches the window about 1.4 s earlier, every launch.
- **Feel / skill / environment:** Feel: instant start. Skill: none. Environment: none.
- **Design call:**
- rebuild.D-boot section 1 measured the launcher leg on the owner laptop: `sourceHash` reads and hashes 3,961 files (98 MB) per launch, 1.32 s of the 1.43 s stamp step (`scripts/launch.mjs:178`).
- Design call: hash only what changed. Keep `.devshots/launch-hash-cache.json` (gitignored) mapping `path -> {size, mtimeMs, sha256}`; a file whose size and mtime match is not re-read. The final stamp is still sha256 over the sorted (path, per-file sha) list, so the stamp value is the same as a full re-hash would give and `ensurePlayerBundle` keeps its exact meaning.
- Safety: any cache read or parse error falls back to a full hash (never to "unchanged"). `ensurePlayerBundle` still compares the stamp, the assets tree and the vendor tree exactly as before.
- **Build:**
1. Add the per-file cache inside `sourceHash` (and only there).
2. Test: a temp tree hashed twice gives one value and the second pass reads zero file bodies (spy on readFileSync); touching one file re-reads one; a corrupt cache file falls back to a full hash with the same value as a cold hash.
- **Files:** scripts/launch.mjs, test/launch-source-hash-cache.test.mjs (new). **Lane:** assets
- **Deletes:** The full re-read of every source file per launch.
- **Done means on:** Every Play launch.
- **Check:** `node --test test/launch-source-hash-cache.test.mjs`.
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 1
