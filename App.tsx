import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Aircraft,
  formatAltitude,
  formatGroundSpeed,
  formatHeading,
  formatPositionAge,
  formatRelativePosition,
  estimateCurrentPosition,
  parseAircraftResponse,
  SEARCH_RADIUS_NAUTICAL_MILES,
  type RelativePosition,
} from './src/aircraft';
import {
  fetchFlightByCallsign,
  fetchFlightRoute,
  type FlightNumberLookup,
  type FlightRoute,
  type RouteAirport,
} from './src/routes';

const COLORS = {
  background: '#07111C',
  surface: '#0D1B2A',
  surfaceRaised: '#102234',
  border: '#1C3448',
  text: '#F3F8FC',
  muted: '#8FA6B9',
  accent: '#55E0B4',
  accentDim: '#173F3A',
  danger: '#FF968E',
};

type ScreenState = 'loading' | 'ready' | 'permission' | 'error';
type MatchState = 'matching' | 'matched' | 'none' | 'error';
type FlightSearchState = 'idle' | 'searching' | 'found' | 'none' | 'error';

interface AircraftCandidate {
  aircraft?: Aircraft;
  route: FlightRoute;
  currentPosition?: RelativePosition;
  isLive: boolean;
  nearby: boolean;
}

const MAX_CURRENT_DISTANCE_NMI = 3;
const FLIGHT_DATA_ATTRIBUTION =
  'Flight data (c) map.flights, adsb.fi; attribution required. Contains information from Mictronics Aircraft Database, which is made available under the ODC Attribution License (ODC-BY 1.0). Contains information from plane-alert-db (sdr-enthusiasts), which is made available under the Open Database License (ODbL 1.0).';

