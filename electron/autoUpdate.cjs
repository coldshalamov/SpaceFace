// PQ-033.01 auto-update: electron-updater wired on the packaged desktop route only.
// Dev and isolated-evidence launches never touch an update feed; a missing or broken
// electron-updater module fails closed into a receipt, never into startup failure.
// The feed itself is declared by the build.publish block in package.json (app-update.yml
// is generated into the package by electron-builder).
'use strict';

function loadUpdaterModule() {
  try {
    return require('electron-updater');
  } catch (_) {
    return null;
  }
}

function reporter(receipt) {
  return typeof receipt === 'function' ? receipt : () => {};
}

function configureAutoUpdate({
  appApi,
  distribution,
  receipt,
  dialogApi,
  browserWindowApi,
  requestRestart,
  updaterModule,
  loadUpdater = loadUpdaterModule,
  checkForUpdates = true,
  isAtTitle = () => false,
  schedule = { setInterval: (...a) => setInterval(...a), clearInterval: (...a) => clearInterval(...a) },
} = {}) {
  const log = reporter(receipt);
  const packaged = !!(appApi && appApi.isPackaged === true);
  if (!packaged) {
    return Object.freeze({ enabled: false, reason: 'unpackaged' });
  }
  // A zip handed to somebody asks no feed for anything, and carries no updater module to ask with.
  if (distribution === 'friend') {
    return Object.freeze({ enabled: false, reason: 'friend-build' });
  }

  const loaded = updaterModule !== undefined ? updaterModule : loadUpdater();
  const autoUpdater = loaded && loaded.autoUpdater;
  if (!autoUpdater || typeof autoUpdater.checkForUpdates !== 'function') {
    log('update-unavailable', { reason: 'electron-updater module missing' });
    return Object.freeze({ enabled: false, reason: 'module-missing' });
  }

  // A downloaded update never interrupts a run: the Restart/Later box waits for the title screen
  // (two consecutive probes, about 4 s of dwell) and is shown at most once per version.
  const POLL_MS = 2000;
  let pendingVersion = null;
  let lastOfferedVersion = null;
  let timer = null;
  let probing = false;
  let titleHits = 0;
  let waitingLogged = false;
  const askTitle = async () => {
    try { return (await isAtTitle()) === true; } catch (_) { return false; }
  };
  const stopPoll = () => {
    if (timer !== null) { try { schedule.clearInterval(timer); } catch (_) { /* ignore */ } timer = null; }
    titleHits = 0;
  };
  const tick = async () => {
    if (probing || pendingVersion === null) return;
    probing = true;
    try {
      titleHits = (await askTitle()) ? titleHits + 1 : 0;
      if (titleHits < 2 || pendingVersion === null) return;
      const version = pendingVersion;
      stopPoll();
      pendingVersion = null;
      lastOfferedVersion = version;
      log('update-offered', { version });
      await promptRestartToInstall({
        dialogApi, browserWindowApi, autoUpdater, requestRestart, version, log, isAtTitle: askTitle,
      });
    } finally {
      probing = false;
    }
  };
  const offerAtTitle = () => {
    if (!waitingLogged) { waitingLogged = true; log('update-offer-waiting', { version: pendingVersion }); }
    if (timer !== null) return;
    titleHits = 0;
    try {
      timer = schedule.setInterval(() => { void tick(); }, POLL_MS);
      if (timer && typeof timer.unref === 'function') timer.unref();
    } catch (_) { timer = null; }
  };

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => log('update-checking', {}));
  autoUpdater.on('update-available', (info) => log('update-available', {
    version: info && info.version ? String(info.version) : '',
  }));
  autoUpdater.on('update-not-available', (info) => log('update-not-available', {
    version: info && info.version ? String(info.version) : '',
  }));
  autoUpdater.on('download-progress', (progress) => log('update-download-progress', {
    percent: progress && Number.isFinite(progress.percent) ? Math.round(progress.percent) : null,
    bytesPerSecond: progress && Number.isFinite(progress.bytesPerSecond)
      ? Math.round(progress.bytesPerSecond) : null,
  }));
  autoUpdater.on('error', (error) => log('update-error', {
    message: error && error.message ? String(error.message).slice(0, 500) : String(error || ''),
  }));
  autoUpdater.on('update-downloaded', (info) => {
    const version = info && info.version ? String(info.version) : '';
    log('update-downloaded', { version });
    if (version && version === lastOfferedVersion) return;
    pendingVersion = version || 'update';
    offerAtTitle();
  });

  if (checkForUpdates) {
    Promise.resolve()
      .then(() => autoUpdater.checkForUpdates())
      .catch((error) => log('update-check-failed', {
        message: error && error.message ? String(error.message).slice(0, 500) : String(error || ''),
      }));
  }
  return Object.freeze({
    enabled: true,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    pending: () => pendingVersion,
    stop: stopPoll,
  });
}

// A downloaded update applies two ways: the player picks Restart, or — if they pick Later or the
// dialog itself cannot run — autoInstallOnAppQuit applies it at the next normal exit.
async function promptRestartToInstall({
  dialogApi, browserWindowApi, autoUpdater, requestRestart, version, log, isAtTitle,
}) {
  const tell = typeof log === 'function' ? log : () => {};
  if (!dialogApi || typeof dialogApi.showMessageBox !== 'function'
    || !autoUpdater || typeof autoUpdater.quitAndInstall !== 'function' || typeof requestRestart !== 'function') {
    tell('update-prompt-skipped', { version, reason: 'no-dialog-or-install' });
    return;
  }
  try {
    // The game window is fullscreen — an unparented prompt can render behind it and never be seen.
    const parent = browserWindowApi && typeof browserWindowApi.getAllWindows === 'function'
      ? browserWindowApi.getAllWindows()[0]
      : null;
    const picked = await dialogApi.showMessageBox(parent || undefined, {
      type: 'info',
      title: 'Update ready',
      message: 'SpaceFace ' + (version || 'update') + ' is ready to install.',
      detail: 'Restart now to apply it, or it will install the next time the game closes.',
      buttons: ['Restart', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (picked && picked.response === 0) {
      // They may have pressed Play while the box was open; a Restart must never land in a run.
      if (typeof isAtTitle === 'function' && !(await isAtTitle())) {
        tell('update-install-deferred', { version, reason: 'left-title' });
        return;
      }
      tell('update-install-requested', { version });
      requestRestart(parent, () => autoUpdater.quitAndInstall());
    } else {
      tell('update-install-deferred', { version });
    }
  } catch (error) {
    tell('update-prompt-failed', {
      message: error && error.message ? String(error.message).slice(0, 500) : String(error || ''),
    });
  }
}

module.exports = { configureAutoUpdate, loadUpdaterModule, promptRestartToInstall };
