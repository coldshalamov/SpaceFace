# SpaceFace on Steam — owner steps (PQ-033.03)

Everything that can be built without a Steamworks partner account is already here. The steps below
are the ones only the account holder can do. Do them in order.

## What is already built

| Piece | Where | Command |
|---|---|---|
| Achievements (16), one source of truth | `src/data/achievements.js` | — |
| Steamworks paste list (API name, display name, description, hidden, icon files) | `build/steam/achievements/achievements.csv` (+ `.vdf`, `.json`) | `npm run steam:achievements` (`npm run check:steam:achievements` fails on drift) |
| Desktop shell Steam adapter (optional `steamworks.js`) | `electron/steamworks.cjs`, id table `electron/steamAchievements.json` | — |
| Store page art, screenshots and achievement icons (achieved + unachieved) at Steam's exact sizes + a local preview of the page | `build/store/steam/` (icons in `achievements/`), `build/store/preview.html` | `npm run build:store-assets` (`npm run check:store-assets`) |
| Unpacked Windows build for a SteamPipe depot + rendered build scripts | `dist/steam/win-unpacked/`, `build/steam/output/` | `npm run dist:steam` |
| SteamPipe script templates | `build/steam/scripts/app_build_APPID.vdf`, `depot_build_DEPOTID.vdf` | — |
| Workshop publish/subscribe for the user content directory (PQ-172.01) | `electron/workshopMods.cjs` + the `workshop()` accessor on the Steam adapter; Settings → Gameplay → Mods shows the row | `npm run check:pq172` |

In game, achievements unlock locally in every build (browser and desktop), show a one-line notice
and are listed under **Achievements** on the title screen's fine line and in Pause → Operations. The
desktop shell mirrors each unlock to Steam when the Steam build carries the `steamworks.js` binding
and Steam is running; otherwise it reports `available: false` and does nothing.

## 1. Create the app (partner site)

1. Create the app on partner.steamgames.com. Note the **App ID**.
2. Under SteamPipe → Depots, note the **Windows depot ID** (create one if needed).
3. Paste both into `build/steam/steam.config.json` (`appId`, `depots.windows`).
4. Under Installation → General Installation → Launch Options, add one launch option: Executable
   `SpaceFace.exe`, Operating System Windows. The depot root is the unpacked build folder, so the
   executable sits at the top of it.

## 2. Achievements (partner site → Stats & Achievements)

Steamworks has no bulk importer for achievements. Add one achievement per row of
`build/steam/achievements/achievements.csv`, in order:

- **API Name** = `api_name` (for example `SF_BERTH_ASSIGNED`). Must match exactly; the shell sends
  these names.
- **Display Name** = `display_name`, **Description** = `description`.
- **Hidden?** = `hidden` (1 = hidden).
- **Set By** = Client.
- **Achieved Icon** = the file in `achieved_icon`, **Unachieved Icon** = the file in `unachieved_icon`
  (64×64 JPEGs drawn from the kit glyph each achievement names; run `npm run build:store-assets`
  first, and `build/store/preview.html` shows every pair beside its achievement).

Publish the Stats & Achievements changes when done.

## 3. Steam Cloud (partner site → Steam Cloud)

The desktop game keeps every save under one folder, `%APPDATA%\SpaceFace\saves` on Windows
(`createSaveFileHost` in `scripts/lib/saveFileHost.cjs`; folder names come from `saveFolder()` in
`src/save/store/sfsCodec.js`), so Auto-Cloud needs no code. Each save is a `.sfs` file with the previous
one beside it as `.bak`. Enable Steam Cloud, set the quota, then add these **Auto-Cloud root paths**, all with
Root `WinAppDataRoaming` and OS Windows:

| Subdirectory | Pattern | Recursive | Holds |
|---|---|---|---|
| `SpaceFace/saves/campaigns` | `*.sfs` | Yes | Adventure flights, one folder per campaign |
| `SpaceFace/saves/campaigns` | `*.bak` | Yes | |
| `SpaceFace/saves/swarm` | `*.sfs` | No | the Swarm run to continue; the wallet, purchases and stars |
| `SpaceFace/saves/swarm` | `*.bak` | No | |
| `SpaceFace/saves/profile` | `achievements.sfs` | No | achievements |
| `SpaceFace/saves/profile` | `achievements.bak` | No | |
| `SpaceFace/saves/profile` | `crucible.sfs` | No | Swarm records and best runs |
| `SpaceFace/saves/profile` | `crucible.bak` | No | |
| `SpaceFace/saves/profile` | `racing.sfs` | No | circuit times and ghosts |
| `SpaceFace/saves/profile` | `racing.bak` | No | |

Do not use `*.sfs` on `profile`. These stay on the machine:

- `settings` (graphics belong to the machine) and `page-prefs`;
- `legacy-import-v1`, which records that this machine's older saves were brought in. On a second machine
  it would stop that machine's own older saves from being imported;
- the `quarantine` folder, `*.damaged-*`, `*.sfs.tmp` and `.writer-lock`. The patterns above miss them all.

Race medals, cups and paint, and the logbook's pictures, live in the game window's own storage, not in
this folder, so Steam Cloud does not carry them.