export default function App() {
  const [screenState, setScreenState] = useState<ScreenState>('loading');
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [coordinates, setCoordinates] = useState<Location.LocationObjectCoords | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [matchState, setMatchState] = useState<MatchState>('matching');
  const [matchMessage, setMatchMessage] = useState('');
  const [candidate, setCandidate] = useState<AircraftCandidate | null>(null);
  const [hasOverheadFlight, setHasOverheadFlight] = useState(false);
  const [flightNumber, setFlightNumber] = useState('');
  const [flightSearchState, setFlightSearchState] = useState<FlightSearchState>('idle');
  const [flightSearchMessage, setFlightSearchMessage] = useState('');
  const [flightSearchResult, setFlightSearchResult] = useState<FlightNumberLookup | null>(null);
  const [searchingFlight, setSearchingFlight] = useState(false);
  const mounted = useRef(true);
  const requestController = useRef<AbortController | null>(null);
  const flightSearchController = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    void refreshNearby();
    return () => {
      mounted.current = false;
      requestController.current?.abort();
      flightSearchController.current?.abort();
    };
  }, []);

  async function refreshNearby() {
    if (!mounted.current || refreshing) return;
    setRefreshing(true);
    setErrorMessage('');
    setScreenState('loading');
    setMatchState('matching');
    setMatchMessage('');
    setCandidate(null);
    setHasOverheadFlight(false);
    setFlightSearchState('idle');
    setFlightSearchMessage('');
    setFlightSearchResult(null);
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        if (mounted.current) setScreenState('permission');
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = location.coords;
      const url = `https://api.adsb.lol/v2/lat/${latitude}/lon/${longitude}/dist/${SEARCH_RADIUS_NAUTICAL_MILES}`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Aircraft service returned HTTP ${response.status}. Try again shortly.`);
      }

      const payload: unknown = await response.json();
      const nearbyAircraft = parseAircraftResponse(payload);
      if (!mounted.current) return;
      setCoordinates(location.coords);
      setAircraft(nearbyAircraft);
      setLastUpdated(new Date());

      const aircraftWithinRange = nearbyAircraft
        .flatMap((item) => {
          const currentPosition = estimateCurrentPosition(item);
          if (!currentPosition || currentPosition.distanceNmi > MAX_CURRENT_DISTANCE_NMI) {
            return [];
          }
          return [{ aircraft: item, currentPosition }];
        })
        .sort((a, b) => a.currentPosition.distanceNmi - b.currentPosition.distanceNmi);
      const nearestProspect = aircraftWithinRange[0];

      if (!nearestProspect) {
        setMatchMessage(
          nearbyAircraft.length === 0
            ? 'No aircraft positions were reported nearby.'
            : 'No aircraft with a recent, usable position estimate is within 3 NM right now.',
        );
        setMatchState('none');
        setScreenState('ready');
        return;
      }

      setHasOverheadFlight(true);
      setScreenState('ready');
      let route: FlightRoute | null;
      try {
        route = await fetchFlightRoute(nearestProspect.aircraft.hex, controller.signal);
      } catch (error) {
        if (!mounted.current) return;
        setMatchMessage(
          controller.signal.aborted
            ? 'The overhead aircraft was found, but its route lookup timed out.'
            : error instanceof Error
              ? error.message
              : 'The route service could not be reached.',
        );
        setMatchState('error');
        return;
      }
      if (!mounted.current) return;

      if (route) {
        setCandidate({
          aircraft: nearestProspect.aircraft,
          route,
          currentPosition: nearestProspect.currentPosition,
          isLive: true,
          nearby: true,
        });
        setMatchState('matched');
      } else {
        const identity = nearestProspect.aircraft.flight || nearestProspect.aircraft.hex.toUpperCase();
        setMatchMessage(`No current route information was returned for the closest aircraft (${identity}).`);
        setMatchState('none');
      }
    } catch (error) {
      if (!mounted.current) return;
      const timedOut = controller.signal.aborted;
      setErrorMessage(
        timedOut
          ? 'The aircraft or route request timed out. Check your connection and try again.'
          : error instanceof Error
            ? error.message
            : 'Could not load nearby aircraft. Please try again.',
      );
      setScreenState('error');
    } finally {
      clearTimeout(timeout);
      if (mounted.current) setRefreshing(false);
    }
  }

  async function searchFlightNumber() {
    if (!mounted.current || searchingFlight) return;
    setSearchingFlight(true);
    setFlightSearchState('searching');
    setFlightSearchMessage('');
    setFlightSearchResult(null);
    flightSearchController.current?.abort();
    const controller = new AbortController();
    flightSearchController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      let result = await fetchFlightByCallsign(flightNumber, controller.signal);
      if (!mounted.current) return;
      if (!result) {
        const query = flightNumber.trim();
        setFlightSearchMessage(`No current or recent flight was found for ${query}. Check the number and try again.`);
        setFlightSearchState('none');
        return;
      }

      if (result.aircraftHex && !result.route.photo) {
        try {
          const aircraftDetails = await fetchFlightRoute(result.aircraftHex, controller.signal);
          if (aircraftDetails) {
            result = {
              ...result,
              route: {
                ...result.route,
                airlineName: result.route.airlineName ?? aircraftDetails.airlineName,
                aircraftTypeName: result.route.aircraftTypeName ?? aircraftDetails.aircraftTypeName,
                typeCode: result.route.typeCode ?? aircraftDetails.typeCode,
                manufacturer: result.route.manufacturer ?? aircraftDetails.manufacturer,
                aircraftYear: result.route.aircraftYear ?? aircraftDetails.aircraftYear,
                aircraftYearEstimate:
                  result.route.aircraftYearEstimate ?? aircraftDetails.aircraftYearEstimate,
                photo: aircraftDetails.photo,
              },
            };
          }
        } catch (error) {
          if (controller.signal.aborted) throw error;
          setFlightSearchMessage(
            `Flight found, but aircraft details could not be loaded: ${
              error instanceof Error ? error.message : 'try again later.'
            }`,
          );
        }
      }

      if (!mounted.current) return;
      setFlightSearchResult(result);
      setFlightSearchState('found');
    } catch (error) {
      if (!mounted.current) return;
      setFlightSearchMessage(
        controller.signal.aborted
          ? 'Flight lookup timed out. Check your connection and try again.'
          : error instanceof Error
            ? error.message
            : 'Could not look up that flight. Please try again.',
      );
      setFlightSearchState('error');
    } finally {
      clearTimeout(timeout);
      if (mounted.current) setSearchingFlight(false);
    }
  }

  async function openLocationSettings() {
    try {
      await Linking.openSettings();
    } catch {
      setErrorMessage('Could not open settings. Enable location access for Skytrace in your device settings.');
      setScreenState('error');
    }
  }

  const locationLabel = coordinates
    ? `${Math.abs(coordinates.latitude).toFixed(3)}°${coordinates.latitude >= 0 ? 'N' : 'S'}  ·  ${Math.abs(coordinates.longitude).toFixed(3)}°${coordinates.longitude >= 0 ? 'E' : 'W'}`
    : 'Your location stays on this device';
  const showManualFallback =
    !hasOverheadFlight
    && (screenState === 'permission' || screenState === 'error' || screenState === 'ready');

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.wordmark}>SKYTRACE</Text>
            <Text style={styles.tagline}>THE SKY, A LITTLE CLOSER</Text>
          </View>
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>ADS-B</Text>
          </View>
        </View>

        <View style={styles.titleBlock}>
          <Text style={styles.eyebrow}>FLIGHTS NEAR YOU</Text>
          <Text style={styles.title}>Aircraft overhead</Text>
          <Text style={styles.subtitle}>
            We check for an aircraft overhead first, then offer flight search if none is found.
          </Text>
        </View>

        <View style={styles.locationRow}>
          <View style={styles.locationMark}>
            <Text style={styles.locationMarkText}>◎</Text>
          </View>
          <View style={styles.locationCopy}>
            <Text style={styles.locationHeading}>YOUR LOCATION</Text>
            <Text style={styles.locationValue}>{locationLabel}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh nearby aircraft"
            disabled={refreshing}
            onPress={() => void refreshNearby()}
            style={({ pressed }) => [
              styles.refreshButton,
              pressed && !refreshing && styles.refreshButtonPressed,
              refreshing && styles.refreshButtonDisabled,
            ]}
          >
            {refreshing ? (
              <ActivityIndicator color={COLORS.accent} size="small" />
            ) : (
              <Text style={styles.refreshGlyph}>↻</Text>
            )}
          </Pressable>
        </View>

        {showManualFallback ? (
          <View style={styles.flightSearchCard}>
            <Text style={styles.flightSearchTitle}>
              {screenState === 'ready' ? 'No flight overhead' : 'Search for a flight'}
            </Text>
            <Text style={styles.flightSearchHint}>
              {screenState === 'ready'
                ? matchMessage
                : screenState === 'permission'
                  ? 'Location access is needed to scan overhead. You can search manually or enable location.'
                  : 'The overhead scan could not be completed. You can still search manually.'}
            </Text>
            {screenState === 'permission' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void openLocationSettings()}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}
              >
                <Text style={styles.primaryButtonText}>OPEN LOCATION SETTINGS</Text>
              </Pressable>
            ) : null}
            {screenState === 'error' ? (
              <>
                <Text style={styles.flightSearchFeedback}>{errorMessage}</Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={refreshing}
                  onPress={() => void refreshNearby()}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}
                >
                  <Text style={styles.primaryButtonText}>RETRY OVERHEAD SCAN</Text>
                </Pressable>
              </>
            ) : null}
            <Text style={styles.flightSearchHint}>Enter a flight number or callsign.</Text>
            <View style={styles.flightSearchRow}>
              <TextInput
                accessibilityLabel="Flight number or callsign"
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!searchingFlight}
                onChangeText={(value) => {
                  setFlightNumber(value);
                  setFlightSearchState('idle');
                  setFlightSearchMessage('');
                  setFlightSearchResult(null);
                }}
                onSubmitEditing={() => void searchFlightNumber()}
                placeholder="e.g. DL1238 or DAL1238"
                placeholderTextColor={COLORS.muted}
                returnKeyType="search"
                style={styles.flightInput}
                value={flightNumber}
              />
              <Pressable
                accessibilityRole="button"
                disabled={searchingFlight}
                onPress={() => void searchFlightNumber()}
                style={({ pressed }) => [
                  styles.flightSearchButton,
                  pressed && !searchingFlight && styles.flightSearchButtonPressed,
                  searchingFlight && styles.flightSearchButtonDisabled,
                ]}
              >
                {searchingFlight ? (
                  <ActivityIndicator color={COLORS.background} size="small" />
                ) : (
                  <Text style={styles.flightSearchButtonText}>SEARCH</Text>
                )}
              </Pressable>
            </View>
            {flightSearchState === 'none' || flightSearchState === 'error' ? (
              <Text style={styles.flightSearchFeedback}>{flightSearchMessage}</Text>
            ) : null}
          </View>
        ) : null}

        {showManualFallback && flightSearchState === 'found' && flightSearchResult ? (
          <View style={styles.flightSearchResult}>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>Flight lookup</Text>
                <Text style={styles.sectionCaption}>
                  {flightSearchResult.isLive ? 'Currently transmitting' : 'Most recent flight record'}
                </Text>
              </View>
            </View>
            <AircraftCard
              candidate={{
                route: flightSearchResult.route,
                aircraft: flightSearchResult.aircraft,
                isLive: flightSearchResult.isLive,
                nearby: false,
              }}
            />
            {flightSearchMessage ? (
              <Text style={styles.flightSearchFeedback}>{flightSearchMessage}</Text>
            ) : null}
          </View>
        ) : null}

        {screenState === 'loading' && (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} size="large" />
            <Text style={styles.stateTitle}>Scanning nearby airspace</Text>
            <Text style={styles.stateMessage}>Getting your position and checking for live aircraft.</Text>
          </View>
        )}

        {screenState === 'ready' && hasOverheadFlight && (
          <>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>Closest aircraft</Text>
                <Text style={styles.sectionCaption}>
                  Current position estimate · {aircraft.length} aircraft scanned
                </Text>
              </View>
              <View style={styles.updatedBadge}>
                <Text style={styles.updatedText}>
                  {lastUpdated
                    ? `UPDATED ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                    : 'LIVE POSITIONS'}
                </Text>
              </View>
            </View>

            {matchState === 'matching' && (
              <View style={styles.stateCard}>
                <ActivityIndicator color={COLORS.accent} size="large" />
                <Text style={styles.stateTitle}>Checking the closest aircraft</Text>
                <Text style={styles.stateMessage}>
                Looking up its live route using the aircraft’s transponder address.
                </Text>
              </View>
            )}

            {matchState === 'matched' && candidate && (
              <AircraftCard candidate={candidate} />
            )}

            {(matchState === 'none' || matchState === 'error') && (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>
                  {matchState === 'error' ? 'Route lookup unavailable' : 'No current route nearby'}
                </Text>
                <Text style={styles.emptyMessage}>{matchMessage}</Text>
              </View>
            )}

            <View style={styles.disclaimer}>
              <Text style={styles.disclaimerTitle}>BEST CURRENT TRACK ESTIMATE</Text>
              <Text style={styles.disclaimerText}>
                Skytrace estimates current positions from each report’s age, track and speed, then checks the closest aircraft within 3 NM. Route source and confidence are shown when map.flights provides them; this is not an official flight plan.
              </Text>
            </View>
          </>
        )}
        {(screenState === 'ready' && hasOverheadFlight) || (showManualFallback && flightSearchState === 'found') ? (
          <Text style={styles.dataAttribution}>{FLIGHT_DATA_ATTRIBUTION}</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function AircraftCard({ candidate }: { candidate: AircraftCandidate }) {
  const { aircraft, route, currentPosition } = candidate;
  const callsign = route.ticketNumber
    || route.callsign
    || aircraft?.flight
    || aircraft?.registration
    || aircraft?.hex.toUpperCase()
    || 'Flight details';
  const details = [
    aircraft?.registration,
    route.aircraftTypeName || aircraft?.type,
    route.typeCode,
    route.aircraftYear
      ? `Built ${route.aircraftYear}`
      : route.aircraftYearEstimate
        ? `Approx. built ${route.aircraftYearEstimate}`
        : undefined,
    route.manufacturer,
  ].filter(Boolean).join('  ·  ');
  const photo = route.photo;
  const photoLink = photo?.link;
  const licenseUrl = photo?.licenseUrl;
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => setPhotoFailed(false), [photo?.uri]);
  const photoCredits = photo
    ? [
        `Photo by ${photo.photographer || photo.source || 'map.flights'}`,
        photo.source,
        photo.title,
        photo.modified ? 'modified for display' : undefined,
      ].filter(Boolean).join(' · ')
    : '';

  return (
    <View style={styles.aircraftCard}>
      {photo ? (
        <View style={styles.photoBlock}>
          {photoFailed ? (
            <View style={[styles.aircraftPhoto, styles.photoUnavailable]}>
              <Text style={styles.photoCreditText}>Aircraft photo unavailable</Text>
            </View>
          ) : (
            <Image
              accessibilityLabel={photo.photographer ? `Aircraft photo by ${photo.photographer}` : 'Aircraft photo'}
              onError={() => setPhotoFailed(true)}
              source={{ uri: photo.uri }}
              style={styles.aircraftPhoto}
            />
          )}
          <View style={styles.photoCredit}>
            <Text style={styles.photoCreditText}>{photoCredits}</Text>
            {photo.license ? (
              licenseUrl ? (
                <Text
                  accessibilityRole="link"
                  onPress={() => openAttributionLink(licenseUrl)}
                  style={styles.photoLicense}
                >
                  {photo.license}
                </Text>
              ) : (
                <Text style={styles.photoCreditText}>{photo.license}</Text>
              )
            ) : null}
            {photoLink ? (
              <Text
                accessibilityRole="link"
                onPress={() => openAttributionLink(photoLink)}
                style={styles.photoSourceLink}
              >
                View photo source
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      <View style={styles.airlineBadge}>
        <Text style={styles.airlineBadgeText}>
          {candidate.nearby ? 'AIRCRAFT NEAR YOU' : candidate.isLive ? 'LIVE FLIGHT' : 'RECENT FLIGHT'}
        </Text>
      </View>
      <View style={styles.aircraftHeading}>
        <View style={styles.aircraftIdentity}>
          <Text style={styles.airlineName}>{route.airlineName ?? 'Aircraft identified'}</Text>
          <Text style={styles.callsign}>{callsign}</Text>
          {details ? <Text numberOfLines={2} style={styles.aircraftDetails}>{details}</Text> : null}
        </View>
        {currentPosition ? (
          <View style={styles.distancePill}>
            <Text style={styles.distanceValue}>
              {formatRelativePosition(currentPosition.distanceNmi, currentPosition.bearingDegrees)}
            </Text>
            <Text style={styles.distanceDirection}>ESTIMATED NOW</Text>
          </View>
        ) : null}
      </View>

      {aircraft ? (
        <View style={styles.currentEstimate}>
          <View style={styles.currentEstimateCopy}>
            <Text style={styles.metricLabel}>
              {candidate.nearby ? 'LAST POSITION REPORT' : 'FLIGHT POSITION'}
            </Text>
            <Text style={styles.currentEstimateValue}>
              {formatPositionAge(aircraft.seenPositionSeconds)}
            </Text>
          </View>
          <Text style={styles.currentEstimateAge}>
            {currentPosition
              ? aircraft.positionEstimated ? 'EXTRAPOLATED ESTIMATE' : 'EXTRAPOLATED'
              : aircraft.positionEstimated ? 'ESTIMATED' : candidate.isLive ? 'LIVE' : 'LAST KNOWN'}
          </Text>
        </View>
      ) : null}

      {aircraft ? (
        <View style={styles.metricsRow}>
          <Metric label="ALTITUDE" value={formatAltitude(aircraft.altitudeBaro, aircraft.altitudeGeom)} />
          <Metric label="GROUND SPEED" value={formatGroundSpeed(aircraft.groundSpeed)} />
          <Metric label="TRACK" value={formatHeading(aircraft.track)} />
        </View>
      ) : null}

      <View style={styles.routePanel}>
        <Text style={styles.routeAirline}>
          {route.origin || route.destination
            ? candidate.isLive ? 'CURRENT FLIGHT ROUTE' : 'MOST RECENT FLIGHT ROUTE'
            : 'ROUTE INFORMATION'}
        </Text>
        {route.origin || route.destination ? (
          <View style={styles.routeAirports}>
            <AirportSummary label="ORIGIN" airport={route.origin} />
            <Text style={styles.routeArrow}>→</Text>
            <AirportSummary label="DESTINATION" airport={route.destination} />
          </View>
        ) : (
          <Text style={styles.emptyMessage}>Current origin and destination are not available.</Text>
        )}
      </View>

      <Text style={styles.routeSource}>{formatRouteProvenance(route)}</Text>
    </View>
  );
}

function formatRouteProvenance(route: FlightRoute): string {
  if (!route.origin && !route.destination) {
    return 'No origin or destination was reported for this flight.';
  }
  const details: string[] = [];
  if (route.routeContradicted) details.push('Conflicting route evidence reported');
  if (route.estimated) details.push('Estimated route');
  if (route.source) details.push(`Route source: ${route.source}`);
  if (route.originSource) details.push(`Origin: ${route.originSource}`);
  if (route.destinationSource) details.push(`Destination: ${route.destinationSource}`);
  if (route.confidence !== undefined) {
    details.push(`Confidence ${Math.round(route.confidence * 100)}%`);
  }
  return details.length > 0 ? details.join(' · ') : 'Route provenance not provided by map.flights.';
}

function openAttributionLink(url: string) {
  void Linking.openURL(url).catch((error: unknown) => {
    console.warn('Could not open photo attribution link.', error);
  });
}

function AirportSummary({ label, airport }: { label: string; airport?: RouteAirport }) {
  const code = airport?.iataCode || airport?.icaoCode;
  const place = airport?.municipality || airport?.name || airport?.country || 'Not available';

  return (
    <View style={styles.routeAirport}>
      <Text style={styles.routeAirportLabel}>{label}</Text>
      <Text style={styles.routeAirportCode}>{code ?? '—'}</Text>
      <Text numberOfLines={2} style={styles.routeAirportPlace}>{place}</Text>
      {airport?.name && airport.municipality ? (
        <Text numberOfLines={2} style={styles.routeAirportName}>{airport.name}</Text>
      ) : null}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 42,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 34,
  },
  wordmark: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 2.8,
  },
  tagline: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.65,
    marginTop: 4,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#24534B',
    backgroundColor: '#102C2A',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
    marginRight: 7,
  },
  liveText: {
    color: COLORS.accent,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  titleBlock: {
    marginBottom: 25,
  },
  eyebrow: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.1,
    marginBottom: 10,
  },
  title: {
    color: COLORS.text,
    fontSize: 34,
    lineHeight: 39,
    fontWeight: '800',
    letterSpacing: -1.2,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 14,
    marginTop: 10,
  },
  locationRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginBottom: 24,
  },
  flightSearchCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginBottom: 20,
  },
  flightSearchTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  flightSearchHint: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 4,
    marginBottom: 10,
  },
  flightSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flightInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceRaised,
    color: COLORS.text,
    fontSize: 14,
    paddingHorizontal: 12,
  },
  flightSearchButton: {
    minWidth: 88,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    marginLeft: 8,
    paddingHorizontal: 12,
  },
  flightSearchButtonPressed: {
    opacity: 0.75,
  },
  flightSearchButtonDisabled: {
    opacity: 0.6,
  },
  flightSearchButtonText: {
    color: COLORS.background,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  flightSearchFeedback: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 10,
  },
  flightSearchResult: {
    marginBottom: 20,
  },
  locationMark: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accentDim,
    marginRight: 11,
  },
  locationMarkText: {
    color: COLORS.accent,
    fontSize: 23,
    lineHeight: 27,
  },
  locationCopy: {
    flex: 1,
    minWidth: 0,
  },
  locationHeading: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.25,
    marginBottom: 5,
  },
  locationValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '600',
  },
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceRaised,
    marginLeft: 8,
  },
  refreshButtonPressed: {
    opacity: 0.72,
  },
  refreshButtonDisabled: {
    opacity: 0.6,
  },
  refreshGlyph: {
    color: COLORS.accent,
    fontSize: 25,
    lineHeight: 29,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 13,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  sectionCaption: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 4,
  },
  updatedBadge: {
    borderRadius: 6,
    backgroundColor: COLORS.surfaceRaised,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  updatedText: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  aircraftCard: {
    padding: 15,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  photoBlock: {
    marginBottom: 14,
  },
  aircraftPhoto: {
    width: '100%',
    height: 170,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceRaised,
  },
  photoUnavailable: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoCredit: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 6,
  },
  photoCreditText: {
    color: COLORS.muted,
    fontSize: 9,
    marginRight: 6,
  },
  photoLicense: {
    color: COLORS.accent,
    fontSize: 9,
    textDecorationLine: 'underline',
    marginRight: 8,
  },
  photoSourceLink: {
    color: COLORS.accent,
    fontSize: 9,
    textDecorationLine: 'underline',
  },
  airlineBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    backgroundColor: COLORS.accentDim,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 12,
  },
  airlineBadgeText: {
    color: COLORS.accent,
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  aircraftHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  aircraftIdentity: {
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  callsign: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  aircraftDetails: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 4,
  },
  airlineName: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 5,
  },
  distancePill: {
    alignItems: 'flex-end',
    paddingLeft: 8,
  },
  distanceValue: {
    color: COLORS.accent,
    fontSize: 16,
    fontWeight: '800',
  },
  distanceDirection: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 3,
  },
  currentEstimate: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 11,
    marginBottom: 11,
  },
  currentEstimateCopy: {
    flex: 1,
  },
  currentEstimateValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 4,
  },
  currentEstimateAge: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    textAlign: 'right',
    marginLeft: 8,
  },
  metricsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 11,
  },
  metric: {
    flex: 1,
    minWidth: 0,
  },
  metricLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  metricValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  routePanel: {
    borderRadius: 10,
    backgroundColor: COLORS.surfaceRaised,
    marginTop: 10,
    padding: 11,
  },
  routeAirline: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 10,
  },
  routeAirports: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  routeAirport: {
    flex: 1,
    minWidth: 0,
  },
  routeAirportLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 5,
  },
  routeAirportCode: {
    color: COLORS.accent,
    fontSize: 20,
    fontWeight: '800',
  },
  routeAirportPlace: {
    color: COLORS.text,
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 14,
    marginTop: 3,
  },
  routeAirportName: {
    color: COLORS.muted,
    fontSize: 9,
    lineHeight: 13,
    marginTop: 2,
  },
  routeArrow: {
    color: COLORS.muted,
    fontSize: 19,
    paddingHorizontal: 9,
    marginTop: 14,
  },
  routeSource: {
    color: COLORS.muted,
    fontSize: 9,
    lineHeight: 13,
    marginTop: 10,
  },
  emptyCard: {
    padding: 18,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginBottom: 14,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptyMessage: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  disclaimer: {
    paddingTop: 8,
    paddingBottom: 12,
  },
  dataAttribution: {
    color: COLORS.muted,
    fontSize: 8,
    lineHeight: 12,
    paddingBottom: 16,
  },
  disclaimerTitle: {
    color: '#D5B678',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  disclaimerText: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 17,
  },
  stateCard: {
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 34,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginTop: 2,
  },
  stateIcon: {
    color: COLORS.accent,
    fontSize: 31,
    lineHeight: 37,
    marginBottom: 12,
  },
  errorIcon: {
    width: 34,
    height: 34,
    overflow: 'hidden',
    borderRadius: 17,
    backgroundColor: '#402927',
    color: COLORS.danger,
    textAlign: 'center',
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 34,
  },
  stateTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '700',
    marginTop: 14,
    textAlign: 'center',
  },
  stateMessage: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 18,
  },
  primaryButton: {
    minHeight: 43,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 16,
    marginTop: 2,
  },
  buttonPressed: {
    opacity: 0.8,
  },
  primaryButtonText: {
    color: '#062018',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  secondaryButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  secondaryButtonText: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
});
