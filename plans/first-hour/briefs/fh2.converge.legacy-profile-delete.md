# fh2-converge-legacy-profile-delete: There is one runtime profile: production

- **Player gets:** Nothing changes. The old 47-A profile and its flag readers are gone, so every run takes the one path players take.
- **Feel / skill / environment:** n/a (backend); one system, not two.
- **Design call:** Converge #22, first half. After `engine.legacy47a-reads` removes the 155 flag reads, delete the legacy profile in `src/runtime/runtimeProfiles.js` (Grep `LEGACY47A`; the profile object and its table), make `production` the process default in `src/data/featureFlags.js` (Grep `defaultProfile|process.env`), and delete the `LEGACY47A` constant. Backends are the second half (`fh2-converge-legacy-backends-delete`). Locate everything by Grep at HEAD, never by line number. The flight half landed in d0621663b25.
- **Build:**
  1. Grep `LEGACY47A|legacy47a|profile === 'legacy` in src, test and scripts.
  2. Delete the profile, the constant and the selector arms; `production` is the only profile name.
  3. Rewrite tests that selected the legacy profile (message "there is one profile: production"). Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/runtime/runtimeProfiles.js`, `src/data/featureFlags.js`, `test/runtime-profiles.test.mjs`, other tests found by Grep. **Lane:** sim
- **Deletes:** The legacy profile, its constant and selector.
- **Done means on:** Every launch uses the production profile with nothing to select.
- **Check:** npm run -s check:sim (exact); node scripts/engine/behaviour-lock.mjs check; node --test on touched tests.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-converge-momentum-shots-delete, engine.legacy47a-reads, fh2-converge-transport-switch-arms-delete
- **Wave:** 3
