from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor, white
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from xml.sax.saxutils import escape
from pathlib import Path
import json
import argparse
from datetime import datetime
from zoneinfo import ZoneInfo
p=argparse.ArgumentParser(description='Render the data acquisition guide after generating the discovery catalogues. Requires ReportLab and DejaVu fonts.')
p.add_argument('--as-of',default=datetime.now(ZoneInfo('Asia/Kuala_Lumpur')).strftime('%d %b %Y').upper())
args=p.parse_args()
root=Path(__file__).resolve().parents[1]
target=root/'docs'/'TownshipGo Data Acquisition Guide.pdf'
counts=json.loads((root/'public/map-area/kuala-lumpur-discovery.json').read_text())['counts']
central=json.loads((root/'public/map-area/pasar-seni-discovery.json').read_text())['counts']
um=json.loads((root/'public/map-area/um-campus-discovery.json').read_text())['counts']
fonts=Path('/usr/share/fonts/truetype/dejavu')
pdfmetrics.registerFont(TTFont('Guide',str(fonts/'DejaVuSans.ttf')))
pdfmetrics.registerFont(TTFont('GuideBold',str(fonts/'DejaVuSans-Bold.ttf')))
pdfmetrics.registerFont(TTFont('GuideMono',str(fonts/'DejaVuSansMono.ttf')))
pdfmetrics.registerFontFamily('Guide',normal='Guide',bold='GuideBold')
W,H=A4
M=42; CW=W-2*M
ink='#202630'; muted='#586472'; brand='#842b43'; plum='#51356c'; teal='#20634d'; blue='#365b80'; gold='#8e5b25'; line_color='#d9dfe2'; bg='#f8f7f3'
c=canvas.Canvas(str(target),pagesize=A4)
c.setTitle('TownshipGo | Data acquisition and field verification guide')
c.setAuthor('TownshipGo project')
c.setSubject('Sidequest and indoor navigation: source acquisition, licensing, field checks and import workflow')
page=0
def col(x):return HexColor(x)
def txt(t,x,y,size=10,color=ink,font='Guide'):
    c.setFont(font,size);c.setFillColor(col(color));c.drawString(x,y,t)
def para(t,x,top,w=CW,size=9.4,leading=None,color=ink,bold=False):
    sty=ParagraphStyle('p',fontName='GuideBold' if bold else 'Guide',fontSize=size,leading=leading or size*1.46,textColor=col(color),spaceAfter=0,allowWidows=0,allowOrphans=0)
    p=Paragraph(t,sty)
    _,hh=p.wrap(w,H)
    p.drawOn(c,x,top-hh)
    return top-hh
def hline(y):
    c.setStrokeColor(col(line_color));c.setLineWidth(.65);c.line(M,y,W-M,y)
def box(x,top,w,h,fill='#ffffff',stroke=line_color,r=10):
    c.setFillColor(col(fill));c.setStrokeColor(col(stroke));c.roundRect(x,top-h,w,h,r,fill=1,stroke=1)
def link(title,url):return '<link href="'+escape(url)+'" color="'+brand+'"><u>'+escape(title)+'</u></link>'
def head(kicker,title,dek):
    global page
    page+=1
    c.setFillColor(col(bg));c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor(col(brand));c.rect(0,H-8,W,8,fill=1,stroke=0)
    txt('TOWNSHIP',M,H-35,12,brand,'GuideBold');txt('GO',M+84,H-35,12,teal,'GuideBold')
    c.setFont('Guide',8);c.setFillColor(col(muted));c.drawRightString(W-M,H-35,'DATA ACQUISITION  /  '+args.as_of)
    txt(kicker.upper(),M,H-68,9,brand,'GuideBold')
    top=para(title,M,H-79,CW,23,28,ink,True)-7
    top=para(dek,M,top,CW,10.4,14.7,muted)-13
    hline(top);return top-16
def footer():
    hline(40);txt('TOWNSHIPGO  /  SOURCE ACQUISITION & FIELD VERIFICATION',M,25,7,muted)
    c.setFont('GuideBold',8);c.setFillColor(col(brand));c.drawRightString(W-M,25,f'{page:02d} / 08')
    c.showPage()
