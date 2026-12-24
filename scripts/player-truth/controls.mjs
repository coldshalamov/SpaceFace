// Common public controls. Keep the caller's waits, pointer path and evidence policy.
export function waypointControl(page) {
  return page.getByRole('button', { name: /^(Set Waypoint|Fly to berth)$/ });
}
