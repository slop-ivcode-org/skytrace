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

The app requests location only while in use and fetches one nearby-aircraft snapshot when opened or when you tap refresh. It does not poll in the background. The radar and aircraft list work without map credentials or API keys.

## Data and limitations

Skytrace requests nearby aircraft directly from [ADSB.lol](https://adsb.lol/) using the device's current coordinates. Its anonymous tier is limited to 500 requests per day per IP, so people sharing an IP also share that limit. Keep refreshes intentional.

The feed provides aircraft identity and live ADS-B fields such as position, distance, bearing, altitude, speed, and track when available. It does not reliably include departure and destination airports; Skytrace does not guess or display a route.

## Checks

```sh
npm run typecheck
npm test
```
