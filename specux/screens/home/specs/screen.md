## Purpose

Describe the overhead-first Skytrace home screen, its manual flight-search fallback, and the information it presents without inventing route details.

## Requirements

### Requirement: Overhead-first results and fallback
Skytrace SHALL scan for a usable nearby aircraft before offering manual flight search. When a current aircraft within 3 NM is found, the manual-search form MUST remain hidden even if route lookup fails.

#### Scenario: Opening or refreshing the screen
- **WHEN** the user opens Skytrace or requests a nearby-aircraft refresh
- **THEN** Skytrace requests foreground location and checks nearby ADS-B positions
- **SHOW** default

#### Scenario: A nearby aircraft has route details
- **GIVEN** a usable current position estimate is within 3 NM and route information is returned
- **WHEN** the nearby scan completes
- **THEN** Skytrace shows the closest aircraft and its available route and telemetry without the manual-search form
- **SHOW** overhead-flight

#### Scenario: No usable aircraft is within range
- **GIVEN** the scan completes without a usable aircraft estimate within 3 NM
- **WHEN** Skytrace presents the scan result
- **THEN** Skytrace explains that no aircraft is overhead and offers flight-number or callsign search
- **SHOW** no-overhead

#### Scenario: Location permission is denied
- **GIVEN** foreground location permission is not granted
- **WHEN** Skytrace cannot run the nearby scan
- **THEN** Skytrace offers location settings and manual flight search
- **SHOW** location-permission

#### Scenario: Nearby scan fails
- **GIVEN** location or the nearby-aircraft service cannot complete the scan
- **WHEN** Skytrace reports the failure
- **THEN** Skytrace offers a retry and manual flight search
- **SHOW** scan-error

#### Scenario: Aircraft is found but route is unavailable
- **GIVEN** a current aircraft within 3 NM is identified but route information is missing or cannot be retrieved
- **WHEN** the route lookup completes
- **THEN** Skytrace explains that route details are unavailable and keeps manual search hidden
- **SHOW** route-unavailable

### Requirement: Manual lookup and truthful flight details
Skytrace SHALL accept a flight number or callsign only when no overhead aircraft is selected. It MUST distinguish live from recent flight records and MUST NOT fabricate an origin, destination, or route provenance.

#### Scenario: Manual search is submitted
- **GIVEN** the manual-search form is visible
- **WHEN** the user submits a flight number or callsign
- **THEN** Skytrace shows that the lookup is in progress
- **SHOW** manual-searching

#### Scenario: A current or recent flight is found
- **GIVEN** the flight resolver returns a current or recent record
- **WHEN** the lookup completes
- **THEN** Skytrace labels the record as live or recent and shows available route, aircraft details, and source attribution
- **SHOW** manual-result

#### Scenario: No flight record matches
- **GIVEN** the resolver returns no current or recent record
- **WHEN** the lookup completes
- **THEN** Skytrace explains that no match was found and leaves the search available
- **SHOW** manual-no-result

#### Scenario: Manual lookup fails
- **GIVEN** the flight lookup service fails or times out
- **WHEN** Skytrace receives the error
- **THEN** Skytrace reports that the lookup could not be completed and leaves the search available
- **SHOW** manual-search-error

#### Scenario: Route endpoints are absent
- **GIVEN** a flight record has no reported origin or destination
- **WHEN** Skytrace displays its details
- **THEN** Skytrace marks the route information as unavailable instead of inferring endpoints
- **SHOW** manual-result