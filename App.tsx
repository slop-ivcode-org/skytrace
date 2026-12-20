import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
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
import { fetchFlightRoute, type FlightRoute, type RouteAirport } from './src/routes';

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

interface CommercialCandidate {
  aircraft: Aircraft;
  route: FlightRoute;
  currentPosition: RelativePosition;
}

interface RouteProspect {
  aircraft: Aircraft;
  currentPosition: RelativePosition;
}

const MAX_CURRENT_DISTANCE_NMI = 3;

export default function App() {
  const [screenState, setScreenState] = useState<ScreenState>('loading');
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [coordinates, setCoordinates] = useState<Location.LocationObjectCoords | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [matchState, setMatchState] = useState<MatchState>('matching');
  const [matchMessage, setMatchMessage] = useState('');
  const [candidate, setCandidate] = useState<CommercialCandidate | null>(null);
  const mounted = useRef(true);
  const requestController = useRef<AbortController | null>(null);
  const routeCache = useRef(new Map<string, FlightRoute | null>());

  useEffect(() => {
    mounted.current = true;
    void refreshNearby();
    return () => {
      mounted.current = false;
      requestController.current?.abort();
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
      setScreenState('ready');

      const aircraftWithinRange = nearbyAircraft.flatMap((item) => {
        const currentPosition = estimateCurrentPosition(item);
        if (!currentPosition || currentPosition.distanceNmi > MAX_CURRENT_DISTANCE_NMI) {
          return [];
        }
        return [{ aircraft: item, currentPosition }];
      });

      const prospectsByCallsign = new Map<string, RouteProspect>();
      for (const prospect of aircraftWithinRange) {
        const callsign = prospect.aircraft.flight?.toUpperCase();
        if (!callsign) continue;
        const current = prospectsByCallsign.get(callsign);
        if (
          !current ||
          prospect.currentPosition.distanceNmi < current.currentPosition.distanceNmi
        ) {
          prospectsByCallsign.set(callsign, {
            aircraft: prospect.aircraft,
            currentPosition: prospect.currentPosition,
          });
        }
      }

      if (prospectsByCallsign.size === 0) {
        setMatchMessage(
          nearbyAircraft.length === 0
            ? 'No aircraft positions were reported nearby.'
            : aircraftWithinRange.length > 0
              ? 'Aircraft are estimated within 3 NM, but none has a callsign to check against airline route records.'
              : 'No aircraft with a recent, usable position estimate is within 3 NM right now.',
        );
        setMatchState('none');
        return;
      }

      const lookups: Array<{
        callsign: string;
        prospect: RouteProspect;
        route: FlightRoute | null | undefined;
        failed: boolean;
      }> = [];
      for (const [callsign, prospect] of prospectsByCallsign) {
        if (routeCache.current.has(callsign)) {
          lookups.push({
            callsign,
            prospect,
            route: routeCache.current.get(callsign),
            failed: false,
          });
          continue;
        }
        try {
          const route = await fetchFlightRoute(callsign, controller.signal);
          routeCache.current.set(callsign, route);
          lookups.push({ callsign, prospect, route, failed: false });
        } catch (error) {
          if (controller.signal.aborted) throw error;
          lookups.push({ callsign, prospect, route: null, failed: true });
        }
      }
      if (!mounted.current) return;

      const commercialCandidates = lookups
        .flatMap((result) => {
          if (!result.route?.airlineName) return [];
          return [{
            aircraft: result.prospect.aircraft,
            route: result.route,
            currentPosition: result.prospect.currentPosition,
          }];
        })
        .sort(
          (a, b) => a.currentPosition.distanceNmi - b.currentPosition.distanceNmi,
        );
      const mostLikely = commercialCandidates[0];
      if (mostLikely) {
        setCandidate(mostLikely);
        setMatchState('matched');
      } else if (lookups.some((lookup) => lookup.failed)) {
        setMatchMessage('Some airline route checks failed, so Skytrace could not identify a likely flight. Try refreshing.');
        setMatchState('error');
      } else {
        setMatchMessage(
          `No airline route match was found for ${prospectsByCallsign.size} aircraft estimated within 3 NM.`,
        );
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
          <Text style={styles.subtitle}>The closest airline-matched aircraft estimated within 3 NM.</Text>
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

        {screenState === 'loading' && (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} size="large" />
            <Text style={styles.stateTitle}>Scanning nearby airspace</Text>
            <Text style={styles.stateMessage}>Getting your position and checking for live aircraft.</Text>
          </View>
        )}

        {screenState === 'permission' && (
          <View style={styles.stateCard}>
            <Text style={styles.stateIcon}>◎</Text>
            <Text style={styles.stateTitle}>Location access needed</Text>
            <Text style={styles.stateMessage}>
              Skytrace sends your location to ADSB.lol to find aircraft nearby. Skytrace does not store it.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void openLocationSettings()}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.primaryButtonText}>OPEN LOCATION SETTINGS</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void refreshNearby()}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>TRY AGAIN</Text>
            </Pressable>
          </View>
        )}

        {screenState === 'error' && (
          <View style={styles.stateCard}>
            <Text style={[styles.stateIcon, styles.errorIcon]}>!</Text>
            <Text style={styles.stateTitle}>Couldn’t load the sky</Text>
            <Text style={styles.stateMessage}>{errorMessage}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={refreshing}
              onPress={() => void refreshNearby()}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.primaryButtonText}>TRY AGAIN</Text>
            </Pressable>
          </View>
        )}

        {screenState === 'ready' && (
          <>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>Closest airline-matched aircraft</Text>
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
                <Text style={styles.stateTitle}>Checking likely passes</Text>
                <Text style={styles.stateMessage}>
                  Matching close approach tracks to airline route records.
                </Text>
              </View>
            )}

            {matchState === 'matched' && candidate && (
              <AircraftCard candidate={candidate} />
            )}

            {(matchState === 'none' || matchState === 'error') && (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>
                  {matchState === 'error' ? 'Route lookup unavailable' : 'No airline match nearby'}
                </Text>
                <Text style={styles.emptyMessage}>{matchMessage}</Text>
              </View>
            )}

            <View style={styles.disclaimer}>
              <Text style={styles.disclaimerTitle}>BEST CURRENT TRACK ESTIMATE</Text>
              <Text style={styles.disclaimerText}>
                Skytrace estimates current positions from each report’s age, track and speed, then selects the closest airline-matched aircraft within 3 NM. A route match is not a confirmed flight plan.
              </Text>
            </View>

          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function AircraftCard({ candidate }: { candidate: CommercialCandidate }) {
  const { aircraft, route, currentPosition } = candidate;
  const callsign = aircraft.flight || aircraft.registration || aircraft.hex.toUpperCase();
  const details = [aircraft.registration, aircraft.type].filter(Boolean).join('  ·  ');

  return (
    <View style={styles.aircraftCard}>
      <View style={styles.airlineBadge}>
        <Text style={styles.airlineBadgeText}>LIKELY AIRLINE FLIGHT</Text>
      </View>
      <View style={styles.aircraftHeading}>
        <View style={styles.aircraftIdentity}>
          <Text style={styles.airlineName}>{route.airlineName ?? 'Airline identified'}</Text>
          <Text style={styles.callsign}>{callsign}</Text>
          {details ? <Text style={styles.aircraftDetails}>{details}</Text> : null}
        </View>
        <View style={styles.distancePill}>
          <Text style={styles.distanceValue}>
            {formatRelativePosition(currentPosition.distanceNmi, currentPosition.bearingDegrees)}
          </Text>
          <Text style={styles.distanceDirection}>ESTIMATED NOW</Text>
        </View>
      </View>

      <View style={styles.currentEstimate}>
        <View style={styles.currentEstimateCopy}>
          <Text style={styles.metricLabel}>LAST POSITION REPORT</Text>
          <Text style={styles.currentEstimateValue}>{formatPositionAge(aircraft.seenPositionSeconds)}</Text>
        </View>
        <Text style={styles.currentEstimateAge}>EXTRAPOLATED</Text>
      </View>

      <View style={styles.metricsRow}>
        <Metric label="ALTITUDE" value={formatAltitude(aircraft.altitudeBaro, aircraft.altitudeGeom)} />
        <Metric label="GROUND SPEED" value={formatGroundSpeed(aircraft.groundSpeed)} />
        <Metric label="TRACK" value={formatHeading(aircraft.track)} />
      </View>

      <View style={styles.routePanel}>
        <Text style={styles.routeAirline}>UNVERIFIED DATABASE ROUTE</Text>
        <View style={styles.routeAirports}>
          <AirportSummary label="DB ORIGIN" airport={route.origin} />
          <Text style={styles.routeArrow}>→</Text>
          <AirportSummary label="DB DESTINATION" airport={route.destination} />
        </View>
      </View>

      <Text style={styles.routeSource}>
        ADSBDB matches by callsign and may show another flight’s route. Live ADS-B position does not verify the origin or destination.
      </Text>

    </View>
  );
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
