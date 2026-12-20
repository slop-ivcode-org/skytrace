import type { Aircraft } from './aircraft';

export interface RouteAirport {
  iataCode?: string;
  icaoCode?: string;
  name?: string;
  municipality?: string;
  country?: string;
}

export interface AircraftPhoto {
  uri: string;
  photographer?: string;
  source?: string;
  link?: string;
  license?: string;
  licenseUrl?: string;
  title?: string;
  modified?: boolean;
}

export interface FlightRoute {
  callsign?: string;
  airlineName?: string;
  ticketNumber?: string;
  origin?: RouteAirport;
  destination?: RouteAirport;
  source?: string;
  originSource?: string;
  destinationSource?: string;
  confidence?: number;
  estimated?: boolean;
  routeContradicted?: boolean;
  aircraftTypeName?: string;
  typeCode?: string;
  manufacturer?: string;
  aircraftYear?: number;
  aircraftYearEstimate?: number;
  photo?: AircraftPhoto;
}

export interface FlightNumberLookup {
  route: FlightRoute;
  aircraftHex?: string;
  aircraft?: Aircraft;
  isLive: boolean;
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

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function optionalHttpsUrl(value: unknown): string | undefined {
  const url = optionalString(value);
  return url?.startsWith('https://') ? url : undefined;
}

function mapFlightsAssetUrl(value: unknown): string | undefined {
  const path = optionalString(value);
  if (!path) return undefined;
  if (path.startsWith('/') && !path.startsWith('//')) return `https://map.flights${path}`;
  return optionalHttpsUrl(path);
}

function parseAirport(value: unknown): RouteAirport | undefined {
  if (!isRecord(value)) return undefined;
  const airport: RouteAirport = {
    iataCode: optionalString(value.iata) ?? optionalString(value.iata_code),
    icaoCode: optionalString(value.icao) ?? optionalString(value.icao_code),
    name: optionalString(value.name),
    municipality: optionalString(value.municipality),
    country: optionalString(value.country) ?? optionalString(value.country_name),
  };
  return Object.values(airport).some(Boolean) ? airport : undefined;
}

function parsePhoto(value: unknown): AircraftPhoto | undefined {
  if (!isRecord(value)) return undefined;
  const uri = mapFlightsAssetUrl(value.thumbnail) ?? mapFlightsAssetUrl(value.url);
  if (!uri) return undefined;

  return {
    uri,
    photographer: optionalString(value.photographer),
    source: optionalString(value.source),
    link: mapFlightsAssetUrl(value.link),
    license: optionalString(value.license),
    licenseUrl: optionalHttpsUrl(value.licenseUrl),
    title: optionalString(value.title),
    modified: optionalBoolean(value.modified),
  };
}

function parseLiveAircraft(value: unknown): Aircraft | undefined {
  if (!isRecord(value)) return undefined;
  const hex = optionalString(value.hex);
  if (!hex) return undefined;

  return {
    hex,
    flight: optionalString(value.callsign),
    registration: optionalString(value.registration),
    type: optionalString(value.typecode),
    ...(value.est === true ? { positionEstimated: true } : {}),
    altitudeBaro: value.onGround === true
      ? 'ground'
      : optionalNumber(value.altBaro),
    altitudeGeom: optionalNumber(value.altGeom),
    groundSpeed: optionalNumber(value.gs),
    track: optionalNumber(value.track),
    seenPositionSeconds: optionalNumber(value.seenPos),
  };
}

export function parseFlightRouteResponse(payload: unknown): FlightRoute | null {
  if (!isRecord(payload)) return null;

  const liveFlight = isRecord(payload.liveFlight) ? payload.liveFlight : undefined;
  const route = isRecord(payload.route) ? payload.route : undefined;
  const operator = isRecord(payload.operator) ? payload.operator : undefined;
  const typeSpecs = isRecord(payload.typeSpecs) ? payload.typeSpecs : undefined;
  const state = isRecord(payload.state) ? payload.state : undefined;
  const origin = liveFlight ? parseAirport(liveFlight.origin) : undefined;
  const destination = liveFlight ? parseAirport(liveFlight.dest) : undefined;
  const airlineName = optionalString(operator?.name);
  const aircraftTypeName = optionalString(payload.typeName) ?? optionalString(typeSpecs?.modelName);
  const typeCode = optionalString(payload.typecode);
  const aircraftYear = optionalNumber(payload.year);
  const photo = parsePhoto(payload.photo);
  if (!origin && !destination && !airlineName && !aircraftTypeName && !typeCode && !aircraftYear && !photo) {
    return null;
  }

  const confidence = optionalNumber(route?.confidence);
  return {
    callsign: optionalString(liveFlight?.callsign) ?? optionalString(state?.callsign),
    airlineName,
    origin,
    destination,
    source: origin || destination ? optionalString(route?.source) : undefined,
    originSource: liveFlight
      ? optionalString(liveFlight.originSource) ?? optionalString(route?.originSource)
      : undefined,
    destinationSource: liveFlight
      ? optionalString(liveFlight.destSource) ?? optionalString(route?.destSource)
      : undefined,
    confidence: (origin || destination) && confidence !== undefined && confidence >= 0 && confidence <= 1
      ? confidence
      : undefined,
    estimated: liveFlight
      ? optionalBoolean(liveFlight.estimated) ?? optionalBoolean(route?.estimated)
      : undefined,
    routeContradicted: origin || destination ? optionalBoolean(route?.routeContradicted) : undefined,
    aircraftTypeName,
    typeCode,
    manufacturer: optionalString(typeSpecs?.manufacturer),
    aircraftYear,
    aircraftYearEstimate: optionalNumber(payload.yearEstimate),
    photo,
  };
}

export function parseFlightByCallsignResponse(payload: unknown): FlightNumberLookup | null {
  if (!isRecord(payload) || !isRecord(payload.flight)) return null;

  const flight = payload.flight;
  const live = isRecord(payload.live) ? payload.live : undefined;
  const airline = isRecord(payload.airline) ? payload.airline : undefined;
  const ticket = isRecord(payload.ticket) ? payload.ticket : undefined;
  const origin = parseAirport(flight.origin);
  const destination = parseAirport(flight.dest);
  const ticketNumber = optionalString(ticket?.number);
  const callsign = optionalString(flight.callsign) ?? optionalString(live?.callsign);
  const aircraftHex = optionalString(flight.hex) ?? optionalString(live?.hex);
  const confidence = optionalNumber(flight.confidence);
  const route: FlightRoute = {
    callsign,
    ticketNumber,
    airlineName: optionalString(airline?.name),
    origin,
    destination,
    originSource: optionalString(flight.originSource),
    destinationSource: optionalString(flight.destSource),
    confidence: confidence !== undefined && confidence >= 0 && confidence <= 1
      ? confidence
      : undefined,
    typeCode: optionalString(flight.typecode) ?? optionalString(live?.typecode),
    aircraftTypeName: optionalString(payload.typeName),
    aircraftYear: optionalNumber(payload.year),
    aircraftYearEstimate: optionalNumber(payload.yearEstimate),
    photo: parsePhoto(payload.photo),
  };
  if (!callsign && !ticketNumber && !origin && !destination && !route.airlineName) return null;

  return {
    route,
    aircraftHex: aircraftHex && /^[0-9a-f]{6}$/i.test(aircraftHex)
      ? aircraftHex.toLowerCase()
      : undefined,
    aircraft: parseLiveAircraft(live),
    isLive: live !== undefined,
  };
}

export async function fetchFlightRoute(
  hex: string,
  signal?: AbortSignal,
): Promise<FlightRoute | null> {
  const normalizedHex = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(normalizedHex)) {
    throw new Error('The aircraft address is invalid, so its route cannot be checked.');
  }

