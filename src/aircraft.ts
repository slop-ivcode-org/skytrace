export const SEARCH_RADIUS_NAUTICAL_MILES = 25;

export interface Aircraft {
  hex: string;
  flight?: string;
  registration?: string;
  type?: string;
  altitudeBaro?: number | 'ground';
  altitudeGeom?: number;
  groundSpeed?: number;
  track?: number;
  distanceNmi?: number;
  bearingDegrees?: number;
  seenPositionSeconds?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function parseAircraftResponse(payload: unknown): Aircraft[] {
  if (!isRecord(payload) || !Array.isArray(payload.ac)) {
    const message = isRecord(payload) ? optionalString(payload.msg) : undefined;
    throw new Error(message ?? 'The aircraft service returned an unexpected response.');
  }

  return payload.ac
    .filter(
      (entry): entry is Record<string, unknown> & { hex: string } =>
        isRecord(entry) && typeof entry.hex === 'string',
    )
    .map((entry) => {
      const barometricAltitude: Aircraft['altitudeBaro'] =
        entry.alt_baro === 'ground' ? 'ground' : optionalNumber(entry.alt_baro);
      return {
        hex: entry.hex.trim(),
        flight: optionalString(entry.flight),
        registration: optionalString(entry.r),
        type: optionalString(entry.t),
        altitudeBaro: barometricAltitude,
        altitudeGeom: optionalNumber(entry.alt_geom),
        groundSpeed: optionalNumber(entry.gs),
        track: optionalNumber(entry.track),
        distanceNmi: optionalNumber(entry.dst),
        bearingDegrees: optionalNumber(entry.dir),
        seenPositionSeconds: optionalNumber(entry.seen_pos),
      };
    })
    .filter((aircraft) => aircraft.hex.length > 0)
    .sort((a, b) => (a.distanceNmi ?? Number.POSITIVE_INFINITY) - (b.distanceNmi ?? Number.POSITIVE_INFINITY));
}

export function bearingCardinal(degrees: number): string {
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const normalized = ((degrees % 360) + 360) % 360;
  return directions[Math.round(normalized / 45) % directions.length];
}

export function formatDistance(distanceNmi?: number): string {
  return distanceNmi === undefined ? '—' : `${distanceNmi.toFixed(1)} NM`;
}

export function formatAltitude(barometric?: number | 'ground', geometric?: number): string {
  if (barometric === 'ground') return 'On ground';
  const altitude = barometric ?? geometric;
  return altitude === undefined ? '—' : `${Math.round(altitude).toLocaleString('en-US')} ft`;
}

export function formatGroundSpeed(speedKnots?: number): string {
  return speedKnots === undefined ? '—' : `${Math.round(speedKnots)} kt`;
}

export function formatHeading(track?: number): string {
  if (track === undefined) return '—';
  const normalized = ((Math.round(track) % 360) + 360) % 360;
  return `${String(normalized).padStart(3, '0')}°`;
}

export function formatPositionAge(seconds?: number): string {
  if (seconds === undefined) return 'Position age unavailable';
  if (seconds < 60) return 'Position seen just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Position seen ${minutes}m ago`;
  return `Position seen ${Math.floor(minutes / 60)}h ago`;
}
