# How a campus decision reaches the map

```mermaid
flowchart LR
  A["Licensed OSM, GTFS and local source archives"] --> B["Versioned graph, assets, source IDs and shade geometry"]
  B --> C["Resident planner and neighbourhood packs"]
  B --> D["Operator repair simulation in planning worker"]
  B --> F["Pilot survey worklist"]
  G["Community report or editable photo suggestion"] --> H["Next.js API and institutional roles"]
  F --> H
  H --> I[("PostgreSQL / PostGIS observations, cases and assignments")]
  I --> J["Reinspection and dated field evidence"]
  J --> C
  J --> D
  C --> K["Leaflet 2D / MapLibre 3D"]
  D --> L["Before/after model and package comparison"]
```

A path edge, an entrance and a place are separate entities. Records carry an area and map release. A field check belongs to the target that was actually inspected. Reusing an edge number on a different graph would break that relationship. The database loader checks graph identity and retains the old records when a new import would conflict. Refer to the release migration guide before adopting fresh geometry. [Regional OSM refresh](../osm-regional-refresh.md)

**What runs where.** The browser displays the map, stores opted-in walking preferences and can plan within downloaded neighbourhood packs. Next.js serves live records, role-controlled writes, case history and the database health endpoint. The static Pages demonstration runs the archive and supported local simulations. It has no shared inspection queue, persistent institutional identity or public write API. A disconnected planning session can only use the local data version, offline features and evidence present on that device. [Offline planning and map coverage](../kuala-lumpur-city.md) · [Preview capabilities](../github-pages.md)

| Evidence | Appropriate use | Common mistake to avoid |
| --- | --- | --- |
| Mapped | Locate a path, public entrance, clinic, bench or crossing on a dated source | Treating map presence as a current accessibility check |
| Modelled | Compare travel times, shade and what-if repairs under stated assumptions | Reporting a simulated journey gain as an observed improvement |
| Community-reported | Flag an obstruction or request a targeted check | Treating agreement or a model score as a measured width |
| Field-verified | Use the dated value for that particular field through its validity interval | Applying one check to a whole building or unrelated conditions |
| Expired | Show prior history and raise a new survey task | Using yesterday's working lift as today's assurance after its check has expired |
| Unknown | Identify what would make the recommendation more reliable | Inferring that a missing record means a barrier, a free path or zero shade |

### Source and licence review

| Source or dependency | Use and obligations | Evidence or gap |
| --- | --- | --- |
| OpenStreetMap geometry, tags and names | Keep contributor attribution and ODbL notices. Evaluate redistribution obligations for derived databases. Source archives carry dates, hashes and reference IDs. | The archived UM extract has 2,513 pedestrian segments and 259 crossing segments. These are inventory counts. [Campus archive and ODbL](../../data/um-campus/README.md) |
| KL municipal archive and pilot overlays | Retain every constituent source date and licence. Preserve the geographical boundary, connectivity, release ID and gaps. | The city archive has 1,905 disconnected or distinct source topology components. A missing public connector must be surveyed or sourced. [City assembly](../kuala-lumpur-city.md) |
| GTFS, public directories, terrain and weather | Retain the specific operator terms, source attribution, release dates and links. Confirm production rights and update intervals with the source owner. Open-Meteo's hosted free API has a non-commercial use condition. | A station schedule cannot establish lift availability. A DEM cell cannot establish a kerb height. [Source assessment](../data-sources.md) · [Open-Meteo terms](https://open-meteo.com/en/terms) |
| OpenStreetMap public raster tiles | Respect the tile policy and attribution. Offline packs use locally derived geometry. | Institutional deployments must budget for compliant service capacity or self-hosted tiles. [Tile usage policy](https://operations.osmfoundation.org/policies/tiles/) |
| Local CLIP inference and optional external AI | Check the pinned library, model card and underlying model terms, redistribution notices, service terms and data processing agreement for the exact deployment. | A model licence alone does not grant rights to a survey photograph. Keep original permission and document the model revision for evaluation. [Local model card](https://huggingface.co/Xenova/clip-vit-base-patch32) · [AI auditor](ai-auditor.md) |
| Map fonts and third-party code | Preserve package licences, the bundled OFL notice and the clipper's embedded notices. Review dependency licences in the released lockfile and image. | No general right to reproduce a proprietary mall directory, photograph, shop review or floor plan. [Source and font notes](../data-sources.md) · [Floor plan import conditions](../sidequest-and-indoor-navigation.md) |

### What the operator must obtain

Record permission, source, contributor, observation time, expiry and unit for real kerb heights, crossfall, ramp gradients, passage widths, surface condition, rest facilities, signals, lift status, entrances and actual hours. Obtain engineering feasibility and project costs from the campus. Establish ownership boundaries and asset/work-order identifiers. Obtain consent and permission for an independent, labelled image evaluation set. Record uncertainty explicitly when the institution cannot supply a field. [Full field-verification inventory](../field-verification-and-expansion.md)
