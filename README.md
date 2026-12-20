# Skytrace

Ever look up and wonder where that plane is headed? Skytrace helps you find out—whether it’s somewhere fun or somewhere boring... like Idaho. Spot an aircraft overhead, explore its route and details, or search by flight number when no nearby plane turns up.

## What the app does

- **Finds an aircraft overhead:** uses your foreground location and live ADS-B positions to find the closest aircraft estimated within 3 nautical miles.
- **Shows the flight:** displays the callsign, route origin and destination, relative direction and distance, altitude, speed, and track when available.
- **Adds aircraft details:** includes the aircraft type, year, operator, and a photo with its source and license credit when available.
- **Offers a fallback search:** when no overhead aircraft is found—or a location scan cannot run—the app lets you search with a commercial flight number such as `DL1238` or a transmitted callsign such as `DAL1238`. Results are labeled as live or recent.

## How it works

1. Skytrace requests location access while the app is in use and fetches nearby positions from [ADSB.lol](https://adsb.lol/).
2. It estimates current positions from recent reports and selects the closest usable aircraft within 3 NM.
3. For that aircraft, Skytrace looks up route and aircraft details from [map.flights](https://map.flights/), using the aircraft's six-character ICAO address.
4. If there is no aircraft within range, Skytrace shows the manual flight search instead. That search uses map.flights' flight resolver and works without location access.

The app fetches a snapshot when opened and when you tap refresh; it does not poll in the background. No map credentials or API keys are needed for the current keyless setup.

## Run locally

1. Install Node.js and the project dependencies:

   ```sh
   npm install
   ```

2. Start Expo:

   ```sh
   npx expo start
   ```

3. Open the project in Expo Go on a phone or in an Android emulator. Allow foreground location access to use the overhead scan; manual flight search remains available if location is unavailable.

## Build an Android APK

With the Android SDK and Java configured, build a standalone release APK from the project root:

```powershell
cd android
.\gradlew.bat assembleRelease
```

The APK is created at `android\app\build\outputs\apk\release\app-release.apk`. The current release build uses the debug signing key, so it is suitable for local testing, not Play Store distribution. On Windows, if CMake/Ninja reports path-length errors, try building from a shorter checkout path.

## Data notes and attribution

Skytrace estimates an aircraft's current horizontal position from its reported position, speed, track, and report age. Route details come from map.flights and may not be available for every aircraft. A manual search may return a recent flight record when a live flight is unavailable; the app labels it accordingly. Route details are informational, not an official flight plan.

ADSB.lol's anonymous tier allows up to 500 requests per day per IP. map.flights keyless access is rate-limited and the API is in private beta, so availability and route coverage can vary. Skytrace reports when route information cannot be retrieved rather than inventing a route.

When map.flights data is shown, Skytrace displays this required attribution:

> Flight data (c) map.flights, adsb.fi; attribution required. Contains information from Mictronics Aircraft Database, which is made available under the ODC Attribution License (ODC-BY 1.0). Contains information from plane-alert-db (sdr-enthusiasts), which is made available under the Open Database License (ODbL 1.0).

Aircraft photos may have separate photographer credits and licenses, which are shown with the image.

## Checks

```sh
npm run typecheck
npm test
```
