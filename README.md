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

Skytrace requests nearby aircraft directly from [ADSB.lol](https://adsb.lol/) using the device's current coordinates. Its anonymous tier is limited to 500 requests per day per IP, so people sharing an IP also share that limit. Keep refreshes intentional. For aircraft estimated to be within 3 NM now, Skytrace makes one callsign lookup per unique flight using the public [ADSBDB](https://www.adsbdb.com/) API to identify an airline; no API key is required. Each scan therefore makes one nearby-aircraft request plus zero or more route lookups, without background polling.

The ADS-B feed provides aircraft identity and live fields such as position, horizontal distance in statute miles, bearing, altitude, speed, and track when available. For reports up to 60 seconds old, Skytrace estimates the current horizontal position by extending the reported track and ground speed; older or incomplete reports cannot be used to select a candidate. It selects the closest airline-matched aircraft whose estimated current position is within 3 NM. This assumes the aircraft maintained its track and speed since the report. ADSBDB route records are unverified callsign lookups and can be stale or belong to another flight using the same callsign; they do not confirm the aircraft's current origin or destination. Skytrace does not infer missing route details.

## Checks

```sh
npm run typecheck
npm test
```
