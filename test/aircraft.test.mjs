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
const { parseFlightRouteResponse } = routeUtils;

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

test('parses route airports and airline from the callsign lookup response', () => {
  const route = parseFlightRouteResponse({
    response: {
      flightroute: {
        callsign: 'ASA664',
        airline: { name: 'Alaska Airlines' },
        origin: { iata_code: 'LAS', icao_code: 'KLAS', municipality: 'Las Vegas' },
        destination: { iata_code: 'SEA', icao_code: 'KSEA', municipality: 'Seattle' },
      },
    },
  });

  assert.equal(route.callsign, 'ASA664');
  assert.equal(route.airlineName, 'Alaska Airlines');
  assert.equal(route.origin.iataCode, 'LAS');
  assert.equal(route.destination.municipality, 'Seattle');
});

test('returns no route when the lookup response has no airport match', () => {
  assert.equal(parseFlightRouteResponse({ response: { flightroute: null } }), null);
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