  const response = await fetch(
    `https://map.flights/api/v1/aircraft/${encodeURIComponent(normalizedHex)}`,
    { signal },
  );
  if (response.status === 404) return null;
  if (response.status === 403) {
    throw new Error('map.flights denied the lookup. Check API access and the free-key coverage area.');
  }
  if (response.status === 429) {
    throw new Error('map.flights rate limit reached. Wait a little before refreshing.');
  }
  if (!response.ok) {
    throw new Error(`map.flights route lookup returned HTTP ${response.status}. Try again shortly.`);
  }
  return parseFlightRouteResponse(await response.json());
}

export async function fetchFlightByCallsign(
  callsign: string,
  signal?: AbortSignal,
): Promise<FlightNumberLookup | null> {
  const normalizedCallsign = callsign.trim().replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9-]{2,10}$/.test(normalizedCallsign)) {
    throw new Error('Enter a flight number or callsign with 2–10 letters, numbers, or hyphens.');
  }

  const response = await fetch(
    `https://map.flights/api/v1/flights/by-callsign/${encodeURIComponent(normalizedCallsign)}`,
    { signal },
  );
  if (response.status === 404) return null;
  if (response.status === 403) {
    throw new Error('map.flights denied the flight lookup. Check API access and the free-key coverage area.');
  }
  if (response.status === 429) {
    throw new Error('map.flights rate limit reached. Wait a little before searching again.');
  }
  if (!response.ok) {
    throw new Error(`map.flights flight lookup returned HTTP ${response.status}. Try again shortly.`);
  }

  const result = parseFlightByCallsignResponse(await response.json());
  if (!result) {
    throw new Error('map.flights returned an unexpected flight response. Try again shortly.');
  }
  return result;
}
