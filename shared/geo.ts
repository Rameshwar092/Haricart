/** Distance helpers for the 2 KM service area. All checks that matter run on the server. */
export type LatLng = { latitude: number; longitude: number };

export function isValidLatLng(point: Partial<LatLng> | null | undefined): point is LatLng {
  return Boolean(point) && Number.isFinite(point!.latitude) && Number.isFinite(point!.longitude) && Math.abs(point!.latitude!) <= 90 && Math.abs(point!.longitude!) <= 180 && !(point!.latitude === 0 && point!.longitude === 0);
}

/** Straight-line ("as the crow flies") distance in metres between two GPS points (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isWithinRadius(center: LatLng, point: LatLng, radiusKm: number): boolean {
  return distanceMeters(center, point) <= radiusKm * 1000;
}

export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}