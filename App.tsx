import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Aircraft,
  bearingCardinal,
  formatAltitude,
  formatDistance,
  formatGroundSpeed,
  formatHeading,
  formatPositionAge,
  parseAircraftResponse,
  SEARCH_RADIUS_NAUTICAL_MILES,
} from './src/aircraft';

const COLORS = {
  background: '#07111C',
  surface: '#0D1B2A',
  surfaceRaised: '#102234',
  border: '#1C3448',
  text: '#F3F8FC',
  muted: '#8FA6B9',
  accent: '#55E0B4',
  accentDim: '#173F3A',
  warning: '#FFD07A',
  danger: '#FF968E',
  radar: '#21445A',
};

type ScreenState = 'loading' | 'ready' | 'permission' | 'error';

export default function App() {
  const { width } = useWindowDimensions();
  const [screenState, setScreenState] = useState<ScreenState>('loading');
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [coordinates, setCoordinates] = useState<Location.LocationObjectCoords | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  const requestController = useRef<AbortController | null>(null);
  const radarSize = Math.min(width - 72, 300);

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
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);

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
    } catch (error) {
      if (!mounted.current) return;
      const timedOut = controller.signal.aborted;
      setErrorMessage(
        timedOut
          ? 'The aircraft request timed out. Check your connection and try again.'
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
    <SafeAreaView style={styles.safeArea}>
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
          <Text style={styles.eyebrow}>WHAT'S OVERHEAD</Text>
          <Text style={styles.title}>Look up.{'\n'}Know more.</Text>
          <Text style={styles.subtitle}>Live aircraft around your location.</Text>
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
                <Text style={styles.sectionTitle}>Nearby aircraft</Text>
                <Text style={styles.sectionCaption}>
                  {aircraft.length} detected · {SEARCH_RADIUS_NAUTICAL_MILES} NM radius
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

            <View style={styles.radarCard}>
              <View style={styles.radarTopline}>
                <Text style={styles.radarLabel}>LOCAL RADAR</Text>
                <Text style={styles.radarScale}>OUTER RING · {SEARCH_RADIUS_NAUTICAL_MILES} NM</Text>
              </View>
              <Radar aircraft={aircraft} size={radarSize} />
              <View style={styles.radarLegend}>
                <View style={styles.legendDot} />
                <Text style={styles.legendText}>YOUR POSITION</Text>
                <View style={[styles.legendDot, styles.legendAircraft]} />
                <Text style={styles.legendText}>AIRCRAFT</Text>
              </View>
            </View>

            {aircraft.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>A quiet patch of sky</Text>
                <Text style={styles.emptyMessage}>
                  No aircraft positions came through this time. Try again later; aircraft may be outside the 25 NM search radius.
                </Text>
              </View>
            ) : (
              <View style={styles.aircraftList}>
                {aircraft.map((item) => (
                  <AircraftCard aircraft={item} key={item.hex} />
                ))}
              </View>
            )}

            <View style={styles.disclaimer}>
              <Text style={styles.disclaimerTitle}>POSITION DATA, NOT A FLIGHT PLAN</Text>
              <Text style={styles.disclaimerText}>
                This first version shows live ADS-B signals. It does not include verified departure or destination airports.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Radar({ aircraft, size }: { aircraft: Aircraft[]; size: number }) {
  const center = size / 2;
  const radius = size / 2 - 18;
  const rings = [0.34, 0.67, 1];

  return (
    <View style={styles.radarWrap}>
      <View style={[styles.radar, { width: size, height: size }]}>
        {rings.map((fraction) => {
          const diameter = radius * 2 * fraction;
          return (
            <View
              key={fraction}
              style={[
                styles.radarRing,
                {
                  width: diameter,
                  height: diameter,
                  borderRadius: diameter / 2,
                  left: center - diameter / 2,
                  top: center - diameter / 2,
                },
              ]}
            />
          );
        })}
        <View style={[styles.radarAxis, { left: center - 0.5, height: radius * 2, top: center - radius }]} />
        <View style={[styles.radarAxis, { top: center - 0.5, width: radius * 2, left: center - radius }]} />
        <Text style={[styles.radarDirection, { left: center - 5, top: 0 }]}>N</Text>
        <Text style={[styles.radarDirection, { left: size - 13, top: center - 7 }]}>E</Text>
        <Text style={[styles.radarDirection, { left: center - 5, top: size - 16 }]}>S</Text>
        <Text style={[styles.radarDirection, { left: 3, top: center - 7 }]}>W</Text>
        {aircraft.map((item) => {
          if (item.distanceNmi === undefined || item.bearingDegrees === undefined) return null;
          const plottedDistance = Math.min(item.distanceNmi / SEARCH_RADIUS_NAUTICAL_MILES, 1) * radius;
          const angle = (item.bearingDegrees * Math.PI) / 180;
          return (
            <View
              key={item.hex}
              style={[
                styles.aircraftBlip,
                {
                  left: center + Math.sin(angle) * plottedDistance - 5,
                  top: center - Math.cos(angle) * plottedDistance - 5,
                },
              ]}
            />
          );
        })}
        <View style={[styles.userBlip, { left: center - 5, top: center - 5 }]} />
      </View>
    </View>
  );
}

function AircraftCard({ aircraft }: { aircraft: Aircraft }) {
  const callsign = aircraft.flight || aircraft.registration || aircraft.hex.toUpperCase();
  const details = [aircraft.registration, aircraft.type].filter(Boolean).join('  ·  ');

  return (
    <View style={styles.aircraftCard}>
      <View style={styles.aircraftHeading}>
        <View style={styles.aircraftIdentity}>
          <Text style={styles.callsign}>{callsign}</Text>
          {details ? <Text style={styles.aircraftDetails}>{details}</Text> : null}
        </View>
        <View style={styles.distancePill}>
          <Text style={styles.distanceValue}>{formatDistance(aircraft.distanceNmi)}</Text>
          <Text style={styles.distanceDirection}>
            {aircraft.bearingDegrees === undefined ? 'FROM YOU' : bearingCardinal(aircraft.bearingDegrees)}
          </Text>
        </View>
      </View>

      <View style={styles.metricsRow}>
        <Metric label="ALTITUDE" value={formatAltitude(aircraft.altitudeBaro, aircraft.altitudeGeom)} />
        <Metric label="GROUND SPEED" value={formatGroundSpeed(aircraft.groundSpeed)} />
        <Metric label="TRACK" value={formatHeading(aircraft.track)} />
      </View>

      <View style={styles.aircraftFooter}>
        <Text style={styles.hexLabel}>ICAO {aircraft.hex.toUpperCase()}</Text>
        <Text style={styles.ageLabel}>{formatPositionAge(aircraft.seenPositionSeconds)}</Text>
      </View>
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
    fontSize: 40,
    lineHeight: 44,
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
  radarCard: {
    alignItems: 'center',
    padding: 15,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginBottom: 18,
  },
  radarTopline: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 7,
  },
  radarLabel: {
    color: COLORS.text,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  radarScale: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  radarWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  radar: {
    overflow: 'hidden',
  },
  radarRing: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: COLORS.radar,
    backgroundColor: '#0A1824',
  },
  radarAxis: {
    position: 'absolute',
    backgroundColor: '#1B394C',
  },
  radarDirection: {
    position: 'absolute',
    color: '#7894A8',
    fontSize: 9,
    fontWeight: '800',
  },
  aircraftBlip: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.warning,
    borderWidth: 2,
    borderColor: '#493E29',
  },
  userBlip: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: '#275E50',
  },
  radarLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
    marginRight: 6,
  },
  legendAircraft: {
    backgroundColor: COLORS.warning,
    marginLeft: 17,
  },
  legendText: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  aircraftList: {
    gap: 10,
  },
  aircraftCard: {
    padding: 15,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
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
  aircraftFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  hexLabel: {
    color: '#70899D',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  ageLabel: {
    color: '#70899D',
    fontSize: 9,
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
