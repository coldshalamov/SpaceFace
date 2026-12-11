export const SETTINGS_VERSION = 1;

export const SETTINGS_MIGRATIONS = [
  { from: 0, to: 1, fn(settings) { settings.version = 1; } },
];

// Work on the caller's private copy; leave every existing setting intact.
export function migrateSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  let version = settings.version === undefined ? 0 : settings.version;
  if (!Number.isSafeInteger(version) || version < 0 || version > SETTINGS_VERSION) return null;
  while (version < SETTINGS_VERSION) {
    const step = SETTINGS_MIGRATIONS.find((entry) => entry.from === version);
    if (!step || step.to <= version || step.to > SETTINGS_VERSION) return null;
    step.fn(settings);
    version = step.to;
  }
  return settings;
}
