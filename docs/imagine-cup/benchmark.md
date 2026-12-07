# Repeatable performance and accessibility checks

Keep the commit, graph release, data dates, browser/OS/device, available memory, viewport, network simulation, map mode, test language and worker cache state with every run. Choose a real phone with its owner’s permission in addition to desktop mobile emulation. Declare performance targets before evaluating a release.

| Workload | Inputs and method | Measurement and failure conditions |
| --- | --- | --- |
| Resident first use | Clean browser profile, 360 × 800 viewport, active pilot. Load the resident page and select a named starting point, a destination, profile and journey time. Repeat with a warm cache. | Time until map and route controls accept input, downloaded bytes, slow requests, map fallback, task completion. A responsive spinner does not count as a result. |
| Constrained planning | Declare 30 reproducible journey tuples with origin/entrance IDs, date and requirements. Include disconnected, expired and resting cases. Run the same tuples in each build. | Wall time to result, hard-requirement violations, incorrect matches and accurate no-match explanations. Record p50 and p95 over all attempts, and the timeout count separately. |
| Operator budget decision | Run the pinned Bangsar demonstration. Repeat with overlapping projects, a feasible bundle requiring both projects, a zero budget and a missing cost. Hold origins and profiles fixed. Run the small exact case and a larger bounded search separately. | Worker completion time, packages evaluated, budget respected, reproducibility, before/after identifiers and responsive Cancel or navigation where provided. Compare bounded vs exact on manageable subsets. |
| Survey and evidence | Open the UM queue, select a mapped target using keyboard only, complete its checklist, export CSV and GeoJSON. Use isolated test observations for expired and fresh states. | Time to useful queue, correct target and source in export, number of valid vs stale fields, empty/error messaging, keyboard focus after changing selection. |
| Offline and low connectivity | Online, download a neighbourhood pack and enable the offline shell. Disconnect, restart the shell, plan within the pack, then request a journey outside it. Reconnect and check evidence date. | Offline result, download size, cross-boundary message, latest available timestamp, first-load/map fallback behaviours. A cached map screenshot is insufficient. |
| Low vision and nonvisual use | Repeat the report and optimizer result flow at 200% text, narrow viewport, keyboard only, and with TalkBack or VoiceOver where available. Read result changes and error messages aloud. | Focus order, visibility, accessible names, table equivalents for map or colour, screen-reader announcement, essential action remaining reachable. Document actual device testing separately from emulation. |
| Cloud and DB outage | On an isolated server use invalid or unavailable test credentials, missing AI config, an unavailable test DB and an expired reviewer session, one at a time. | Correct actionable error, no unauthorized write, manual photo fallback, no fabricated check, anonymous logs free of image/audio/text or location details. |

For each timed scenario record at least 5 cold trials and 20 warm trials when feasible. Use the nearest-rank p95, the sample size and min/median/max. Separate app startup from analysis, successful routes from no-match routes and cloud calls from local inference. Similar geography can share the same underlying target IDs, so record origin and target counts as well as scenario count. Report a failed, unmeasured or interrupted case explicitly.

```csv
build,release_id,scenario_id,mode,device,browser,viewport,network,cache_state,trial,profile,elapsed_ms,bytes,evaluated_packages,outcome,hard_requirement_violation,reason
```

### Time the archived repair engine locally

Run `node scripts/benchmark-repair-pilot.mjs 20` after installing dependencies. The command loads the archived real graph, warms the engine once, checks that each run still produces the pinned 11-to-14 model result and emits Node/platform, dataset ID, trial count, p50/p95 and range as JSON. The program uses two artificial budget inputs (one project costing one MYR unit and one unit available) to exercise the algorithm. Those inputs have no engineering or market meaning. Repeat on the target device through the UI to measure worker, rendering and interaction costs.

### Regression commands

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:integration
npm run build:pages
npm run check:pages
```

Run the server build before integration tests. Set the integration connection to a dedicated local test cluster that permits creation of temporary test databases. The Pages build switches build mode, so run it after server-mode checks. These checks establish reproducibility. They do not establish participant usability or the accuracy of field measurements. [Local startup and test database](../../README.md)

For a browser regression, run a built server or Pages preview on loopback. Install Playwright in a separate test environment and pass its module location through `PLAYWRIGHT_MODULE` if it is outside the project's module resolution path. `CHROMIUM_PATH` can select an existing Chromium executable. No cloud account is needed.

```sh
node scripts/check-accessibility-ui.mjs http://127.0.0.1:4173/Township_Test
```

This covers keyboard operation, the archived map comparison, mobile width and a downloaded neighbourhood route after the network is disconnected. To regenerate the small archived demo graphic after intentionally reviewing source changes, run `node scripts/build-accessibility-demo.mjs`. The unit test recomputes the graphic and destination IDs from the pinned archive.

`scripts/check-survey-browser.mjs` exercises the mobile UM worklist and exports. `scripts/check-photo-audit-browser.mjs` exercises offline image assistance and manual reports in the static preview. Both use a fresh browser context and synthetic inputs.
