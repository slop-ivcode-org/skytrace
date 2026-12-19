import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/aircraft.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const aircraftUtils = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const {
  bearingCardinal,
  formatAltitude,
  formatDistance,
  formatGroundSpeed,
  formatHeading,
  formatPositionAge,
  parseAircraftResponse,
} = aircraftUtils;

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
  assert.equal(formatHeading(359.6), '000°');
  assert.equal(bearingCardinal(360), 'N');
  assert.equal(bearingCardinal(45), 'NE');
  assert.equal(formatPositionAge(120), 'Position seen 2m ago');
  assert.equal(formatPositionAge(undefined), 'Position age unavailable');
});