def section(title,y,tag=None):
    if tag:txt(tag,M,y-11,9,brand,'GuideBold');y-=19
    return para(title,M,y,CW,13.5,18,ink,True)-7
def item(number,title,body,y,source=None,tone=brand):
    c.setFillColor(col(tone));c.roundRect(M,y-23,24,23,6,fill=1,stroke=0)
    txt(number,M+5.5,y-15.2,9.5,'#ffffff','GuideBold')
    yy=para(title,M+34,y-1,CW-34,10.7,14.8,ink,True)-3
    yy=para(body,M+34,yy,CW-34,9.25,13.2,muted)-4
    if source:yy=para(source,M+34,yy,CW-34,8.6,12.1,ink)-2
    return yy-11
def note(text,y,fill='#f1e9f2',accent=plum):
    sty=ParagraphStyle('note',fontName='Guide',fontSize=9.2,leading=13.7,textColor=col(ink))
    p=Paragraph(text,sty);_,h=p.wrap(CW-28,H)
    hh=h+20
    box(M,y,CW,hh,fill,fill)
    c.setFillColor(col(accent));c.roundRect(M+5,y-hh+5,4,hh-10,2,fill=1,stroke=0)
    p.drawOn(c,M+16,y-10-h);return y-hh-12
def table(headers,rows,widths,y,sizes=None):
    # Fixed-width cells, variable heights, generous row spacing.
    x=M;hh=30
    c.setFillColor(col(brand));c.roundRect(x,y-hh,CW,hh,6,fill=1,stroke=0)
    for title,w in zip(headers,widths):
        para(escape(title),x+8,y-6,w-16,8.8,10.5,'#ffffff',True);x+=w
    y-=hh
    for ix,row in enumerate(rows):
        cells=[]; maxh=0
        for j,(v,w) in enumerate(zip(row,widths)):
            size=(sizes[j] if sizes else 8.7)
            sty=ParagraphStyle('cell',fontName='GuideBold' if j==0 else 'Guide',fontSize=size,leading=size*1.44,textColor=col(ink if j==0 else muted))
            p=Paragraph(v,sty);_,h=p.wrap(w-16,H);cells.append((p,h,w));maxh=max(maxh,h)
        hh=maxh+13
        c.setFillColor(col('#ffffff' if ix%2==0 else '#eef1f3'));c.rect(M,y-hh,CW,hh,fill=1,stroke=0)
        x=M
        for p,h,w in cells:p.drawOn(c,x+8,y-6-h);x+=w
        y-=hh
    return y-13
def check(y):
    if y<51:raise RuntimeError(f'Page {page}: content ends at {y:.1f}')
    print('Page',page,'ends at',round(y,1))
def label_card(x,y,w,num,title,detail,tone):
    box(x,y,w,73,'#ffffff',line_color)
    txt(str(num),x+11,y-25,20,tone,'GuideBold')
    para(title,x+11,y-31,w-22,9,11,ink,True)
    para(detail,x+11,y-47,w-22,7.6,10.4,muted)
