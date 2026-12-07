# Maintaining and testing TownshipGo

A resident choosing an entrance in Kuala Lumpur, a reviewer checking a kerb and a facilities team reopening a path all work with the same dataset release. When changing any of these flows, start at the relevant entry point below and run its checks against a known snapshot.

## Where to make a change

The filenames in the last column are in [the test directory](../tests). Run a single suite with `node --test tests/<filename>`.

| Change | Source and behaviour to preserve | Focused checks |
| --- | --- | --- |
| First visit, starting point, profile and display | [Resident screen](../app/resident/page.tsx) coordinates the active journey. [Display settings](../components/resident/DisplaySettings.tsx) and [device preferences](../components/resident/useResidentDisplay.ts) manage text, contrast and display choices. Keep saved choices readable and the map usable with the sheet minimised. | `walking-profile.test.mjs`, `start-points.test.mjs`, [resident browser journey](../scripts/check-resident-browser.mjs) |
| Area data, disruptions and weather | [Resident network](../components/resident/useResidentNetwork.ts) loads paths and places together, then refreshes reports and observations. [Weather](../components/resident/useResidentWeather.ts) refreshes an area or rounded city cell independently. Keep the dataset ID, observation time and forecast time distinct. | `pages.test.mjs`, `visible-poll.test.mjs`, `verification-and-comfort.test.mjs` |
| Walking directions, rest stops and no-match explanations | [Graph and edge costs](../lib/routing.ts) represent walkable connections. [Personalised journeys](../lib/journeys.ts) apply hard constraints, time windows, rest stops and entrance checks. [Planner dispatch](../lib/planning-dispatch.ts) is the common entry point for the resident app and downloaded planner. | `journeys.test.mjs`, `real-pilot.test.mjs`, `planner-client.test.mjs` |
| 2D and 3D maps, shade and levels | [Resident map](../components/map/ResidentMap.tsx) displays the shared network. [Pedestrian world](../lib/pedestrian-world.ts) joins source attributes by release, and [route shade](../lib/route-shade.ts) evaluates the selected path and time. Keep mapped, modelled and checked values distinguishable. | `map-cartography.test.mjs`, `pedestrian-world.test.mjs`, `solar-shade.test.mjs` |
| Nearby places, Sidequest and indoor routes | [Sidequest](../lib/sidequest.ts) selects from qualifying places. [Indoor routing](../lib/indoor-routing.ts) joins mapped floors and connections. [Place contributions](../lib/discovery-contributions.ts) handles local feedback. Preserve strict walking needs and explicit gaps in indoor coverage. | `sidequest-indoor.test.mjs`, `everyday-walking.test.mjs` |
| Private routines, saved walks and history | [Walk library](../lib/walk-library.ts) handles device data and evidence included in a walk pack. [Usual routes](../lib/usual-routes.ts) identifies changes relevant to a saved journey. Preserve old saved records when updating their format. | `resident-walking.test.mjs`, `neighbourhood-reliability.test.mjs`, `profile-activity.test.mjs` |
| Field checks, community guides and repair cases | [Verification](../lib/verification.ts) resolves individual fields at a specified time. [Survey priorities](../lib/survey-priority.ts) selects targets. [Server operations](../lib/server) persist case history, enforce staff roles and accept repair reinspection. Closing a case requires matching evidence. | `community-walking.test.mjs`, `survey-priority.test.mjs`, `repair-lifecycle.test.mjs`, `postgres-api.integration.mjs` |
| Photo assessment and maintenance planning | [Accessibility audit](../lib/accessibility-audit.ts) describes what an image can support. [Repair optimizer](../lib/repair-optimizer.ts) compares budgets and [maintenance impact](../lib/maintenance-impact.ts) evaluates reachable destinations. Keep suggested observations and simulated gains labelled. | `accessibility-audit.test.mjs`, `photo-hazard.test.mjs`, `repair-optimizer.test.mjs` |
| New sources and deployments | [OSM refresh](../scripts/refresh-regional-osm.mjs) prepares regional input. [Client data build](../scripts/build-client-data.mjs) generates the worker, map data and offline packs. Change the TypeScript source under `lib/` and rebuild to update both planners. | `osm-pbf-refresh.test.mjs`, `pilot-data.test.mjs`, `offline-neighbourhoods.test.mjs` |

## Reproduce the release checks

Use Node 24 and a dedicated local PostGIS database. From the repository root, run the following in order. The integration suite starts the production server against temporary test databases.

```bash
npm ci
npm run db:up
npm run db:setup
npm run lint
npm run typecheck
npm test
npm run build
npm run test:integration
```

To check the public site, build its export and exercise it in Chromium. The browser dependency lives in the ignored `.local` directory. The runner starts and closes its own local server. CI performs this check before uploading the Pages build.

```bash
npm run build:pages
npm run check:pages
npm install --prefix .local/pilot-ui --no-audit --no-fund --ignore-scripts playwright@1.62.1
.local/pilot-ui/node_modules/.bin/playwright install --with-deps chromium
PLAYWRIGHT_MODULE="$PWD/.local/pilot-ui/node_modules/playwright/index.mjs" npm run test:pilot-ui
```

The public site supports map exploration and downloaded routes. Use the Next.js server with PostGIS for a live report, staff assignment or reinspection. The static and server builds share a build directory. To serve the live version after testing the static export, run `npm run build`, then `npm start`. Use the [staff access guide](imagine-cup/institutional-access.md) for pilot accounts.

## Measure a routing change

`node scripts/benchmark-resident-pilot.mjs 21` replays the archived Pasar Seni walking start to Central Market with the senior profile. It loads 8,304 edges and performs one warm-up before timing 21 searches. Compare the reported median, p95 and result hash on the same machine and Node version. The hash covers all returned alternatives and their evidence. Map drawing, fetching data and GPS are outside this measurement. For other areas or real-phone performance use the [broader benchmark protocol](imagine-cup/benchmark.md).

## First sessions with residents

Use the [UM pilot protocol and blank task records](imagine-cup/pilot-protocol.md). Record which screen, route, entrance, walking needs and map release were exercised. A facilitator can record outcomes such as “could select a start”, “understood the evidence gap” and “reached the intended entrance” without collecting a participant’s routine or exact location. Pair desk-based accessibility checks with a facilities-checked corridor before an accompanied on-foot session.
