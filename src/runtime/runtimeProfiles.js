export const RUNTIME_PROFILES = Object.freeze({
  production: Object.freeze({
    id: 'production',
    label: 'Production',
    systemSet: 'production',
    description: 'Shipped player gameplay: full authoritative system set.',
  }),
});

export const DEFAULT_RUNTIME_PROFILE_ID = 'production';

export function getRuntimeProfile(profileId = DEFAULT_RUNTIME_PROFILE_ID) {
  const id = typeof profileId === 'string' && profileId ? profileId : DEFAULT_RUNTIME_PROFILE_ID;
  // Accept stale launch settings without ever starting a different simulation.
  const profile = id === 'legacy47a' || id === DEFAULT_RUNTIME_PROFILE_ID ? RUNTIME_PROFILES.production : null;
  if (!profile) {
    throw new Error(`Unknown runtime profile: ${id}`);
  }
  return profile;
}
