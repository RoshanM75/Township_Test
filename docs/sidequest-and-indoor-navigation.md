# Sidequest and public indoor navigation

**Scope:** Kuala Lumpur municipal area, Central KL, Universiti Malaya and the original Elmina example. Source catalogue coverage varies. The full-city graph and all existing map themes, profile settings, route conditions, shade calculations, reporting and saved-route workflows remain in place.

## Resident experience

- **Explore → Sidequest.** Choose food, coffee, local shops, outdoors, culture or a surprise. Set a walking-time budget and, optionally, a maximum total distance. Optional filters cover mapped cuisine and dietary declarations, known typical price, indoor/outdoor preference, recorded opening hours, locally approved community ratings and comfort preferences. The private preference model is off by default.
- Select **Bring me back** or a second stop for an outing whose budget includes walking, crossing waits, required rests, visit durations and (if requested) the return. Select **Group** to apply the combined walking requirements. No mandatory access requirements are relaxed.
- Results are routed, scored and sampled without replacement, rather than selected on straight-line distance alone. The **Shuffle** button selects another routed candidate. More candidates are checked in small worker batches. The latest search remembers displayed places in memory until parameters change or you start a fresh shuffle, and is not synchronised. Unknown price, ratings or hours never satisfy an explicit corresponding filter. The optional building-approach fallback is explicitly labelled and is not available for step-free or confirmed-only journeys.
- **Layers → Indoor maps**, or **Explore → Indoor maps**. Search actual buildings, floors, units and places. Main search also recognises recorded floor and unit information. Select a floor (or unknown floor), browse the directory, and toggle the plan or stacked-level schematic. The building footprint is a reference outline, not a measured unit layout.
- For a building with connected level-aware corridors, select a mapped entrance or passage as your starting point and a connected point as the destination. If an actual outdoor join is mapped, the existing outdoor start may be used. Review the floor-by-floor sections, listen to instructions if supported, and confirm each section manually. A GPS fix cannot determine an indoor floor. Public checkpoint location links can be encoded as QR signs, with the building operator's permission.
- An unconnected shop remains a directory record. Its known level and unit can be displayed, and the user may review an outdoor route to its building; the planner must not call that an exact indoor arrival.
- Recommendations are structured ratings and tags (not accessibility observations). The display requires at least three approved contributions. The GitHub Pages preview supports discovery and private preferences, but shared recommendations and operator publishing require the running Next.js/PostGIS application.

## Data and provenance

The builder reads the existing dated OpenStreetMap source archives, walking bundles and original geographic feature/vertex IDs. It creates versioned gzip/JSON discovery sidecars under `public/map-area/{area}-discovery.json[.gz]`. These are generated assets; rebuild them, rather than editing the public output. No commercial POI API, paid routing engine or fabricated mall floor plan is used. OSM information is subject to ODbL, not proof of current accessibility.

Indoor graph edges remain the original graph edge IDs. The solver keys intermediate nodes by original source node and level, and links outside only at a source-qualified shared public entrance. An upper-floor place's approximate existing outdoor anchor is not an exact door. Floor changes require identified connector edges; ambiguous levels are not connected. A lift needs a dated, current connection and availability check; stairs/escalators are excluded for step-free profiles, and ramps must meet applicable slope requirements. The existing journey planner still handles budgets, barriers, hazards, opening hours, rest constraints and route suitability.

The application has no current field-verified comprehensive mall layout. The KL Sentral and Berjaya Times Square examples have partial real mapped passages; most directory entries elsewhere have no routable indoor doors. Coverage varies throughout the city. No claim of full indoor accessibility or live indoor positioning is made.

## Operator workflow

Open **Dashboard → Places & indoors** for:

1. Coverage counters, downloadable indoor/venue CSV gap inventories, and a local licensed floor-plan file validator.
2. The authenticated server review queue. Approve or dismiss genuine recommendations with a short review reference. Accepted contributions expire after 180 days. Public aggregates require three approved contributions and expose no reviewer notes.
3. Dated venue facts. Approve typical prices in RM, cuisine, opening times, level labels, units and other public facts after checking a source. Updates expire after 90 days and do not change accessibility verification. A changed floor invalidates the prior exact anchor until its connection is re-established. No background submission of user profiles, GPS, private groups or taste preferences occurs.