# 1
y=head('01 / Start here','Build what the map is missing.','A practical download and verification plan for Sidequest, exact shop-level navigation and a more reliable Kuala Lumpur walking network.')
w=(CW-16)/3
label_card(M,y,w,f"{counts['places']:,}",'Mapped place records','Includes destinations & amenities',brand)
label_card(M+w+8,y,w,counts['buildings'],'Building directories','Partial records, not floor plans',blue)
label_card(M+2*(w+8),y,w,counts['floor_places'],'Known place floors',f"Only {counts['unit_places']} recorded unit references",teal)
y-=83
label_card(M,y,w,counts['transitions'],'Mapped floor changes','Across existing indoor paths',blue)
label_card(M+w+8,y,w,counts['outdoor_joins'],'Outdoor joins','Actual shared route nodes',teal)
label_card(M+2*(w+8),y,w,counts['exact_doors'],'Exact shop-door links','Primary data collection gap',brand)
y-=88
y=para(f"The current archived KL feed also contains <b>{counts['cuisine']}</b> cuisine records, <b>{counts['hours']}</b> destination opening-hour records and <b>{counts['diet']}</b> dietary-tagged places."+' No ratings or prices have been fabricated. Central KL has '+str(central['floor_places'])+' known place floors and UM has '+str(um['floor_places'])+'; these overlapping pilots are not added to the city totals.',M,y,CW,9.3,13.9,muted)-15
y=section('The first files to acquire',y)
y=item('1','Roadmap-changing: public indoor plans','Obtain Central Market, KL Sentral / NU Sentral, Berjaya Times Square and UM building plans with actual public routes, floor levels and shop doors.',y,tone=blue)
y=item('2','Downloadable now: updated OSM and Overture','Download a fresh regional OSM extract and KL place/building data. Retain timestamps, original IDs and licence files.',y)
y=item('3','Real local venue information','Request public directories with unit, floor, opening schedule, cuisine and typical price range. A mapped restaurant is not automatically rated or open.',y,tone=teal)
y=item('4','Walk the last connection with the operator','Verify accessible entrances, level continuity, crossing, lift status, rests and doors; prioritise high-value journeys before citywide expansion.',y,tone=gold)
y=note('<b>Key principle:</b> better maps do not prove better access. Keep directory data, physical route connectivity and dated condition checks distinct. Only publish source data with permission for the intended reuse.',y)
check(y);footer()
# 2
y=head('02 / Free downloads','Get the city source files first.','These open-data packages broaden coverage and reduce manual data entry. Download originals rather than screenshots, and keep the release date and licence.')
y=item('P1','OpenStreetMap / Geofabrik — core pedestrian graph','Download the Malaysia–Singapore–Brunei <b>.osm.pbf</b> extract (keep it intact if clipping tools are inconvenient). Preserve nodes, ways and relations; the KL boundary is OSM relation 2939672. ODbL 1.0.',y,link('Regional download (.osm.pbf)','https://download.geofabrik.de/asia/malaysia-singapore-brunei/malaysia-singapore-brunei-latest.osm.pbf')+'  ·  '+link('Licence / attribution','https://www.openstreetmap.org/copyright'))
y=item('P1','OpenStreetMap — indoor / shop-specific tags','For smaller pilot areas, use Overpass Turbo to export raw JSON with geometry and node references. Collect indoor=*, level=*, door, entrance, room/unit, corridor, steps, lift, ramp, shop, amenity, cuisine, diet, opening_hours, ref. Do not collect or publish private interior areas.',y,link('Overpass Turbo','https://overpass-turbo.eu/')+'  ·  '+link('Simple Indoor Tagging','https://wiki.openstreetmap.org/wiki/Simple_Indoor_Tagging'))
y=item('P1','Overture Maps Places — find missing businesses','Download KL place records (name, category and geometry, locations and available public attributes). Retain IDs and sources for deduplication against OSM. This is not a source of Google-style ratings or verified shop-door access.',y,link('Places documentation','https://docs.overturemaps.org/guides/places/')+'  ·  '+link('Download with Overture Maps CLI','https://docs.overturemaps.org/getting-data/overturemaps-py/'))
y=item('P2','Overture Maps Buildings and Building Parts','Download building footprints, optional height and level fields. Useful to spatially associate a shop with its building but not to infer internal levels. Check applicable ODbL/CDLA and release-specific source attribution before merging.',y,link('Building documentation','https://docs.overturemaps.org/guides/buildings/')+'  ·  '+link('Attribution & licences','https://docs.overturemaps.org/attribution/'))
y=item('P2','Mapillary / Panoramax — dated street reference','Where open imagery is available, inspect public entrances, sidewalk continuity, crossings, shelter and barriers. Confirm each physical condition on site. Use only permitted API/export access, do not assume image redistribution rights.',y,link('Mapillary developer information','https://www.mapillary.com/developer')+'  ·  '+link('Panoramax project','https://panoramax.fr/'))
y=note('<b>KL download region (W, S, E, N):</b> 101.61, 3.03, 101.77, 3.25. Use this slightly buffered rectangle for downloads; the app clips route coverage to the real municipal polygon. Split Overpass requests by neighbourhood rather than burdening a public instance with the whole city.',y,'#e9f1f7',blue)
check(y);footer()
# 3
y=head('03 / Indoor data','Get actual public building models.','Floor numbers make a directory. Accurate routes also require doors, walkable corridors and usable connectors. Ask each operator for an export and express reuse permission.')
y=table(['Priority / location','What to request','Where to begin'],[
('P1 · Central Market','Public floor map, floor/shop-unit register, mapped entrances, five-foot ways and door-to-corridor connections.','Official '+link('floor map','https://centralmarket.com.my/floor-map/')+' and '+link('shop directory','https://centralmarket.com.my/store-category/')+'. Request a reusable vector export.'),
('P1 · KL Sentral / NU Sentral','Station/mall interfaces, public access passages, exits, all relevant levels, stairs/escalators/lifts and destination doors.','Ask station and mall facilities teams; start from the actual mapped KL Sentral passages.'),
('P1 · Berjaya Times Square','Public floor geometry and directory, both mapped street joins, exact shop doors, connector and lift service records.','Contact the building management through the official property directory; request authorised plans.'),
('P1 · UM campus','Academic building public entrances, accessible interior paths, building-to-building links, room/desk destinations, ramps and lifts.','UM Estates and '+link('Disability Management Services','https://www.um.edu.my/disability-management-services')+'. Obtain permission and current surveys.'),
('P2 · MRT/LRT interchanges','Station exits, public floors, paid-area boundaries, accessible route and lift/stairs connections.','MRT Corp '+link('Pasar Seni station','https://www.mymrt.com.my/projects/kajang-line/stations/pasar-seni/')+' and '+link('station plan PDF','https://www.mymrt.com.my/wp-content/uploads/2024/11/S16-PASAR-SENI.pdf')+'; ask for reuse permission.'),
('P2 · Bukit Bintang / KLCC','Public malls (Pavilion, Suria and others), covered connections, entrances and connector nodes across properties.','Request each facilities team’s approved directory and public circulation layer.'),
('P3 · Other KL neighbourhoods','Brickfields, Bangsar, Pudu, Perdana, Kepong, Cheras and remaining districts: local shops, public facilities and opening/entry conditions.','DBKL and local property managers; expand by connected walking corridors.')
],[125,218,CW-343],y,[8.6,8.55,8.3])
y=note('<b>Best delivery formats:</b> GeoPackage or GeoJSON layers with coordinates (or licensed IMDF / IndoorGML with a geographic reference). A public floor-map PDF may be a useful orientation aid, but is not necessarily licensed for digitising, republishing or route creation. Keep security-controlled and private spaces out.',y)
check(y);footer()
# 4
y=head('04 / Real-world checks','Verify a walkable connection, not a pin.','Use the dashboard’s indoor gap export and the existing pedestrian survey gaps to select specific checks. Conduct authorised field surveys with the building or campus team.')
y=table(['Data / field check','What to record','Why it matters'],[
('Floor / unit','Building ID, numeric level (G=0, B1=-1), actual local sign label, shop name, unit, public door ID and observed date.','Prevents a destination pin on the wrong floor.'),
('Door and corridor','Public entrance coordinates, exact shared door vertex, walkable line, direction, level, opening/entry restrictions and connection to the outdoor network.','An exact route must terminate at the actual entrance.'),
('Vertical connector','Stairs/ramp/lift/escalator type, floors actually served, direction, width, incline, landing location, operating hours and current availability.','Prevents floor jumps; step-free routes need usable ramps or checked lifts.'),
('Entrance access','Kerb/threshold height, approach grade, clear width, door operation, step-free status and temporary works.','A mapped door is not automatically accessible.'),
('Comfort & facilities','Bench location, actual seating, accessible toilets, drinking water, rain cover, operating hours and permitted public use.','A rest, water or toilet stop must be genuinely usable.'),
('Blind / low-vision support','Tactile paving continuity, missing sections, audible crossing signals, clear obstacles and wayfinding sign references.','Audio instructions alone do not guarantee safe independent navigation.'),
('Weather & maintenance','Tree/canopy changes, walkway roof gaps, flooding, broken surface, lighting faults, lift outages, date and expected review.','Conditions change; confirmed reports must feed route eligibility.')
],[117,240,CW-357],y,[8.5,8.5,8.4])
y=section('Record evidence responsibly',y)
y=para('Use a stable source/target ID, observed_at, evidence method, reviewer role, validity end and public access condition. Record <b>unknown</b> when a fact cannot be checked; avoid guessing or walking into restricted areas. Obtain permission for photos; do not collect faces, personal contact details or private movement history.',M,y,CW,9,13.5,muted)-12
y=note('<b>Operator acceptance:</b> start at one named public approach, walk the complete route, check every level transition and confirm the destination door. Recheck after repairs or closure. Repeat with consenting users whose walking needs the app claims to serve.',y,'#e8f2eb',teal)
check(y);footer()
# 5
y=head('05 / Sidequest data','Make discovery useful, not random noise.','The router can already randomise only eligible routes. Better venue metadata makes the filters accurate, the outcomes more varied and the app more valuable to residents and local businesses.')
y=table(['Dataset field','Acquire / verify','App behaviour if missing'],[
('Name, category, cuisine','OSM, Overture, public shop register; distinguish actual cuisine and activity from the name.','Broad activity may work; exact cuisine filters exclude unknown.'),
('Opening / operating hours','Business-published hours, holiday schedules, public entry and last-entry restrictions; collect date and source.','May be shown as “hours need checking”; recorded-open filter excludes it.'),
('Typical cost in RM','Operator/business-approved typical per-person price range, optional free public entry; set collection date.','Unknown price cannot satisfy a selected RM limit. Free entry is not free meals.'),
('Dietary declarations','Venue-published vegetarian/vegan/halal information; separately confirm current official certification if claimed.','Unrecorded diet tags do not match. Mapped declarations are not an allergy or certification guarantee.'),
('Local business context','Independent/local business status; verified service type, accessible entrance, seating and allowed visitor amenities.','Only checked facts are used. Sponsored status never overrides route eligibility.'),
('Community recommendations','Permission-based, structured own-app ratings/tags or a genuinely licensed review dataset with dates and reuse rights.','Not rated until at least 3 approved contributions; no fabricated or scraped ratings.'),
('Visit / outing details','Typical stop duration (user-adjustable), recorded access schedule, possible public second stops and return-network checks.','Planner checks time, total distance, visits, required rests and return; no invented route.')
],[127,216,CW-343],y,[8.6,8.5,8.4])
y=section('Where to get the venue data',y)
y=para(link('Central Market shop categories','https://centralmarket.com.my/store-category/')+' · local mall/campus directory exports · directly authorised local-business forms · '+link('OSM cuisine tagging','https://wiki.openstreetmap.org/wiki/Key%3Acuisine')+' · Overture Places. Ask for explicit storage/republication rights. Google Maps or other proprietary review content is not an open database.',M,y,CW,9.1,13.6,muted)-10
y=note('<b>Build the moat with permission:</b> offer the venue owner a simple dated fact-update form, then let residents opt in to structured recommendations. Keep ratings separate from access evidence. Never treat popularity as proof that a route is usable.',y,'#e8f2eb',teal)
check(y);footer()
# 6
y=head('06 / Enrichment sources','Improve the journey between places.','These packages make outdoor routing and the map more reliable. They do not replace indoor topology or current field checks. Prioritise where Sidequest and indoor approaches show the largest gaps.')
y=item('P2','Google Open Buildings 2.5D Temporal — heights','Download 2023 regional presence/height GeoTIFFs for the KL bounding box via the public regional notebook. Estimated heights improve shade modelling, not floor identification; the temporal product is capped at 100 m. Retain the CC BY 4.0 or ODbL attribution as specified.',y,link('Google dataset explanation','https://research.google/blog/open-buildings-25d-temporal-dataset-tracks-building-changes-across-the-global-south/')+' · '+link('Regional GeoTIFF download notebook','https://colab.research.google.com/github/google-research/google-research/blob/master/building_detection/open_buildings_temporal_download_region_geotiffs.ipynb'))
y=item('P2','Meta/WRI Canopy Height Maps V2 — shade from trees','Acquire KL-area canopy-height raster tiles plus observation-date metadata, licence/readme and tile index (CC BY 4.0 per dataset). Use for estimated canopy geometry; field-check actual trees and roof gaps, especially at UM and Perdana.',y,link('Open AWS data registry','https://registry.opendata.aws/dataforgood-fb-forestsv2/')+' · '+link('CHMv2 exploration notebook','https://github.com/facebookresearch/dinov3/blob/main/notebooks/chmv2_dataset_exploration.ipynb'))
y=item('P2','DBKL / MyGDI / UM — authoritative local assets','Check published open-data catalogues for parks, markets, toilets, footbridges, lighting, public access and tree inventories. Request spatial GIS assets from the responsible departments; not every public catalogue record is a downloadable reusable dataset.',y,link('DBKL open data','https://www.dbkl.gov.my/en/data-statistik/data-terbuka')+' · '+link('MyGDI Explorer','https://mygdix.mygeoportal.gov.my/')+' · UM Estates')
y=item('P2','Official transit feeds and station plans','Maintain GTFS schedules/stops from Malaysia’s official transport-data API; use real station gate/level plans and lift observations for the last 500 metres. GTFS stop coordinates are not necessarily accessible entrances.',y,link('Malaysia data catalogue / transport API','https://developer.data.gov.my/realtime-api/gtfs-realtime')+' · '+link('MRT Pasar Seni','https://www.mymrt.com.my/projects/kajang-line/stations/pasar-seni/'))
y=item('P3','Heat, slope and accessibility audits','The app already uses Open-Meteo and a coarse terrain raster. Add better permitted local elevation or surveyed path grades, tree records and route-condition audits. Explore accessibility collaboration with IncluCity and local researchers; confirm data rights.',y,link('Open-Meteo documentation','https://open-meteo.com/en/docs')+' · '+link('IncluCity','https://inclucity.my/')+' · '+link('OpenSidewalks schema','https://wiki.openstreetmap.org/wiki/Foundation/Local_Chapters/United_States/Pedestrian_Working_Group/Schema/1.1.1'))
y=note('Free download does not always mean free commercial service or unrestricted merging. Confirm each release’s attribution and commercial-use terms. For example, public API quotas and terms differ from open-source code licences. Preserve original sources separately.',y,'#e9f1f7',blue)
check(y);footer()
# 7
y=head('07 / Prepare your upload','Send files that can actually be imported.','Do not worry about cleaning every file first. Upload the raw export, metadata and permission note. This is the most efficient structured handoff for the repository.')
y=table(['Package / file','Format and requirements'],[
('01_osm/','Original .osm.pbf (or raw Overpass .json/.json.gz), download date, source URL, boundary, licence. Include complete nodes/ways/relations.'),
('02_places/','Overture place GeoParquet or GeoJSON; business CSV / XLSX; stable source IDs, original names, geometry, local categories, dates and licence.'),
('03_indoor/','Public operator source plan (PDF/CAD only if permitted), preferably GeoPackage/GeoJSON/IMDF/IndoorGML, layer names and CRS; floor/door/connector IDs and source terms.'),
('04_heights_canopy/','GeoTIFF(s), original tile/index & projection files, raster value units, acquisition/observation date and licence. Do not send screenshots.'),
('05_field_checks/','CSV / GeoJSON observation export; building, path or asset ID; public coordinates; checked fields; evidence date/expiry; reviewer role, source and status.')
],[150,CW-150],y,[8.4,8.5])
y=section('Minimum structured column headers',y)
y=para('<b>Venue CSV:</b> source_id, building_id, name, category, lat, lng, floor_level, floor_label, unit, entrance_id, cuisine, diet, opening_hours, price_min_rm, price_max_rm, observed_at, source_url, licence.',M,y,CW,9,13.4,muted)-8
y=para('<b>Indoor connection CSV/GeoPackage:</b> building_id, feature_id, kind, from_node, to_node, from_floor, to_floor, geometry, public_access, width_m, slope_pct, connector_type, connected_door_id, observed_at, source_ref.',M,y,CW,9,13.4,muted)-10
y=section('Coordinate and ID convention',y)
y=para('Use WGS84 / EPSG:4326. GeoJSON coordinates are <b>[longitude, latitude]</b>; TownshipGo point records are <b>[latitude, longitude]</b>. Keep numeric level and sign label separate; unknown floor is null. Keep stable building/asset IDs and raw source references. Do not infer a connector from two nearby points.',M,y,CW,9,13.2,muted)-10
y=note('<b>Import-ready workflow:</b> Dashboard → Places &amp; indoors → export gap CSVs → validate a licensed floor-plan JSON → download staged supplement. Place it at <b>data/{area}/source/indoor-survey.json</b>. The repo’s <i>docs/sidequest-and-indoor-navigation.md</i> defines the schema; new walkable geometry must be incorporated into the reviewed underlying graph. Validate and rebuild before any public release.',y,'#e8f2eb',teal)
check(y);footer()
# 8
y=head('08 / Rollout','Measure what changes for real walkers.','Proposed implementation milestones. Begin with bounded, high-demand walking corridors and expand only once the evidence and operator workflows are repeatable.')
y=table(['Phase','Recommended acquisition & check','Acceptance goal (proposed)'],[
('1 · First complete indoor trips','Central Market and KL Sentral / NU Sentral; obtain directory, floor plan and permission; confirm public door connections.','10–20 representative exact entrance-to-door journeys; no cross-floor guesses.'),
('2 · Daily discovery','Obtain public cuisine/hours/price information from local businesses in Pasar Seni, Brickfields and UM; collect opt-in community recommendations.','100 useful local destinations with dated hours; verify sample Sidequest results, shuffles and return trips.'),
('3 · Inclusive approaches','UM campus, transit exits, Bukit Bintang–KLCC link, Perdana: map benches, safe crossing connections, tactile paths, ramps and lift status.','Audit the highest-priority access gaps; compare a diverse set of profile-relevant routes before and after fixes.'),
('4 · Citywide detail','Refresh municipal OSM extract + Overture metadata; add qualified heights and canopy; obtain local operator records across remaining KL neighbourhoods.','Use coverage per neighbourhood, connected paths, explicit unknowns and data freshness—not a blanket claim of full coverage.'),
('5 · Repeatable model','Set up a regular property directory refresh, public checkpoint QR signage (with permission), condition verification and report-to-repair process.','Track approved venue data, field-checked doors, verification expiry, repairs and changes in reachable destinations.')
],[109,230,CW-339],y,[8.6,8.5,8.4])
y=section('Minimum before claiming exact indoor navigation',y)
for label,body in [
('✓  Connected geometry','A real shared route from the selected outdoor or indoor starting point to the observed public door, with all floor changes modelled.'),
('✓  Current access checks','Requirements shown honestly; blocked corridors excluded; lifts checked before use; unknown fields remain unknown.'),
('✓  Usable mobile experience','People can identify their floor, select the actual shop, follow instructions and find an alternative or report a problem.')]:
    y=para('<b>'+label+'</b> — '+body,M,y,CW,9.1,13.5,ink)-9
y=note('<b>Success metric:</b> how many real, useful journeys can be completed reliably for different walking needs. The durable advantage is a licensed, continuously checked neighbourhood dataset plus responsible local operators—not the number of 3D buildings or random recommendations.',y,'#f1e9f2',plum)
check(y);footer()
c.save()
print(target)
