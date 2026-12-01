// Assemble pinned, publicly redistributable OSM archives, or an authorised
// newer complete "out geom" / node+way extract supplied with its actual URL.
// A citywide street backdrop is NOT a pedestrian network.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {inKualaLumpur} from '../lib/kl-boundary.ts';
import {representative} from '../lib/data/osm.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const {values}=parseArgs({options:{'archive-dir':{type:'string',default:'.local/sources/whole-kl'},'osm-file':{type:'string'},'osm-url':{type:'string'}}});
const base=values['archive-dir'],out=root+'data/kuala-lumpur/source/';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=async path=>{const bytes=await readFile(path);return {data:JSON.parse(path.endsWith('.gz')?gunzipSync(bytes):bytes),sha256:sha(bytes)};};
const url=(repo,revision,path)=>'https://github.com/'+repo+'/blob/'+revision+'/'+path;
const mapAssets='spacingouty09/map-assets',mapRevision='9d1126013fbc02a77eddf24dbf482e7b70ef6924';
const mapData='jerrychong25/malaysia-map-data',mapDataRevision='c66d725428def71bbcab69f9cb53a6c4b531fe23';
const archiveRevision='6e49cc0b060e77b0a09f55572f018096597da071';
const own='RoshanM75/Township_Test',ownRevision='0fa2d19';
const key=e=>e.type+'/'+e.id;
const elements=new Map(),sources=[];
const relevant=e=>e.tags&&Object.keys(e.tags).length>0;
const coord=p=>Number.isFinite(p?.lat)&&Number.isFinite(p?.lon);
function intersectsCity(e){
    if(e.type==='node')return coord(e)&&inKualaLumpur([e.lat,e.lon]);
    const points=e.geometry??e.members?.flatMap(m=>m.geometry??[])??[];
    if(points.length)return points.some(p=>coord(p)&&inKualaLumpur([p.lat,p.lon]));
    const p=representative(e);return p&&inKualaLumpur(p);
}
function put(e,source){
    if(!['node','way','relation'].includes(e.type)||!relevant(e)||!Number.isSafeInteger(e.id)||e.id<=0||!intersectsCity(e))return;
    const k=key(e);if(elements.has(k))return;
    const {type,id,lat,lon,nodes,geometry,tags,center,members}=e;
    elements.set(k,{type,id,lat,lon,nodes,geometry,tags,center,members,sourceArchive:source.url,sourceDate:source.data_at?.slice(0,10)});
    source.records++;
}
async function osm(path,id,name,sourceUrl,note,fallbackDate=null){
    const {data,sha256}=await read(path);assert.ok(Array.isArray(data.elements)&&!data.remark,'Incomplete OSM source: '+path);
    const source={id,name,url:sourceUrl,license:'ODbL-1.0',status:'loaded',fetched_at:null,data_at:data.osm3s?.timestamp_osm_base??fallbackDate,records:0,sha256,note};
    const nodes=new Map(data.elements.filter(e=>e.type==='node'&&coord(e)).map(e=>[e.id,e]));
    for(const element of data.elements){
        if(element.type==='way'&&!element.geometry&&element.nodes?.length){
            const points=element.nodes.map(n=>nodes.get(n));
            if(points.every(coord))element.geometry=points.map(({lat,lon})=>({lat,lon}));
        }
        put(element,source);
    }
    sources.push(source);console.log(source.id,source.records,source.data_at);
}
function geoElement(f){
    const match=/^(node|way|relation)\/(\d+)$/.exec(f.id??f.properties?.['@id']??'');if(!match||!f.geometry)return null;
    const tags=Object.fromEntries(Object.entries(f.properties??{}).filter(([k,v])=>k!=='@id'&&typeof v==='string'));
    const record={type:match[1],id:Number(match[2]),tags},g=f.geometry;
    const line=coords=>coords.map(([lon,lat])=>({lat,lon}));
    if(g.type==='Point')return {...record,lat:g.coordinates[1],lon:g.coordinates[0]};
    if(g.type==='LineString')return {...record,geometry:line(g.coordinates)};
    if(g.type==='Polygon'&&record.type==='way')return {...record,geometry:line(g.coordinates[0])};
    if(['Polygon','MultiPolygon'].includes(g.type)&&record.type==='relation')return {...record,tags:{...tags,type:'multipolygon'},members:(g.type==='Polygon'?[g.coordinates]:g.coordinates).flatMap(poly=>poly.map((r,i)=>({type:'way',role:i?'inner':'outer',geometry:line(r)})))};
    return null;
}
async function geo(path,id,name,sourceUrl,date,note){
    const {data,sha256}=await read(path);assert.ok(Array.isArray(data.features));
    const source={id,name,url:sourceUrl,license:'ODbL-1.0',status:'loaded',fetched_at:null,data_at:date,records:0,sha256,note};
    for(const f of data.features){const e=geoElement(f);if(e)put(e,source);}
    sources.push(source);console.log(source.id,source.records,source.data_at);
}
async function wheelcheckPlaces(){
    const path=base+'/wheelcheck/data/places-seed.sql.gz',bytes=await readFile(path),raw=gunzipSync(bytes).toString('utf8');
    const source={id:'osm-city-places',name:'OSM venue directory (WheelCheck archive)',url:url('sirhafizho/wheelcheck','8e3fcefc3b5d9b9631797f248eb6198cbc3cd88d','data/places-seed.sql.gz'),license:'ODbL-1.0',status:'loaded',fetched_at:null,data_at:null,records:0,sha256:sha(bytes),note:'Only explicit OSM-derived venue records. No reviews, personal data, inferred accessibility scores or checked status. Snapshot date not supplied.'};
    const tags={HOSPITAL:{healthcare:'yes'},CLINIC:{amenity:'clinic'},PHARMACY:{amenity:'pharmacy'},MALL:{shop:'mall'},RESTAURANT:{amenity:'restaurant'},CAFE:{amenity:'cafe'},MOSQUE:{amenity:'place_of_worship'},HOTEL:{tourism:'hotel'},PARK:{leisure:'park'},TOILET:{amenity:'toilets'},GROCERY:{shop:'supermarket'},SUPERMARKET:{shop:'supermarket'},LIBRARY:{amenity:'library'}};
    let columns;
    for(const row of raw.split('\n')){
        if(!columns){columns=/^COPY public\.places \(([^)]+)\) FROM stdin;$/.exec(row)?.[1].split(', ');continue;}
        if(row==='\\.')break;
        const cells=row.split('\t'),value=name=>cells[columns.indexOf(name)],ref=/^osm:(node|way|relation):(\d+)$/.exec(value('osm_id')??''),name=value('name'),location=value('location'),category=tags[value('category')];
        if(!ref||value('data_source')!=='OSM'||!category||!name||name==='\\N'||!/^0101000020E6100000[\da-f]{32}$/i.test(location??''))continue;
        const b=Buffer.from(location,'hex'),lon=b.readDoubleLE(9),lat=b.readDoubleLE(17);
        if(!inKualaLumpur([lat,lon]))continue;
        const wheelchair=value('osm_wheelchair_tag');
        put({type:ref[1],id:Number(ref[2]),...(ref[1]==='node'?{lat,lon}:{center:{lat,lon}}),tags:{...category,name,...(['yes','no','limited'].includes(wheelchair)?{wheelchair}:{})}},source);
    }
    assert.ok(columns,'Missing OSM-derived place archive');sources.push(source);console.log(source.id,source.records);
}
await mkdir(out,{recursive:true});
// A supplied fresh extract takes priority; only checked source files, not an
// external service fallback inside the app. Older archives supplement absent IDs.
if(values['osm-file']){
    assert.ok(values['osm-url']&&new URL(values['osm-url']).protocol==='https:','Supply the legal source URL.');
    await osm(values['osm-file'],'osm-fresh','OpenStreetMap · supplied city extract',values['osm-url'],'Authorised current municipal extract; map tags are not field checks.');
}
for(const [area,file,label] of [
    ['um-campus','um-campus-osm.json.gz','UM detailed source'],
    ['pasar-seni','pasar-seni-osm.json.gz','Central KL detailed source'],
    ['um-campus','map-context.json.gz','UM map context'],
    ['pasar-seni','map-context.json.gz','Central KL map context'],
    ['pasar-seni','expanded-map-osm.json.gz','Previous Central KL expansion'],
]){
    const path='data/'+area+'/source/'+file;
    await osm(root+path,'prior-'+area+'-'+file.split('.')[0],'OSM · '+label,url(own,ownRevision,path),'Preserved existing source archive. Individual features may have distinct capture dates.');
}
const bukit='areas/bukit-jalil/raw/overpass.json';
await osm(base+'/map-assets/'+bukit,'osm-bukit-jalil','OSM · Bukit Jalil detailed source',url(mapAssets,mapRevision,bukit),'Detailed 2026-10 archive including pedestrian ways, building footprints and facilities.');
// The city pedestrian archive includes node references and all of its original
// tags; reconstruct geometry from source nodes rather than using its derived
// road routing or interpolated topology.
await osm(base+'/pedestrian-archive/scripts/kl_map.json','osm','OSM · full Kuala Lumpur pedestrian archive',url('twangerr969/IT3160-168453-KLMap-N6',archiveRevision,'scripts/kl_map.json'),'Original OSM nodes/ways, dated 2026-03-28. Only explicit walking ways enter the route graph; ordinary roads stay display-only.');
const streets='regions/kuala-lumpur/raw/basemap.json.gz',rail='regions/greater-kl/raw/overpass.json';
await osm(base+'/map-assets/'+streets,'osm-city-streets','OSM · Kuala Lumpur streets and green space',url(mapAssets,mapRevision,streets),'Citywide street, water, vegetation and neighbourhood context. Not a footpath or building survey.');
await osm(base+'/map-assets/'+rail,'osm-city-rail','OSM · Greater KL rail context',url(mapAssets,mapRevision,rail),'Clipped rail and selected regional context; lines do not establish passenger or footpath connections.');
for(const [path,id,name] of [
    ['environment/kuala_lumpur_tree.geojson','osm-city-trees','Mapped trees'],
    ['healthcare/kuala_lumpur_clinic.geojson','osm-city-clinics','Clinics'],
    ['healthcare/kuala_lumpur_dentist.geojson','osm-city-dentists','Dentists'],
    ['healthcare/kuala_lumpur_hospital.geojson','osm-city-hospitals','Hospitals'],
    ['entertainment/kuala_lumpur_cinema.geojson','osm-city-cinemas','Cinemas'],
    ['public-transport/kuala_lumpur_bus_stop.geojson','osm-city-bus-stops','Bus stops'],
])await geo(base+'/map-data/'+path,id,'OSM · '+name,url(mapData,mapDataRevision,path),'2024-05-12','Historical OSM archive repository date, not a current inspection. Tree points do not establish a canopy size or shade.');
await wheelcheckPlaces();
sources.push({id:'city-boundary',name:'W.P. Kuala Lumpur administrative boundary (OSM relation 2939672)',url:'https://github.com/tasadapullo-svg/Malaysia-7Cities-Traffic-Master-Dataset-2025/blob/73ad6ffdbeb0feb74cace66788788ea049389be5/03_osm_network/city_boundaries/Kuala_Lumpur_boundary.geojson',license:'ODbL-1.0',status:'loaded',data_at:null,fetched_at:null,records:1,note:'Original administrative polygon; not a rectangular Greater KL estimate.'});
const snapshot={version:0.6,generator:'TownshipGo pinned OSM archive assembly',osm3s:{timestamp_osm_base:sources.find(s=>s.id==='osm')?.data_at,copyright:'© OpenStreetMap contributors, ODbL'},elements:[...elements.values()]};
await writeFile(out+'city-osm.json.gz',gzipSync(JSON.stringify(snapshot),{level:9}));
await writeFile(out+'sources.json',JSON.stringify(sources,null,2)+'\n');
console.log('City source:',elements.size,'unique OSM elements; compressed public archive.');
