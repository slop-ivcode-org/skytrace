export const SEARCH_RADIUS_NAUTICAL_MILES = 25;

export interface Aircraft {
  hex: string;
  flight?: string;
  registration?: string;
  type?: string;
  positionEstimated?: boolean;
  altitudeBaro?: number | 'ground';
  altitudeGeom?: number;
  groundSpeed?: number;
  track?: number;
  distanceNmi?: number;
  bearingDegrees?: number;
  seenPositionSeconds?: number;
}

export interface RelativePosition {
  distanceNmi: number;
  bearingDegrees: number;
}

export const MAX_POSITION_ESTIMATE_AGE_SECONDS = 60;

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
        ...(entry.est === true ? { positionEstimated: true } : {}),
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
  if (distanceNmi === undefined) return '—';
  const miles = distanceNmi * 1.150779448;
  const displayedMiles = miles < 1 ? miles.toFixed(1) : Math.round(miles).toLocaleString('en-US');
  return `${displayedMiles} mi`;
}

export function formatRelativePosition(distanceNmi?: number, bearingDegrees?: number): string {
  const distance = formatDistance(distanceNmi);
  const direction = bearingDegrees === undefined ? undefined : bearingCardinal(bearingDegrees);
  if (distance !== '—' && direction) return `${distance} ${direction}`;
  if (distance !== '—') return `${distance} away`;
  if (direction) return `${direction} of you`;
  return 'Position unavailable';
}

export function estimateCurrentPosition(aircraft: Aircraft): RelativePosition | undefined {
  const {
    distanceNmi,
    bearingDegrees,
    groundSpeed,
    track,
    seenPositionSeconds,
  } = aircraft;
  if (
    distanceNmi === undefined ||
    bearingDegrees === undefined ||
    groundSpeed === undefined ||
    track === undefined ||
    seenPositionSeconds === undefined ||
    seenPositionSeconds < 0 ||
    seenPositionSeconds > MAX_POSITION_ESTIMATE_AGE_SECONDS
  ) {
    return undefined;
  }

  const initialBearing = (bearingDegrees * Math.PI) / 180;
  const trackRadians = (track * Math.PI) / 180;
  const distanceMeters = distanceNmi * 1852;
  const speedMetersPerSecond = groundSpeed * 0.514444;
  const eastMeters =
    distanceMeters * Math.sin(initialBearing) +
    speedMetersPerSecond * Math.sin(trackRadians) * seenPositionSeconds;
  const northMeters =
    distanceMeters * Math.cos(initialBearing) +
    speedMetersPerSecond * Math.cos(trackRadians) * seenPositionSeconds;
  const projectedDistanceMeters = Math.hypot(eastMeters, northMeters);
  const projectedBearing = (Math.atan2(eastMeters, northMeters) * 180) / Math.PI;

  return {
    distanceNmi: projectedDistanceMeters / 1852,
    bearingDegrees: (projectedBearing + 360) % 360,
  };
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
  if (seconds < 1) return 'Position seen just now';
  if (seconds < 60) return `Position seen ${Math.round(seconds)}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Position seen ${minutes}m ago`;
  return `Position seen ${Math.floor(minutes / 60)}h ago`;
}
