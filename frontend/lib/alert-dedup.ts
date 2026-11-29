export interface AlertPayloadLike {
  event_id?: string;
  camera_code?: string;
  vehicle_track_id?: string;
}

/**
 * Prevents duplicate WebSocket alert toasts, sound chimes, and counter increments
 * for the same event_id or repeated (camera_code, vehicle_track_id) within the cooldown window.
 */
export function shouldProcessAlert(
  seenEventIds: Map<string, number>,
  seenTrackAlerts: Map<string, number>,
  data: AlertPayloadLike,
  trackCooldownMs = 120_000
): boolean {
  const now = Date.now();
  const eventTtlMs = 5 * 60_000;

  for (const [id, ts] of seenEventIds.entries()) {
    if (now - ts > eventTtlMs) seenEventIds.delete(id);
  }
  for (const [key, ts] of seenTrackAlerts.entries()) {
    if (now - ts > trackCooldownMs) seenTrackAlerts.delete(key);
  }

  if (data.event_id) {
    if (seenEventIds.has(data.event_id)) {
      return false;
    }
    seenEventIds.set(data.event_id, now);
  }

  if (data.vehicle_track_id) {
    const cam = (data.camera_code || "default").trim().toLowerCase();
    const trackKey = `${cam}::${data.vehicle_track_id.trim()}`;
    const lastSeen = seenTrackAlerts.get(trackKey);
    if (lastSeen !== undefined && now - lastSeen < trackCooldownMs) {
      return false;
    }
    seenTrackAlerts.set(trackKey, now);
  }

  return true;
}
