// Rebuild an immutable walking/map snapshot from a complete supplied extract.
// Existing historical sources and database observations are not overwritten.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {PILOTS,pointInPilot,pointInBounds} from '../lib/pilots.ts';
import {cityContainsLine} from '../lib/kl-boundary.ts';
import {representative,networkCoverage} from '../lib/data/osm.ts';
import {geometryBounds,SpatialGrid} from '../lib/spatial-grid.ts';
import {metres,pointAt} from '../lib/walking-geometry.ts';
import {buildGraph} from '../lib/routing.ts';
import {wayFacts} from './pedestrian-model.mjs';
import {buildCartography} from './map-cartography.mjs';
import {buildDiscoveryCatalogue} from './indoor-catalogue.mjs';
import {applyDiscoveryData} from '../lib/discovery-data.ts';
import {DEFAULT_NEEDS} from '../lib/walking.ts';
import {planJourney} from '../lib/journeys.ts';
import {windowCitySnapshot} from '../lib/city-routing.ts';
import {withMappedDetails} from '../lib/pilot-walking-details.ts';
import {createPilotSnapshot} from './pilot-snapshot.mjs';
import {validatePilotSnapshot} from './pilot-export.mjs';
import {mappedWayfinding} from './pilot-osm-details.mjs';
import {connectTransitStops} from './pilot-transit-links.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const ref=e=>e.type+'/'+e.id;
const sourceRef='https://www.openstreetmap.org/';
function validPoint(p){return Number.isFinite(p?.lat)&&Number.isFinite(p?.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;}
export function validateRegionalClip(raw){
    assert.ok(raw?.version===.6&&raw?.townshipgo_clip?.version===1&&Array.isArray(raw.elements),'Use the current TownshipGo PBF clip (all parts).');
    const date=raw.osm3s?.timestamp_osm_base;
    assert.ok(date&&Number.isFinite(Date.parse(date)),'A real dated source is required.');
    const meta=raw.townshipgo_clip;
    assert.ok(Array.isArray(meta.regions)&&meta.regions.length&&Number.isSafeInteger(meta.source_bytes)&&meta.source_bytes>0,'Missing clip coverage metadata.');
    assert.ok(meta.counts?.incomplete_ways===0&&meta.counts?.missing_nodes===0,'The supplied source has incomplete way geometry; do not publish a potentially disconnected extract. Reclip the original file.');
    assert.ok(!meta.header?.timestamp||Date.parse(meta.header.timestamp)===Date.parse(date),'Source date does not match the PBF header.');
    const ids=new Set(),counts={nodes:0,ways:0,relations:0};
    for(const e of raw.elements){
        assert.ok(['node','way','relation'].includes(e.type)&&Number.isSafeInteger(e.id)&&e.id>0&&!ids.has(ref(e)),'Duplicate/invalid OSM source identity.');
        ids.add(ref(e));counts[e.type+'s']++;
        assert.ok(e.tags&&typeof e.tags==='object'&&!Array.isArray(e.tags)&&Object.entries(e.tags).every(([k,v])=>k.length&&typeof v==='string'),'Invalid map tags.');
        if(e.type==='node')assert.ok(validPoint(e),'Invalid source node coordinates.');
        if(e.type==='way')assert.ok(Array.isArray(e.nodes)&&e.nodes.length>=2&&e.nodes.every(n=>Number.isSafeInteger(n)&&n>0)&&Array.isArray(e.geometry)&&e.geometry.length===e.nodes.length&&e.geometry.every(validPoint),'Incomplete original way geometry.');
        if(e.type==='relation')assert.ok(Array.isArray(e.members)&&e.members.every(m=>['node','way'].includes(m.type)&&Number.isSafeInteger(m.ref)&&m.ref>0&&typeof m.role==='string'&&(m.type==='way'?Array.isArray(m.geometry)&&m.geometry.length>=2&&m.geometry.every(validPoint):validPoint(m))),'Incomplete relation membership.');
    }
    assert.ok(Object.keys(counts).every(k=>counts[k]===meta.counts[k]),'Source record counts do not match the clip manifest.');
    // Referenced way coordinates must be identical everywhere. Conflicting
    // copied/damaged nodes cannot form a junction in an authoritative release.
    const coordinates=new Map();
    const match=(id,p)=>{const old=coordinates.get(id);assert.ok(!old||old.lat===p.lat&&old.lon===p.lon,'Conflicting coordinates for a source node.');if(!old)coordinates.set(id,p);};
    for(const e of raw.elements){if(e.type==='node')match(e.id,e);if(e.type==='way')for(let i=0;i<e.nodes.length;i++)match(e.nodes[i],e.geometry[i]);}
    const ways=new Map(raw.elements.filter(e=>e.type==='way').map(e=>[e.id,e]));
    for(const e of raw.elements.filter(e=>e.type==='relation'))for(const m of e.members){
        if(m.type==='node')match(m.ref,m);
        else {const w=ways.get(m.ref);assert.ok(w&&JSON.stringify(w.geometry)===JSON.stringify(m.geometry),'Relation geometry differs from its original member way.');}
    }
    return counts;
}

/** Retain complete shapes touching each area; routing is clipped separately
 * to the exact study boundary. A complete extract is authoritative for its
 * bounds: absent old OSM IDs are NOT quietly re-added from older archives. */
export function selectRegion(raw,area,sourceURL){
    const [s,w,n,e]=PILOTS[area].bounds;
    const covered=raw.townshipgo_clip.regions.some(r=>r.id===area&&r.bounds.every((x,i)=>Math.abs(x-PILOTS[area].bounds[i])<1e-8));
    assert.ok(covered,'The clip does not declare complete coverage for '+area+'. Select that area when clipping.');
    const within=p=>validPoint(p)&&pointInBounds([p.lat,p.lon],[s,w,n,e])&&(area!=='kuala-lumpur'||pointInPilot([p.lat,p.lon],area));
    const elements=new Map(raw.elements.map(x=>[ref(x),x])),selected=new Set();
    for(const x of raw.elements){
        if(x.type==='node'?within(x):x.type==='way'?x.geometry.some(within):x.id===2939672&&area==='kuala-lumpur'||x.members.some(m=>m.type==='node'?within(m):m.geometry?.some(within)))selected.add(ref(x));
    }
    // Preserve tagged nodes of boundary-touching complete ways and all
    // polygon member ways, including any continuation outside the boundary.
    for(const key of [...selected]){
        const item=elements.get(key);
        if(item.type==='relation')for(const m of item.members)if(elements.has(m.type+'/'+m.ref))selected.add(m.type+'/'+m.ref);
    }
    for(const key of [...selected]){
        const item=elements.get(key);
        if(item.type==='way')for(const id of item.nodes)if(elements.has('node/'+id))selected.add('node/'+id);
    }
    const date=raw.osm3s.timestamp_osm_base;
    return {version:.6,generator:'TownshipGo authoritative regional OSM release',osm3s:raw.osm3s,
        townshipgo_release:{version:1,authoritative:true,area,source_name:raw.townshipgo_clip.source_name,
            source_bytes:raw.townshipgo_clip.source_bytes,source_sha256:raw.townshipgo_clip.source_sha256??null,data_at:date,original_header:raw.townshipgo_clip.header,
            source_counts:raw.townshipgo_clip.counts,source_url:sourceURL},
        elements:raw.elements.filter(x=>selected.has(ref(x))).map(x=>({...x,sourceDate:date.slice(0,10),sourceArchive:sourceURL}))};
}

const nodeOffsets={'pasar-seni':100_000_000_000_000,'um-campus':110_000_000_000_000,'kuala-lumpur':200_000_000_000_000};
const previousOfficial=a=>Object.fromEntries(Object.entries(a.properties??{}).filter(([key])=>key.startsWith('official_')));
const oldSourceIsIndependent=s=>!/^osm|^geofabrik|^prior-|^city-boundary/i.test(s.id)&&s.status!=='not_loaded';
function inAreaLine(line,area){
    return area==='kuala-lumpur'?cityContainsLine(line):line.every(([lng,lat])=>pointInPilot([lat,lng],area));
}
// Use the original dated district references as neighbourhood labels only.
// Each routable start and representative sample is recalculated, not copied.
export function refreshNeighbourhoods(bundle,raw,previous,catalogue,routeEdges,at){
    const area=bundle.area_id,edges=routeEdges.filter(e=>!e.world?.restricted),graph=buildGraph(bundle.graph.nodes,edges);
    const topology=networkCoverage([...graph.nodes.values()],[...graph.edges.values()],[]);
    const edgeGrid=new SpatialGrid(.004),pointGrid=new SpatialGrid(.004);
    for(const edge of graph.edges.values())edgeGrid.add(edge,geometryBounds(edge.geometry));
    const mapped=withMappedDetails(edges,bundle.walking,bundle.context);
    const walking=applyDiscoveryData(mapped.walking,catalogue),byAsset=new Map(walking.assets.map(a=>[a.id,a]));
    for(const a of walking.assets){
        const path=a.edge_id!==null&&graph.edges.get(a.edge_id),place=a.parent_id?byAsset.get(a.parent_id):a;
        if(!path||!place||place.properties.discovery_indoor_required===true||!['destination','transit','rest','water','toilet','shelter'].includes(place.kind))continue;
        const group=topology.component.get(path.from_node);
        pointGrid.add({a,place,group},[a.lat,a.lng,a.lat,a.lng]);
    }
    const origin=bundle.context.origin.coordinates;
    const originNode=[...graph.nodes.values()].find(x=>x.lat===origin[0]&&x.lng===origin[1]);
    const core=originNode&&topology.component.get(originNode.id);
    const rawRefs=new Map(raw.elements.map(e=>[ref(e),e]));
    const anchors=(previous.context.neighbourhoods??[]).map(old=>{
        const key=old.source_ref?.replace(sourceRef,''),mapped=key&&rawRefs.get(key),p=mapped&&representative(mapped);
        return {id:old.id,name:old.name,coordinates:p&&pointInPilot(p,area)?p:old.coordinates,
            source_ref:old.source_ref,reference_note:p?'Current mapped reference':'Previous dated orientation reference; start recalculated on current paths'};
    }).filter(a=>pointInPilot(a.coordinates,area));
    return anchors.map(anchor=>{
        const [lat,lng]=anchor.coordinates,delta=.016,local=edgeGrid.query([lat-delta,lng-delta,lat+delta,lng+delta]);
        const neighbours=pointGrid.query([lat-delta,lng-delta,lat+delta,lng+delta]);
        const groups=new Map();for(const p of neighbours){const a=groups.get(p.group)??[];a.push(p);groups.set(p.group,a);}
        const candidates=[];
        for(const e of local){
            if(e.has_steps||e.is_crossing||e.world?.structure==='indoor'||!e.world?.levelGroups.includes('ground'))continue;
            const group=topology.component.get(e.from_node);if(!groups.has(group))continue;
            const [x,y]=pointAt(e.geometry,.5),distance=metres([x,y],[lng,lat]);if(distance>900)continue;
            candidates.push({edge_id:e.id,coordinates:[y,x],group,distance});
        }
        candidates.sort((a,b)=>a.distance-b.distance||a.edge_id-b.edge_id);
        const localPaths=local.filter(e=>e.geometry.some(p=>metres(p,[lng,lat])<=500)).length;
        let best=null,sample=null,localPlaces=0;
        const tested=new Set();
        const snapshot={nodes:bundle.graph.nodes,edges:mapped.edges,walking,hazards:[]};
        for(const candidate of candidates){
            if(tested.has(candidate.group)||tested.size>=10)continue;tested.add(candidate.group);
            const [y,x]=candidate.coordinates;
            const venues=[...new Map((groups.get(candidate.group)??[]).filter(p=>{
                const distance=metres([p.a.lng,p.a.lat],[x,y]);return distance>=80&&distance<1500&&['destination','transit'].includes(p.place.kind);
            }).map(p=>[p.place.id,p.place])).values()].sort((a,b)=>metres([a.lng,a.lat],[x,y])-metres([b.lng,b.lat],[x,y]));
            if(!best){best=candidate;localPlaces=venues.length;}
            for(const place of venues.slice(0,8)){
                const command={type:'journey',input:{origin:candidate.coordinates,destination:place,profile:'everyday',needs:{...DEFAULT_NEEDS,max_slope_pct:20,budget_min:45},departure_at:at},modes:['direct']};
                const scope=windowCitySnapshot(snapshot,command),plan=planJourney(scope.nodes,scope.edges,scope.walking,command.input,[],null,['direct']);
                if(plan.routes.direct?.length_m>=80){
                    best=candidate;localPlaces=venues.length;sample={place_id:place.id,place_name:place.name,distance_m:Math.round(plan.routes.direct.length_m),departure_at:at,budget_min:45,profile:'everyday',evidence:'computed source-map sample, not field-verified'};break;
                }
            }
            if(sample)break;
        }
        return {...anchor,local_paths:localPaths,connected_to_core:!!best&&best.group===core,
            ...(best?{start:{coordinates:best.coordinates,edge_id:best.edge_id,distance_m:Math.round(best.distance)},local_places:localPlaces}:{}),...(sample?{sample}:{})};
    });
}

export async function buildRegionRelease(area,raw,prior,folder){
    const date=raw.osm3s.timestamp_osm_base;
    await mkdir(resolve(folder,'source'),{recursive:true});
    const rawText=JSON.stringify(raw),compressed=gzipSync(rawText,{level:9});
    const rawFile=resolve(folder,'source',area==='kuala-lumpur'?'city-osm.json.gz':area+'-osm.json.gz');
    await writeFile(rawFile,compressed);
    const osmSource={id:'osm',name:'OpenStreetMap · supplied Geofabrik regional extract',url:raw.townshipgo_release.source_url,license:'ODbL-1.0',status:'loaded',fetched_at:null,data_at:date,
        records:raw.elements.length,sha256:sha256(rawText),archive_sha256:sha256(compressed),original_sha256:raw.townshipgo_release.source_sha256,
        note:'One authoritative OSM extract; complete original shared node and way geometry. Source tags are dated mapping evidence, not field verification.'};
    const sources=[osmSource,...prior.context.sources.filter(oldSourceIsIndependent).map(s=>({...s,note:s.note+' Retained with its original date; not refreshed by the PBF.'}))];
    const work=resolve(folder,'.build');
    await mkdir(work,{recursive:true});
    const sourcePath=resolve(work,'osm.json'),graphPath=resolve(work,'graph.json');
    // Feed all tagged source nodes to the graph builder for real crossing
    // and barrier information. Complete ways are retained; roads never enter
    // the walking graph merely because they exist in the extract.
    await writeFile(sourcePath,rawText);
    execFileSync(process.execPath,['scripts/osm-to-graph.mjs','--city','--in',sourcePath,'--out-json',graphPath],{cwd:root,stdio:'inherit'});
    const graph=JSON.parse(await readFile(graphPath,'utf8'));
    const ways=new Map(raw.elements.filter(e=>e.type==='way').map(e=>[e.id,e]));
    const boundaryOmitted=graph.edges.filter(e=>!inAreaLine(e.geometry,area)).length;
    graph.edges=graph.edges.filter(e=>inAreaLine(e.geometry,area)&&!wayFacts(ways.get(e.osm_way_id)?.tags).restricted);
    const ids=new Set(graph.edges.flatMap(e=>[e.from_node,e.to_node]));graph.nodes=graph.nodes.filter(n=>ids.has(n.id));
    assert.ok(graph.edges.length>0,'No connected real walking network for '+area+'.');
    // The full Central KL region is now a single source release rather than
    // its old central core plus historical appended graph.
    const bundle=createPilotSnapshot(graph,raw,{sources,bounds:PILOTS[area].bounds,osm_date:date},date,area);
    const details=mappedWayfinding(bundle,raw);
    const byRef=new Map(raw.elements.map(e=>[sourceRef+ref(e),e]));
    const existing=new Set(bundle.walking.assets.map(a=>a.id));
    bundle.walking.assets.push(...details.entrances.filter(a=>!existing.has(a.id)));
    const priorAssets=new Map(prior.walking.assets.map(a=>[a.external_id,a]));
    for(const a of bundle.walking.assets){
        const e=byRef.get(a.source_ref);if(e){a.properties.map_archive=e.sourceArchive;a.properties.map_snapshot=e.sourceDate;}
        const old=priorAssets.get(a.external_id);
        if(old&&a.kind!=='entrance'&&old.source_ref===a.source_ref&&metres([a.lng,a.lat],[old.lng,old.lat])<=50){
            a.properties={...a.properties,...previousOfficial(old)};
        }
    }
    bundle.context.walking_details={paths:details.paths,facilities:details.facilities};
    // Preserve schedules and demographic/environment provenance independently;
    // only new geographical links are derived from the supplied source.
    bundle.context.transit={...prior.context.transit,stops:connectTransitStops(prior.context.transit.stops.filter(s=>pointInPilot([s.lat,s.lng],area)),bundle.walking.assets,bundle.graph.edges)};
    bundle.context.demand=prior.context.demand;bundle.context.demographics=prior.context.demographics;
    bundle.context.environment=prior.context.environment;bundle.context.landmarks=details.qids;
    bundle.context.osm_release={...raw.townshipgo_release,previous_dataset_id:prior.context.dataset_id};
    const offset=nodeOffsets[area];assert.ok(offset,'Use an independent supported graph for refreshed pilots.');
    bundle.graph.nodes=bundle.graph.nodes.map(n=>({...n,id:n.id+offset}));
    bundle.graph.edges=bundle.graph.edges.map(e=>({...e,from_node:e.from_node+offset,to_node:e.to_node+offset}));
    bundle.walking.assets.sort((a,b)=>Number(a.parent_id!==null)-Number(b.parent_id!==null)||Number(a.id)-Number(b.id));
    const dataset=sha256(JSON.stringify({nodes:bundle.graph.nodes,edges:bundle.graph.edges,assets:bundle.walking.assets,release:osmSource.sha256}));
    bundle.graph.source.dataset_id=bundle.context.dataset_id=bundle.walking.dataset_id=dataset;
    const {coverage,component,largest}=networkCoverage(bundle.graph.nodes,bundle.graph.edges,bundle.walking.assets);
    bundle.context.coverage=coverage;
    if(area==='kuala-lumpur'){
        const grid=new SpatialGrid(.01);for(const e of bundle.graph.edges)grid.add(e,geometryBounds(e.geometry));
        const cells=[],[s,w,n,e]=PILOTS[area].bounds;
        for(let row=Math.floor(s/.01);row<=Math.floor(n/.01);row++)for(let col=Math.floor(w/.01);col<=Math.floor(e/.01);col++){
            const bounds=[row*.01,col*.01,(row+1)*.01,(col+1)*.01],local=grid.query(bounds);
            if(local.length||pointInPilot([(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2],area))cells.push({id:row+'-'+col,bounds,paths:local.length,core_paths:local.filter(p=>component.get(p.from_node)===largest).length});
        }
        bundle.context.city_coverage={boundary_ref:'relation/2939672',archive_date:date,excluded_boundary_segments:boundaryOmitted,moved_vertex_groups:0,cells};
    }
    const elements=new Map(raw.elements.map(e=>[ref(e),e])),features=buildCartography(raw.elements),catalogue=buildDiscoveryCatalogue({area,bundle,elements,features,dataDate:date.slice(0,10)});
    const routeEdges=bundle.graph.edges.map(e=>({...e,world:wayFacts(ways.get(e.osm_way_id)?.tags)}));
    // Sample an ordinary noon walk on the release date in MYT. It is a
    // computed route, never a live or field-verified accessibility claim.
    const at=date.slice(0,10)+'T04:00:00Z';
    bundle.context.neighbourhoods=refreshNeighbourhoods(bundle,raw,prior,catalogue,routeEdges,at);
    validatePilotSnapshot(bundle,area);
    const body=gzipSync(JSON.stringify(bundle),{level:9});
    await writeFile(resolve(folder,'bundle.json.gz'),body);
    await writeFile(resolve(folder,'source','sources.json'),JSON.stringify(sources,null,2)+'\n');
    return {bundle,catalogue,mapCounts:features.reduce((s,f)=>(s[f.properties.kind]=(s[f.properties.kind]??0)+1,s),{}),files:{raw:rawFile,bundle:resolve(folder,'bundle.json.gz'),sources:resolve(folder,'source','sources.json')}};
}

export function compareRegion(prior,result){
    const current=result.bundle,oldEdges=new Map(prior.graph.edges.map(e=>[e.id,e])),oldAssets=new Map(prior.walking.assets.map(a=>[a.id,a]));
    const unchangedPaths=current.graph.edges.filter(e=>{const old=oldEdges.get(e.id);return old&&old.osm_way_id===e.osm_way_id&&JSON.stringify(old.geometry)===JSON.stringify(e.geometry);}).length;
    const unchangedAssets=current.walking.assets.filter(a=>{const old=oldAssets.get(a.id);return old&&old.source_ref===a.source_ref&&old.lat===a.lat&&old.lng===a.lng;}).length;
    return {area:current.area_id,previous_dataset:prior.context.dataset_id,dataset:current.context.dataset_id,previous:prior.context.coverage,current:current.context.coverage,
        paths_same_original_geometry:unchangedPaths,places_same_original_position:unchangedAssets,previous_paths_not_identical:prior.graph.edges.length-unchangedPaths,
        previous_assets_not_identical:prior.walking.assets.length-unchangedAssets,
        neighbourhoods:(current.context.neighbourhoods??[]).map(n=>({name:n.name,start:!!n.start,sample:!!n.sample})),discovery:result.catalogue.counts,map:result.mapCounts,
        caution:'No prior observation or report is automatically carried to this release. The existing database and historical source archives remain unchanged.'};
}
