# Refresh TownshipGo from a regional OpenStreetMap PBF

The regional Geofabrik file is a **source database**, not a routable graph. Preserve its original node/way/relation identities, the actual replication timestamp and the ODbL licence. This workflow transforms the file offline into a separate release for Kuala Lumpur city, Central KL and Universiti Malaya.

The original Elmina two-bridge example, archived pilot snapshots, saved walks, community reports and database observations are retained. This workflow does not automatically transfer field checks to changed geometry.

## If the upload exceeds the attachment limit

1. Download [TownshipGo OSM Clipper](../public/osm-clipper.html) (save the HTML file, rather than the GitHub source viewer).
2. Open it in a current laptop/desktop Chrome, Edge or Firefox browser. Select the original **`malaysia-singapore-brunei-261201.osm.pbf`** file. The original can remain on your computer.
3. Keep all study areas checked, click **Extract local map data**, and wait for completion. The tool uses a local worker; there are no remote uploads, requests, sign-ins or map service costs.
4. Save **all** generated `.osm.json.gz` parts. Each is tested to be under 28 MiB, below the 32 MiB attachment limit. Attach all parts together or place them in your local workspace. The exact source timestamp, part identities and complete way geometry are retained. Do not rename the source date or unzip/edit individual parts.

The published app also links the utility from **Dashboard → Places & indoors**. The tool requires a current browser supporting workers and the standard gzip/deflate compression streams.

## Stage an exact source release

For a local, readable original file (no separate osmium installation required):

```sh
npm ci
npm run data:osm:refresh -- --pbf /path/malaysia-singapore-brunei-261201.osm.pbf
```

For the generated transferable parts:

```sh
npm run data:osm:refresh -- --clip townshipgo-osm-2026-12-01-1-of-1.osm.json.gz
# Multiple parts:
# npm run data:osm:refresh -- --clip FIRST.osm.json.gz --clip SECOND.osm.json.gz
```

Use the actual filenames produced by the clipper (the source date comes from the PBF header). Use repeated `--clip` flags for every part. Optional flags:

- `--areas kuala-lumpur,pasar-seni,um-campus` – include only declared source areas when needed.
- `--source-url https://download.geofabrik.de/asia/malaysia-singapore-brunei.html` – the original licensed public source.
- `--source-date YYYY-MM-DD` – only if the source has no replication timestamp; a conflicting supplied date is rejected.
- `--stage-dir .local/osm-refresh-test` – choose a separate work folder.

Staging produces `refresh-report.json` and `candidate-active.json` under `.local/osm-refresh/<release>`. Review source date, before/after pedestrian segments, destinations, facilities, largest component, neighbourhood route samples, building coverage, Sidequest fields, indoor directory/door coverage and how many original targets changed. A partial, older archive must not silently replace better coverage.

## Activate only after review

Repeat the same import command with `--apply` to activate a reviewed complete source. Older snapshots and a significant loss of paths or destinations are rejected by default. Explicitly review any exceptional coverage reduction before accepting it.

The command stores clipped data and a validated bundle under `data/osm-releases/<date>-<source-hash>/<area>/`, then atomically changes the active source pointer `data/osm-releases/active.json`. The existing historic archives stay untouched, so they remain useful as reproducible regression inputs. Commit the chosen clipped release and its manifest, not the multi-country PBF or temporary build folder. GitHub Pages, server seed, map geometry, offline packs and GIS export use the same active source. The source/revision and all mapped geometry are checked before the public build.

```sh
npm test
npm run build:pages
npm run build
```

Do not run a destructive reset of an existing operator database. The existing server importer deliberately refuses a different graph in a database with the previous version. Test/deploy the new graph in a distinct PostgreSQL/PostGIS database and preserve the old database and reports. Match any useful previous observations against the actual new source identity and geometry with an operator before rechecking/reusing them. Do not copy reports, user profiles or ratings blindly to a changed graph.

## What the new source enables

| Data | How TownshipGo uses it |
|---|---|
| Dedicated footways, corridors, steps, public shared paths and actual crossing ways | Versioned pedestrian graph, original source junctions, route readiness and profile constraints; ordinary road carriageways stay display-only. |
| Original entrance/door, station group and multipolygon membership | Exact source-vertex associations when available, otherwise a clearly labelled approximate approach. |
| Kerb, tactile paving, accessible signals, path width and surface | Mapped route condition cues. Both original crossing ends must explicitly support a positive endpoint-based kerb/tactile inference; a measured current field check is separate. |
| Building footprints, recorded heights and floor tags, trees and mapped cover | Existing local 2D/3D map pipeline, procedural pedestrian objects and shade estimates with provenance. Missing heights stay estimates or unknown; no invented canopy. |
| Public shop/amenity names, cuisines, opening hours and floors | Sidequest eligibility and actual indoor directory information; no synthetic ratings or price ranges. |
| Complete level-tagged corridors and real shared doors | Existing floor-aware indoor solver; no route from a building pin or an arbitrary nearby coordinate. |
| Dated GTFS, population and other independent sources | Retained separately with original dates; station approaches are recomputed against the selected source graph. |

The parser supports dense and ordinary OSM nodes, zlib/raw blobs, complete selected ways and relevant OSM relation membership. It rejects undated sources, unsupported history/compression formats, mismatched clip parts and contradictory original node geometry. A source bounding box is not a claim of continuous pedestrian coverage; the city graph is restricted to the real archived municipal boundary. Incomplete polygon relations are counted rather than invented.

**Current status:** the regional attachment itself exceeded the environment transfer limit. The import workflow is tested with synthetic fixtures and a historical KL source, not published as the December 2026 extract. The active city/pilot archives remain the previously committed sources until the readable original file or complete clipped parts are supplied. The current archive also yields 84 KL crossing segments with source-qualified endpoint-specific information (57 with kerb information, 58 with tactile information and 2 with audible-signal information; 23 record a raised/rolled kerb). These are mapped facts, not site audits.

## Source and terms

Geofabrik regional extracts: https://download.geofabrik.de/asia/malaysia-singapore-brunei.html

OpenStreetMap contributors, ODbL 1.0: https://www.openstreetmap.org/copyright

OSM PBF format: https://wiki.openstreetmap.org/wiki/PBF_Format

The clipper embeds the BSD-3-Clause `pbf` library already included in the application's dependency tree; its licence text is embedded in the standalone HTML. The application regenerates the self-contained tool with `npm run data:clipper`.
