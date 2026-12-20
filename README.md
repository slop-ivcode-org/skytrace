# Skytrace

A mobile app for exploring nearby aircraft from live ADS-B positions.

## Run locally

1. Install Node.js and the project dependencies:

   ```sh
   npm install
   ```

2. Start the Expo development server:

   ```sh
   npx expo start
   ```

3. Open the project in Expo Go on a phone, or launch an available Android emulator. Allow foreground location access when prompted.

The app requests location only while in use and fetches one nearby-aircraft snapshot when opened or when you tap refresh. It does not poll in the background. The flight card and scan status view work without map credentials or API keys.

## Data and limitations

Skytrace requests nearby aircraft directly from [ADSB.lol](https://adsb.lol/) using the device's current coordinates. Its anonymous tier is limited to 500 requests per day per IP, so people sharing an IP also share that limit. Keep refreshes intentional. For the closest aircraft estimated to be within 3 NM, Skytrace makes one lookup using that aircraft's six-character ICAO hex address at the [map.flights aircraft API](https://map.flights/api/v1/aircraft/). It uses the current `liveFlight` route, not a callsign-only route record, and displays the route source and confidence when provided. The same response may include aircraft type, year, operator and a photo with its photographer and license credit.

The map.flights API is in private beta. Its documentation allows anonymous access with a deliberately tight per-IP limit; this app currently uses that keyless access and makes at most one route lookup per scan. map.flights also offers free, non-commercial home keys limited to one 50 km area and its own receiver-network data. API data is provided without an availability guarantee and is not for operationally critical use. If the route service declines or limits a request, Skytrace reports the lookup failure rather than substituting an unverified route.

Skytrace checks for an aircraft overhead first. If it finds a current aircraft within 3 NM, it shows that aircraft and does not offer manual search, even if route information is unavailable. Only when no overhead aircraft is found (or the scan cannot run) does it offer a manual search by commercial flight number (for example, `DL1238`) or transmitted callsign (for example, `DAL1238`). It uses map.flights' current-flight resolver, which can translate IATA flight numbers to callsigns and returns the live flight when available; otherwise it may return a recent flight record, which the app labels separately. If that result has no photo, Skytrace makes one aircraft-detail lookup by hex for the image and additional aircraft details.

The ADS-B feed provides aircraft identity and live fields such as position, horizontal distance in statute miles, bearing, altitude, speed, and track when available. For reports up to 60 seconds old, Skytrace estimates the current horizontal position by extending the reported track and ground speed; older or incomplete reports cannot be used to select a candidate. It selects the closest aircraft whose estimated current position is within 3 NM. This assumes the aircraft maintained its track and speed since the report. map.flights route source/confidence may vary, and route information is not an official flight plan.

map.flights requires this attribution wherever its data is shown: “Flight data (c) map.flights, adsb.fi; attribution required. Contains information from Mictronics Aircraft Database, which is made available under the ODC Attribution License (ODC-BY 1.0). Contains information from plane-alert-db (sdr-enthusiasts), which is made available under the Open Database License (ODbL 1.0).” Aircraft photos may have separate licenses and photographer credits, which Skytrace displays alongside each image.

## Checks

```sh
npm run typecheck
npm test
```