- **Quota:** 512 MB per user and 500 files. A campaign usually holds three autosaves, a quick save and
  a manual save, ten files with their `.bak` copies; `swarm` and `profile` add ten more. The game refuses
  to write a file over 12.3 MB (`MAX_SFS_BYTES`) and does not limit how many campaigns or named saves a player keeps.
- The `steam_autocloud.vdf` Steam drops in a folder is ignored by the save reader.
- Steam syncs these files when the game launches and exits, so a Steam launch always starts from the
  newest cloud copy.

When macOS or Linux depots ship, set every row's OS to Cross-Platform (Steam requires it for overrides) and
add a **root override** to `MacAppSupport` for macOS. On Linux the folder is under `~/.config`, which has no Steam
root of its own: override to `LinuxHome` with **Replace Path** and `.config/SpaceFace/saves/...` per row. Check the
folder's exact name on each system first; Linux file names are case-sensitive.

## 4. Steam build of the desktop shell

The `steamworks.js` native binding is intentionally not a dependency of the normal build. For the
Steam build only:

```sh
npm install steamworks.js
npm run dist:steam
```

`npm run dist:steam`:

1. builds the bundle (`--skip-bundle` reuses `build/web`);
2. packs an unpacked Windows directory build into `dist/steam/win-unpacked/`, stamped
   `spacefaceDistribution: "steam"` in the packaged `package.json` — a Steam build never runs the
   GitHub self-updater (Steam delivers updates) and arms the Steam overlay and achievements at launch;
3. unpacks `steamworks.js` from the asar when it is installed (the `.node` file and the Steam API
   redistributable must sit on disk beside each other);
4. writes `build/steam/output/app_build_<appId>.vdf` and `depot_build_<depotId>.vdf` pointing at that
   folder and prints the upload command.

`npm run dist` (the direct-download installer) is unchanged.

Useful switches while testing a Steam build: `SPACEFACE_STEAM_APP_ID=<appId>` lets the shell start
Steam integration when launched outside the Steam client; `SPACEFACE_STEAM=0` turns Steam off;
`SPACEFACE_STEAM_OVERLAY=0` keeps the overlay's Chromium switches off.

**Check the overlay's cost before uploading.** Steam's overlay (Shift+Tab and its achievement popup)
needs Chromium's `in-process-gpu` and `disable-direct-composition` switches, and steamworks.js also
asks each window to repaint 60 times a second so the overlay keeps drawing over still screens. That
changes how the GPU process runs, and no instrument in this repo can see it: the runtime witness
(`npm run probe:runtime-witness`) launches the development shell as an isolated evidence run, where
Steam stays off. So start the Steam build from the Steam client twice and fly the same stretch: once
as is, once with the launch argument `--no-steam-overlay` (Steam library → SpaceFace → Properties →
Launch Options). If the overlay run is less smooth, put `--no-steam-overlay` in the Arguments of the
launch option from step 1 so every player gets it. Achievements still unlock with the overlay off;
only the overlay itself is lost. Windows launch options carry arguments, not environment variables,
so `SPACEFACE_STEAM_OVERLAY=0` is for local testing only. Direct builds never take these switches.

## 5. Upload with SteamPipe

With the Steamworks SDK's `steamcmd` (log in with a builder account; Steam Guard will ask for a code):

```sh
steamcmd +login <builder_account> +run_app_build <repo>\build\steam\output\app_build_<appId>.vdf +quit
```

Set `"setLiveBranch"` in `steam.config.json` to a beta branch name (for example `internal`) to put
the build live there automatically; Steam never lets a script set the default branch.

## 6. Store page

Run `npm run build:store-assets`, open `build/store/preview.html` to review the page locally, then
upload from `build/store/steam/`:

| Partner site slot | File | Size |
|---|---|---|
| Header capsule | `header_capsule.png` | 920 × 430 |
| Small capsule | `small_capsule.png` | 462 × 174 |
| Main capsule | `main_capsule.png` | 1232 × 706 |
| Vertical capsule | `vertical_capsule.png` | 748 × 896 |
| Page background | `page_background.png` | 1438 × 810 |
| Library capsule | `library_capsule.png` | 600 × 900 |
| Library header | `library_header.png` | 920 × 430 |
| Library hero (no text) | `library_hero.png` | 3840 × 1240 |
| Library logo (transparent) | `library_logo.png` | 1280 × 720 |
| Screenshots (gameplay) | `screenshot_01.png` … | 1920 × 1080 |

Store copy for all five launch languages is in `src/localization/storeCopy.js`.

Then submit the store page and the build for Steam review from the partner site.

## 7. Workshop (content packs, PQ-172.01)

The Steam build exposes Workshop publish/subscribe for the user content directory
(`electron/workshopMods.cjs` over the same optional `steamworks.js` binding). On the partner site:

1. Under **Workshop → General**, enable Steam Workshop for the app (UGC, "in-game or on disk" items).
2. Nothing else needs configuring: items are created with `createItem`/`updateItem` at publish time
   and tagged `spaceface-content-pack`.

Player-side: **Settings → Gameplay → Mods** lists every pack in the content directory, offers
**Publish to Workshop** for local packs, and **Sync subscribed Workshop items** mirrors subscribed
items into `workshop-<itemId>` folders under the same directory the JSON loader scans. Workshop
packs are data-only — mirrored JSON goes through the same validators as hand-dropped packs, and
script mods are not possible.
