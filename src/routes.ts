export interface RouteAirport {
  iataCode?: string;
  icaoCode?: string;
  name?: string;
  municipality?: string;
  country?: string;
}

export interface FlightRoute {
  callsign?: string;
  airlineName?: string;
  origin?: RouteAirport;
  destination?: RouteAirport;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function parseAirport(value: unknown): RouteAirport | undefined {
  if (!isRecord(value)) return undefined;
  const airport: RouteAirport = {
    iataCode: optionalString(value.iata_code),
    icaoCode: optionalString(value.icao_code),
    name: optionalString(value.name),
    municipality: optionalString(value.municipality),
    country: optionalString(value.country_name),
  };
  return Object.values(airport).some(Boolean) ? airport : undefined;
}

export function parseFlightRouteResponse(payload: unknown): FlightRoute | null {
  if (!isRecord(payload) || !isRecord(payload.response) || !isRecord(payload.response.flightroute)) {
    return null;
  }

  const route = payload.response.flightroute;
  const origin = parseAirport(route.origin);
  const destination = parseAirport(route.destination);
  if (!origin && !destination) return null;

  const airline = isRecord(route.airline) ? route.airline : undefined;
  return {
    callsign: optionalString(route.callsign),
    airlineName: airline ? optionalString(airline.name) : undefined,
    origin,
    destination,
  };
}

export async function fetchFlightRoute(
  callsign: string,
  signal?: AbortSignal,
): Promise<FlightRoute | null> {
  const response = await fetch(
    `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(callsign.trim())}`,
    { signal },
  );
  if (response.status === 400 || response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Route lookup returned HTTP ${response.status}. Try again shortly.`);
  }
  return parseFlightRouteResponse(await response.json());
}
