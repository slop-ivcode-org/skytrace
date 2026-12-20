import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/aircraft.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const aircraftUtils = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const routeSource = await readFile(new URL('../src/routes.ts', import.meta.url), 'utf8');
const compiledRoutes = ts.transpileModule(routeSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const routeUtils = await import(`data:text/javascript;base64,${Buffer.from(compiledRoutes).toString('base64')}`);
const {
  bearingCardinal,
  estimateCurrentPosition,
  formatAltitude,
  formatDistance,
  formatGroundSpeed,
  formatHeading,
  formatPositionAge,
  formatRelativePosition,
  parseAircraftResponse,
} = aircraftUtils;
const {
  fetchFlightByCallsign,
  fetchFlightRoute,
  parseFlightByCallsignResponse,
  parseFlightRouteResponse,
} = routeUtils;

test('parses valid aircraft, ignores malformed entries, and sorts by distance', () => {
  const aircraft = parseAircraftResponse({
    ac: [
      { hex: 'b2', flight: '  SKY42 ', dst: 12.4, dir: 46, gs: 240 },
      { hex: 'a1', flight: 'JET8', dst: 2.2, alt_baro: 18000 },
      { flight: 'NO-ICAO' },
      null,
    ],
  });

  assert.deepEqual(aircraft.map((item) => item.hex), ['a1', 'b2']);
  assert.equal(aircraft[1].flight, 'SKY42');
  assert.equal(aircraft[1].bearingDegrees, 46);
});

test('rejects an unexpected service response with its provided message', () => {
  assert.throws(
    () => parseAircraftResponse({ msg: 'Rate limit reached' }),
    /Rate limit reached/,
  );
});

test('formats missing and available live fields without inventing values', () => {
  assert.equal(formatAltitude('ground'), 'On ground');
  assert.equal(formatAltitude(undefined, 1234), '1,234 ft');
  assert.equal(formatAltitude(undefined, undefined), '—');
  assert.equal(formatGroundSpeed(241.6), '242 kt');
  assert.equal(formatDistance(undefined), '—');
  assert.equal(formatDistance(3.5), '4 mi');
  assert.equal(formatRelativePosition(3.5, 225), '4 mi SW');
  assert.equal(formatRelativePosition(undefined, 45), 'NE of you');
  assert.equal(formatHeading(359.6), '000°');
  assert.equal(bearingCardinal(360), 'N');
  assert.equal(bearingCardinal(45), 'NE');
  assert.equal(formatPositionAge(30), 'Position seen 30s ago');
  assert.equal(formatPositionAge(0.5), 'Position seen just now');
  assert.equal(formatPositionAge(120), 'Position seen 2m ago');
  assert.equal(formatPositionAge(undefined), 'Position age unavailable');
});

test('parses the current aircraft route, provenance, aircraft details, and photo credit', () => {
  const route = parseFlightRouteResponse({
    operator: { name: 'Delta Air Lines' },
    typecode: 'BCS1',
    typeName: 'AIRBUS A220-100',
    year: 2019,
    typeSpecs: { manufacturer: 'AIRBUS' },
    route: {
      confidence: 0.95,
      source: 'observed',
      originSource: 'trajectory',
      routeContradicted: false,
    },
    liveFlight: {
      callsign: 'DAL1238',
      origin: { iata: 'SLC', icao: 'KSLC', municipality: 'Salt Lake City', country: 'US' },
      dest: { iata: 'PDX', icao: 'KPDX', municipality: 'Portland', country: 'US' },
      originSource: 'trajectory',
      estimated: false,
    },
    photo: {
      thumbnail: '/photos/plane_640.webp',
      photographer: 'Ganbaruby',
      source: 'wikimedia',
      link: 'https://commons.wikimedia.org/wiki/File:Plane.jpg',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  });

  assert.equal(route.callsign, 'DAL1238');
  assert.equal(route.airlineName, 'Delta Air Lines');
  assert.equal(route.origin.iataCode, 'SLC');
  assert.equal(route.origin.icaoCode, 'KSLC');
  assert.equal(route.destination.municipality, 'Portland');
  assert.equal(route.source, 'observed');
  assert.equal(route.originSource, 'trajectory');
  assert.equal(route.confidence, 0.95);
  assert.equal(route.aircraftTypeName, 'AIRBUS A220-100');
  assert.equal(route.typeCode, 'BCS1');
  assert.equal(route.aircraftYear, 2019);
  assert.equal(route.manufacturer, 'AIRBUS');
  assert.equal(route.photo.uri, 'https://map.flights/photos/plane_640.webp');
  assert.equal(route.photo.photographer, 'Ganbaruby');
  assert.equal(route.photo.license, 'CC BY-SA 4.0');
});

test('does not present a historical route as current while retaining aircraft details', () => {
  const aircraftInfo = parseFlightRouteResponse({
    route: { origin: { iata: 'SLC' }, dest: { iata: 'PDX' } },
    liveFlight: null,
    typeName: 'AIRBUS A220-100',
    photo: { thumbnail: '/photos/plane_640.webp' },
  });

  assert.ok(aircraftInfo);
  assert.equal(aircraftInfo.origin, undefined);
  assert.equal(aircraftInfo.destination, undefined);
  assert.equal(aircraftInfo.aircraftTypeName, 'AIRBUS A220-100');
  assert.equal(aircraftInfo.photo.uri, 'https://map.flights/photos/plane_640.webp');
});

test('fetches route information by normalized aircraft hex address', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({
      liveFlight: {
        callsign: 'DAL1238',
        origin: { iata: 'SLC' },
        dest: { iata: 'PDX' },
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const route = await fetchFlightRoute(' A06E11 ');
    assert.equal(requestedUrl, 'https://map.flights/api/v1/aircraft/a06e11');
    assert.equal(route.callsign, 'DAL1238');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('returns no route when the aircraft endpoint has no current flight', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 404 });

  try {
    assert.equal(await fetchFlightRoute('a06e11'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('parses a flight-number result with its current route, position, and photo attribution', () => {
  const result = parseFlightByCallsignResponse({
    flight: {
      callsign: 'DAL1238',
      hex: 'a06e11',
      typecode: 'BCS1',
      origin: { iata: 'SLC', icao: 'KSLC', municipality: 'Salt Lake City' },
      dest: { iata: 'PDX', icao: 'KPDX', municipality: 'Portland' },
      originSource: 'trajectory',
      destSource: 'schedule',
      confidence: 0.88,
    },
    airline: { name: 'Delta Air Lines' },
    ticket: { number: 'DL1238', basis: 'link' },
    typeName: 'AIRBUS A220-100',
    yearEstimate: 2019,
    photo: {
      thumbnail: '/photos/plane_640.webp',
      photographer: 'Ganbaruby',
      source: 'commons',
      title: 'N127DU Delta 20210606',
      modified: true,
      link: 'https://commons.wikimedia.org/wiki/File:Plane.jpg',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
    live: {
      hex: 'a06e11',
      callsign: 'DAL1238',
      registration: 'N127DU',
      typecode: 'BCS1',
      onGround: false,
      altBaro: 8950,
      altGeom: 8700,
      gs: 243,
      track: 286.5,
      seenPos: 0,
      est: true,
    },
  });

  assert.ok(result);
  assert.equal(result.isLive, true);
  assert.equal(result.aircraftHex, 'a06e11');
  assert.equal(result.route.ticketNumber, 'DL1238');
  assert.equal(result.route.callsign, 'DAL1238');
  assert.equal(result.route.origin.iataCode, 'SLC');
  assert.equal(result.route.destination.iataCode, 'PDX');
  assert.equal(result.route.originSource, 'trajectory');
  assert.equal(result.route.destinationSource, 'schedule');
  assert.equal(result.route.confidence, 0.88);
  assert.equal(result.route.aircraftYearEstimate, 2019);
  assert.equal(result.route.photo.title, 'N127DU Delta 20210606');
  assert.equal(result.route.photo.modified, true);
  assert.equal(result.aircraft.positionEstimated, true);
  assert.equal(result.aircraft.altitudeBaro, 8950);
  assert.equal(result.aircraft.groundSpeed, 243);
});

test('normalizes flight numbers and resolves them through the current-callsign endpoint', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({
      flight: {
        callsign: 'DAL1238',
        hex: 'a06e11',
        origin: { iata: 'SLC' },
        dest: { iata: 'PDX' },
      },
      ticket: { number: 'DL1238', basis: 'link' },
      live: null,
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const result = await fetchFlightByCallsign(' DL 1238 ');
    assert.equal(
      requestedUrl,
      'https://map.flights/api/v1/flights/by-callsign/DL1238',
    );
    assert.equal(result.route.ticketNumber, 'DL1238');
    assert.equal(result.isLive, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('returns no flight when the callsign resolver has no current record', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 404 });

  try {
    assert.equal(await fetchFlightByCallsign('DL1238'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('projects a fresh aircraft position using report age, speed, and track', () => {
  const estimate = estimateCurrentPosition({
    hex: 'abc123',
    distanceNmi: 5,
    bearingDegrees: 180,
    groundSpeed: 60,
    track: 0,
    seenPositionSeconds: 30,
  });

  assert.ok(estimate);
  assert.ok(Math.abs(estimate.distanceNmi - 4.5) < 0.01);
  assert.equal(estimate.bearingDegrees, 180);
});

test('does not extrapolate a position report older than one minute', () => {
  assert.equal(
    estimateCurrentPosition({
      hex: 'abc123',
      distanceNmi: 5,
      bearingDegrees: 180,
      groundSpeed: 60,
      track: 0,
      seenPositionSeconds: 61,
    }),
    undefined,
  );
});