The server database uses `discovery_contributions` and existing reviewer authentication. The current build migrates the schema via `npm run db:setup`. Private preferences remain in this browser and can be cleared through **Profile → Privacy and reset → Clear Sidequest preferences**.

## Importing a licensed floor-plan supplement

Prefer public OSM Simple Indoor Tagging, or obtain explicit permission to republish operator GIS/floor-plan geometry. A publicly visible website or PDF is not automatically reusable. Retain the original, rights confirmation, source date and attribution; omit private rooms, security-sensitive or access-controlled areas and personal data.

Use the relevant dataset ID and stable building/edge IDs from the current source release, available in its downloadable coverage gap CSV, the discovery catalogue and graph export. The optional **`data/{area}/source/indoor-survey.json`** follows this structure (identifiers below are schematic placeholders, not a real mapped location):

```json
{
  "version": 1,
  "area": "kuala-lumpur",
  "dataset_id": "<current map dataset ID>",
  "source": {
    "name": "<public map publisher>",
    "url": "https://example.org/public-map",
    "license": "CC-BY-4.0",
    "observed_at": "2026-12-01",
    "rights_confirmed": true
  },
  "buildings": [
    {
      "building_id": "<existing public building reference>",
      "floor_labels": { "0": "G", "1": "Level 1" },
      "features": [
        {
          "id": "<stable public corridor reference>",
          "kind": "corridor",
          "floors": [1],
          "geometry": {
            "type": "LineString",
            "coordinates": [[101.7, 3.14], [101.7001, 3.14]]
          }
        }
      ],
      "points": [
        {
          "id": "<stable point reference>",
          "kind": "place",
          "name": "<public shop name>",
          "floor": 1,
          "unit": "1-03",
          "coordinates": [3.14, 101.7001],
          "hours": "Mo-Su 10:00-22:00"
        }
      ]
    }
  ]
}
```

The schema uses WGS84 (EPSG:4326): GeoJSON geometries are **[longitude, latitude]**, point records **[latitude, longitude]**. Use a numeric floor for real geometries (ground = 0; basements negative), keeping a human-facing label separately. `floor: null` means unknown for directory-only points. Do not guess floor numbers from building height.

Optional point `asset_id` links an existing place in the current graph. For a **surveyed exact door**, add an existing same-floor corridor `anchor: {"edge_id": 123, "fraction": 0.5}`, `connection_checked: true` and a stable `door_id` (for places). Replace the sample edge and position with the actual shared coordinate (within 0.7 m). If you have not observed the connection, **omit all three**. A new visual corridor or doorway in the overlay does not become a navigable connection automatically. To add missing connections, use reviewed OSM/authorised pedestrian geometry, rebuild the versioned underlying graph, and re-anchor the doors. Existing floor-changing edges and outside joins are built from original source vertex identities, not spatial guesses.

Supported source licensing declarations: CC0-1.0, CC-BY-4.0, ODbL-1.0 or Written permission (retain written terms). The validator checks structure, geometry bounds, data version and exact graph references; an operator must independently confirm rights, physical conditions and source quality. The dashboard validates and downloads a staged file; it does not write to the repo or publish uploaded content.

```sh
npm run data:map
npm run build:pages
# For the full API and reviewer workspace:
npm run db:setup
npm run build
npm start
```

The accompanying **TownshipGo Data Acquisition Guide.pdf** lists source download links, field requirements and a suggested acquisition order. Regenerate it after `npm run data:map` with `python docs/generate-data-acquisition-guide.py` (optional Python ReportLab and DejaVu fonts). Offline neighbourhood packs retain the indoor destination guard; complete indoor floor navigation is available in the connected app.

## Test coverage

`tests/sidequest-indoor.test.mjs` exercises deterministic shuffle, hard filters, opt-in learning, a single-stop return outing, strict profile constraints, joins and floor connectors, lift checks, stale floor data, source licences and survey anchors. The actual KL source in `tests/kl-city.test.mjs` tests neighbourhood discovery and real floor changes at KL Sentral and Berjaya Times Square. The normal static build validates matching discovery catalogue releases. The PostgreSQL integration tests exercise the recommendation/venue API including moderator access, idempotency, expiration, area separation and aggregation threshold.
