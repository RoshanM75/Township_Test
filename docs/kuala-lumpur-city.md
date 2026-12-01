# Kuala Lumpur municipal coverage

This release adds **Kuala Lumpur city** as the default resident map, while retaining the original Central KL, Universiti Malaya and Elmina pilots and their saved links, operator reports, source IDs and verification histories. The city has its own source dataset ID and namespace; existing checks from a different graph are not silently copied onto the new graph.

## Coverage and provenance (1 December 2026)

The boundary is the archived OpenStreetMap administrative relation [2939672](https://www.openstreetmap.org/relation/2939672), not a Greater KL rectangle. The source assembly captures real mapped paths, public places and display features inside the municipal polygon and a small amount of intersecting display context. Complete walking edges that leave the boundary are omitted rather than joined by an invented border connection. The separately selectable UM campus pilot still covers its original extent, including campus paths outside the city.

| Metric | City snapshot |
|---|---:|
| Mapped pedestrian segments | 23,820 |
| Pedestrian graph nodes | 22,852 |
| Mapped route length | ~1,020 km |
| Tagged crossing segments | 2,720 |
| Mapped network components (undirected source topology) | 1,905 |
| Segments in largest component | 10,779 |
| Mapped destination / station records | 7,074 |
| Mapped benches, toilets, water / shelter facilities | 289 |
| Mapped entrances | 535 |
| Approximate approaches (not confirmed entrances) | 6,793 |
| GTFS stop entries | 1,735 |
| Map features (including labels, display streets and contours) | 111,360 |
| Mapped building / building-part features | 12,251 |
| Buildings with recorded height or floor count | 1,925 |
| Mapped tree points | 28,685 |
| Source-qualified building shadow polygons | 1,935 |
| Source-qualified tree crown shapes | 1 |
| Detailed map cells | 216 |
| Named preset starts / tested ordinary walk samples | 27 / 27 |
| Downloadable city neighbourhoods | 27 |
| Reviewable public graph / place survey targets | 38,511 |
| Geometry survey-gap records (including missing tree dimensions) | 57,103 |

The counts are source-specific; different layers and overlapping cells cannot be added as distinct infrastructure. The mapped network reaches the full municipal area but is **not a continuously connected or field-verified city network**. Of the 216 display cells, 150 have mapped path features, 41 have building features and 44 have tree points (features can appear in adjacent cells). This is a large real expansion, not equal source density in every district. The original detailed Central KL and UM data, and a new detailed Bukit Jalil archive, retain higher building detail than many outer neighbourhoods. We do not invent missing buildings, heights, sidewalks, kerbs, crossings or tree crowns to make a visually dense map.

### Sources

The committed `data/kuala-lumpur/source/sources.json` has the exact archive links, checksums, data dates, licences and record counts. Source geometries/tags are attributed to OpenStreetMap contributors under ODbL; repository code and third-party geocoded/review content were not imported.

- [March 28, 2026 citywide pedestrian OSM archive](https://github.com/twangerr969/IT3160-168453-KLMap-N6/blob/6e49cc0b060e77b0a09f55572f018096597da071/scripts/kl_map.json): original OSM node references and way tags, not the archive author's derived road routing. Hydrated complete geometry from actual source node positions.
- [November 20, 2026 streets and green space](https://github.com/spacingouty09/map-assets/blob/9d1126013fbc02a77eddf24dbf482e7b70ef6924/regions/kuala-lumpur/raw/basemap.json.gz), rail context and [October 12, 2026 Bukit Jalil](https://github.com/spacingouty09/map-assets/blob/9d1126013fbc02a77eddf24dbf482e7b70ef6924/areas/bukit-jalil/raw/overpass.json). Street centrelines are cartography only.
- Prior TownshipGo November Central KL and UM source archives, including the more detailed local building, facility, roof, bridge, level and entrance records.
- [OSM tree, health and bus-stop archives](https://github.com/jerrychong25/malaysia-map-data/tree/c66d725428def71bbcab69f9cb53a6c4b531fe23), repository date May 2024; individual tree survival and dimensions remain unverified. Only one tree has both usable height and crown-diameter tags.
- [OSM-only venue directory](https://github.com/sirhafizho/wheelcheck/blob/8e3fcefc3b5d9b9631797f248eb6198cbc3cd88d/data/places-seed.sql.gz): selected public OSM records; no comments, reviews, personal data or proprietary maps. Timing and actual doors remain unverified.
- Previously pinned Prasarana rail, bus and feeder bus GTFS archives (August 3, 2026 data); expanded to the municipality. Stops with no verified connection are explicitly distinguishable from the mapped network.
- [Copernicus DEM via Open-Meteo](https://open-meteo.com/en/docs/elevation-api), CC BY 4.0: 1,472 new elevation samples at ~555 m city overview spacing from the 90 m source, with existing finer separate pilot grids retained. This is terrain context, **not** footpath incline or accessibility evidence.
- Open-Meteo current/hourly forecast at the approximate 2.2 km cell of the planning start, combined with existing time-dependent shade and roof-cover weights. No precise route start/GPS coordinate is sent for the weather lookup. The public forecast API is for the non-commercial pilot; any commercial production service must comply with the provider's [terms](https://open-meteo.com/en/terms) or use a suitably licensed/self-hosted forecast service.

Live Geofabrik, Overpass, Overture Buildings, Google Open Buildings and Meta/WRI canopy downloads remain restricted by the development machine. The network-access confirmation did not complete. The dated public OSM archives above are actual imported data, not fabricated substitutes; they do not provide a complete current citywide 3D footprint/height or canopy inventory.

## Routing strategy

The same TownshipGo engine and accessibility checks run over one city graph, not disconnected hard-coded neighbourhood routing engines. Edges retain original OSM way references and topology. Shared OSM vertex groups are reconciled only within 2 m; 63 moved-vertex groups are kept distinct across dated archives. 84 boundary-crossing segments are omitted. Dedicated public walking ways and explicitly walkable shared cycle/service/track paths are eligible; ordinary road carriageways, restricted paths and unsupported conditional-access segments are not used as shortcut connections. Conflicting explicit floor tags continue to be separated.

For a local planning command the worker indexes complete edges in a geographic grid and builds a conservative search window based on walk time × profile speed plus a 200 m approach margin. The router can cross cells and neighbourhoods through the original shared nodes. Each window preserves the exact edge and entrance IDs, geometry, current verification records, local hazard targets, time-dependent weather and shade costs, and rest requirements. No route is fabricated by drawing a line between nearby paths. If a point-to-point/errand search cannot find a match in the local window, the full graph is used for the original no-route/longer-time diagnostic. Operator comparisons and community guide matching retain their full-network inputs.

The 27 neighbourhood starting points are actual mapped path positions near the named areas, with recorded distance from the source landmark. The data builder computes a real ordinary walking sample for each start using the existing planner. These are reproducible calculation tests, not an accessibility audit or a claim that a business remains open. Search prioritises places on the start's mapped component and shows an uncertainty label where appropriate; choose a closer start for isolated mapped networks. Access profiles and required rests are never relaxed automatically.

## Map delivery and offline mode

- Both detailed renderers share 216 static geographic detail tiles (~1.4 km cells). The small city overview is used at low zoom; at walking zoom the renderers request only visible detail cells (24 max), deduplicating complete intersecting features by ID. The manifest is versioned; a bounded cache avoids holding all the tiles in memory. The largest compressed detail tile is ~343 KiB; the overview ~1.25 MiB. No paid map service, dynamic bulk OSM tile download or citywide GeoJSON transfer is required to view a local map.
- The city public graph, places and context use compressed snapshots (about 2.0, 1.3 and 0.5 MiB respectively) with plain JSON compatibility fallback. The app retains the compact city graph for search/inspection and does the computational route search in its existing worker. City condition visualisations render visible edges at detailed zoom.
- The original OSM street-map appearance, Classic/Dark/Enhanced detailed styling, 3D orientation models and all existing map interactions are retained. A full-city overview, named map neighbourhood selector and explicit nearby-start choice simplify exploration.
- Under Saved → Offline neighbourhood maps, download any of the 27 city neighbourhood clips. They contain complete eligible edges and actual places; there is no huge whole-city offline download. Offline routes stay within the chosen clip. Long cross-district journeys use the connected online city graph.
- Verification exports include the actual OSM boundary, mapped path grid coverage, public target checklist with source date and archive reference, and geometry survey gaps. Inspection priorities remain source reliability, not guessed defects.

## Rebuild and refresh

Normal `npm run build:pages` and `npm run build` consume the committed, compressed city source and bundle; they do not require any new HTTP data downloads. `npm run db:setup` installs the city as an additional area without replacing existing pilots. All old datasets and device saved walks retain their IDs.

To reproduce the archive assembly, obtain the public, pinned repository files listed in `scripts/prepare-kl-city.mjs` and the existing documented GTFS archives at the expected local paths. Run `npm run data:city:prepare`, then `npm run data:city:graph`; the latter checks the GTFS archive checksums, rebuilds a versioned graph and chooses route-tested presets. The current source is intentionally committed for reproducible builds. To supplement a newer authorised source, `node scripts/prepare-kl-city.mjs --osm-file /path/to/kl-out-geom.json --osm-url https://the-published-source` accepts a genuine local OSM extract (with original node references and geometry); the same graph and cartography builders can consume the supplied records. For a full current city extract use the official [Geofabrik Malaysia data](https://download.geofabrik.de/asia/malaysia-singapore-brunei.html) in an environment allowed to reach it, clipped to the administrative boundary with complete ways and proper relation geometry. See the [pedestrian model data-import guide](pedestrian-digital-twin.md) for the lawful Overture, Google Open Buildings and canopy sidecar procedure; the city extent is now supported by its adapters.

Treat source refreshes as new dataset versions, not silently replaced audit targets. To preserve verified route IDs and operator records, reconcile source changes deliberately before migrating a production city graph. Continue the field-verification and source acquisition work described in [the expansion roadmap](field-verification-and-expansion.md).

**Next data priorities:** complete current pedestrian ways and crossing topology along disconnected corridors; street-level building footprints and recorded heights outside the higher-detail archives; current tree inventories/crown extents and heights; actual entrance/lift/ramp and crossing connectivity; current clear widths, surfaces, kerbs, gradient, tactile continuity, opening hours and public-access permissions; operator responsibility and dated field checks. Focus surveys on inter-neighbourhood links and routes to transit, clinics, community facilities and other everyday destinations before expanding beyond the municipal boundary.
