/**
 * Shared geospatial distance and vector similarity helpers.
 */

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6_371_000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function parseCoord(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

export function isValidLatLng(lat: number | null, lng: number | null): boolean {
  return (
    lat !== null &&
    lng !== null &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function evaluateGeofence(params: {
  geofenceEnabled: boolean;
  campusLat: string | number | null | undefined;
  campusLng: string | number | null | undefined;
  radiusMeters: number | null | undefined;
  scanLat: number | null | undefined;
  scanLng: number | null | undefined;
}): {
  checked: boolean;
  isOutOfZone: boolean;
  distanceMeters: number | null;
} {
  if (!params.geofenceEnabled) {
    return { checked: false, isOutOfZone: false, distanceMeters: null };
  }
  const cLat = parseCoord(params.campusLat);
  const cLng = parseCoord(params.campusLng);
  const sLat = parseCoord(params.scanLat);
  const sLng = parseCoord(params.scanLng);
  if (!isValidLatLng(cLat, cLng) || !isValidLatLng(sLat, sLng)) {
    return { checked: false, isOutOfZone: false, distanceMeters: null };
  }
  const distanceMeters = haversineDistanceMeters(cLat!, cLng!, sLat!, sLng!);
  const radius = Math.max(25, Math.min(50_000, params.radiusMeters ?? 250));
  return {
    checked: true,
    isOutOfZone: distanceMeters > radius,
    distanceMeters,
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    magA += x * x;
    magB += y * y;
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function formatDistanceLabel(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}
