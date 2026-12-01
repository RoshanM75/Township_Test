// Build a new, independently versioned graph for the municipality. The
// three existing pilot namespaces, reports and verification IDs stay intact.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gunzipSync,gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {PILOTS,pointInPilot} from '../lib/pilots.ts';
import {cityContainsLine} from '../lib/kl-boundary.ts';
import {metres,pointAt} from '../lib/walking-geometry.ts';
import {representative,networkCoverage} from '../lib/data/osm.ts';
import {transitContext} from '../lib/data/context.ts';
import {gtfsFiles,fileDigest} from './data-download.mjs';
import {createPilotSnapshot} from './pilot-snapshot.mjs';
import {validatePilotSnapshot,loadPagesPilot} from './pilot-export.mjs';
import {mappedWayfinding} from './pilot-osm-details.mjs';
import {connectTransitStops} from './pilot-transit-links.mjs';
import {buildGraph} from '../lib/routing.ts';
import {wayFacts} from './pedestrian-model.mjs';
import {transitApproachAssets} from '../lib/transit.ts';
import {DEFAULT_NEEDS} from '../lib/walking.ts';
import {planJourney} from '../lib/journeys.ts';
import {windowCitySnapshot} from '../lib/city-routing.ts';
import {SpatialGrid,geometryBounds} from '../lib/spatial-grid.ts';

const root=fileURLToPath(new URL('../',import.meta.url)),area='kuala-lumpur',dir=root+'data/'+area+'/',local=root+'.local/';
const raw=JSON.parse(gunzipSync(await readFile(dir+'source/city-osm.json.gz')));
const sources=JSON.parse(await readFile(dir+'source/sources.json','utf8'));
const prior=await loadPagesPilot(root+'data/pasar-seni/bundle.json','pasar-seni');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const eligible=e=>e.type==='way'&&Array.isArray(e.nodes)&&Array.isArray(e.geometry)&&e.nodes.length===e.geometry.length&&e.geometry.every(p=>Number.isFinite(p?.lat)&&Number.isFinite(p?.lon))&&
    (['footway','path','pedestrian','steps','crossing','corridor'].includes(e.tags?.highway)||(['cycleway','service','track'].includes(e.tags?.highway)&&['yes','designated','permissive'].includes(e.tags.foot)));
const vertexGroups=new Map(),versioned=new Set();let conflicts=0;
// Reconcile an identical shared OSM vertex only if coordinates still agree
// within 2 m. A moved vertex from an old archive is split, not connected to
// today's junction. This does not introduce a pedestrian shortcut.
function vertex(id,p){
    const groups=vertexGroups.get(id)??[];
    const existing=groups.find(g=>metres([p.lon,p.lat],[g.position.lon,g.position.lat])<=2);
    if(existing)return existing;
    const uid=groups.length?10_000_000_000_000+Number.parseInt(hash([id,p.lon,p.lat]).slice(0,10),16):id;
    assert.ok(!groups.length||!versioned.has(uid),'Versioned vertex identity collision');if(groups.length){versioned.add(uid);conflicts++;}
    const group={id:uid,position:{lat:p.lat,lon:p.lon}};groups.push(group);vertexGroups.set(id,groups);return group;
}
const ways=raw.elements.filter(eligible).map(way=>{
    const groups=way.nodes.map((id,i)=>vertex(id,way.geometry[i]));
    return {...way,nodes:groups.map(g=>g.id),geometry:groups.map(g=>g.position)};
});
await mkdir(local,{recursive:true});
await writeFile(local+'city-routing-osm.json',JSON.stringify({elements:ways}));
execFileSync(process.execPath,['scripts/osm-to-graph.mjs','--city','--in',local+'city-routing-osm.json','--out-json',local+'city-routing-graph.json'],{cwd:root,stdio:'inherit'});
const graph=JSON.parse(await readFile(local+'city-routing-graph.json','utf8'));
const initial=graph.edges.length;
graph.edges=graph.edges.filter(e=>cityContainsLine(e.geometry));
const used=new Set(graph.edges.flatMap(e=>[e.from_node,e.to_node]));graph.nodes=graph.nodes.filter(n=>used.has(n.id));
const asOf=raw.osm3s.timestamp_osm_base;
const bundle=createPilotSnapshot(graph,raw,{sources,osm_date:asOf},asOf,area);
const details=mappedWayfinding(bundle,raw);
details.paths??={};details.facilities??={};
// Map-source provenance remains per record. Do not relabel the older
// archival data as the latest day of the merged dataset.
const byRef=new Map(raw.elements.map(e=>['https://www.openstreetmap.org/'+e.type+'/'+e.id,e]));
for(const a of bundle.walking.assets){const e=byRef.get(a.source_ref);if(e?.sourceArchive)a.properties.map_archive=e.sourceArchive;if(e?.sourceDate)a.properties.map_snapshot=e.sourceDate;}
const transit={stops:[],routes:[],service_dates:[],calendars:{}};
for(const [short,agency] of [['rail','rapid-rail-kl'],['bus','rapid-bus-kl'],['feeder','rapid-bus-mrtfeeder']]){
    const path=local+'sources/walking-details/'+short+'.zip';
    const saved=prior.context.sources.find(s=>s.id==='gtfs-'+short);
    assert.equal(await fileDigest(path),saved?.sha256,'Use the pinned original GTFS archive for '+short);
    const part=transitContext(await gtfsFiles(path,PILOTS[area].bounds),agency,area);
    transit.stops.push(...connectTransitStops(part.stops,bundle.walking.assets,bundle.graph.edges));transit.routes.push(...part.routes);transit.service_dates.push(...part.service_dates);Object.assign(transit.calendars,part.calendars);
    sources.push({...saved,records:part.stops.length,note:'Dated static feed; station access and current operation require separate checks.'});
}
const references=[
    ['kepong','Kepong',254074050],['segambut','Segambut',4524539690],['mont-kiara','Mont Kiara',7006077450],
    ['ttdi','Taman Tun Dr Ismail',2873958119],['sentul','Sentul',254072990],['chow-kit','Chow Kit',264908210],
    ['kampung-baru','Kampung Baru',264908203],['setapak','Setapak',254073701],['wangsa-maju','Wangsa Maju',293570246],
    ['keramat','Datuk Keramat',4630792389],['ampang-hilir','Ampang Hilir',4969228239],['pudu','Pudu',254072856],
    ['cheras','Cheras',4420035491],['salak-selatan','Salak Selatan',255033256],['sri-petaling','Sri Petaling',4076094261],
    ['bukit-jalil','Bukit Jalil',4873402430],['bangsar','Bangsar',4420349189],['brickfields','Brickfields',4079497801],
    ['bukit-bintang','Bukit Bintang',4417670148],['bukit-kiara','Bukit Kiara',12999632982],
];
const elements=new Map(raw.elements.map(e=>[e.type+'/'+e.id,e]));
const anchors=references.flatMap(([id,name,ref])=>{const e=elements.get('node/'+ref),coordinates=e&&representative(e);return coordinates&&pointInPilot(coordinates,area)?[{id,name,coordinates,source_ref:'https://www.openstreetmap.org/node/'+ref}]:[];});
for(const [id,name,pattern] of [['titiwangsa','Titiwangsa',/^Titiwangsa/i],['klcc','KLCC',/^KLCC/i],['kl-sentral','KL Sentral',/^KL Sentral/i],['pasar-seni','Pasar Seni',/^Pasar Seni/i],['maluri','Maluri',/^Maluri/i],['universiti','Universiti / UM approach',/^Universiti/i]]){
    const s=transit.stops.find(s=>s.agency==='rapid-rail-kl'&&pattern.test(s.name));
    if(s)anchors.push({id,name,coordinates:[s.lat,s.lng],source_ref:'https://developer.data.gov.my/realtime-api/gtfs-static.en'});
}
const perdana=elements.get('way/111547419');
if(perdana)anchors.push({id:'perdana',name:'Perdana Botanical Gardens',coordinates:representative(perdana),source_ref:'https://www.openstreetmap.org/way/111547419'});
// Select starts near the named neighbourhood on a real mapped public path.
// Prefer a component that also has useful local access points; a tiny path
// beside a place label is not a helpful preset if the next block is disconnected.
const routingEdges=bundle.graph.edges.map(e=>({...e,world:wayFacts(elements.get('way/'+e.osm_way_id)?.tags)})).filter(e=>!e.world.restricted);
const topology=buildGraph(bundle.graph.nodes,routingEdges);
const topologyEdges=[...topology.edges.values()],topologyNodes=[...topology.nodes.values()];
const topo=networkCoverage(topologyNodes,topologyEdges,[]);
const edgeGrid=new SpatialGrid(.006),pointGrid=new SpatialGrid(.006);
for(const e of topologyEdges)edgeGrid.add(e,geometryBounds(e.geometry));
const placeAssets=[...bundle.walking.assets,...transitApproachAssets({...bundle.context,transit})];
const routingSnapshot={nodes:bundle.graph.nodes,edges:routingEdges,walking:{...bundle.walking,assets:placeAssets},hazards:[]};
const byAsset=new Map(placeAssets.map(a=>[a.id,a]));
for(const a of placeAssets){
    if(a.edge_id===null||!topology.edges.has(a.edge_id))continue;
    const place=a.parent_id?byAsset.get(a.parent_id):a;
    if(!place||!['destination','transit','toilet','shelter','rest','water'].includes(place.kind))continue;
    const group=topo.component.get(topology.edges.get(a.edge_id).from_node);
    pointGrid.add({a,place,group},[a.lat,a.lng,a.lat,a.lng]);
}
const origin=bundle.context.origin.coordinates;
const coreEdge=topologyEdges.find(e=>e.geometry.some(([x,y])=>y===origin[0]&&x===origin[1]));
const core=coreEdge&&topo.component.get(coreEdge.from_node);
bundle.context.neighbourhoods=anchors.map(anchor=>{
    const [lat,lng]=anchor.coordinates,delta=.018,local=edgeGrid.query([lat-delta,lng-delta,lat+delta,lng+delta]);
    const paths=local.filter(e=>e.geometry.some(p=>metres(p,[lng,lat])<=500));
    const nearPlaces=pointGrid.query([lat-delta,lng-delta,lat+delta,lng+delta]);
    const groups=new Map();
    for(const p of nearPlaces){const list=groups.get(p.group)??[];list.push(p);groups.set(p.group,list);}
    const candidates=local.filter(e=>!e.has_steps&&!e.is_crossing&&e.world.levelGroups.includes('ground')).flatMap(e=>{
        const key=topo.component.get(e.from_node);
        const targets=groups.get(key)??[];
        return [pointAt(e.geometry,.5),pointAt(e.geometry,.15),pointAt(e.geometry,.85)].flatMap(([x,y])=>{
            const distance=metres([x,y],[lng,lat]);if(distance>900||!pointInPilot([y,x],area))return [];
            const reachable=targets.filter(p=>{const distance=metres([x,y],[p.a.lng,p.a.lat]);return distance>=80&&distance<=1500;});
            const named=reachable.filter(p=>['destination','transit'].includes(p.place.kind)&&p.place.source!=='gtfs');
            const count=new Set(reachable.map(p=>p.place.id)).size;
            const realCount=new Set(named.map(p=>p.place.id)).size;
            return [{coordinates:[y,x],distance,edge_id:e.id,group:key,places:count,real:realCount,reachable}];
        });
    });
    candidates.sort((a,b)=>Number(b.real>0)-Number(a.real>0)||Number(b.places>0)-Number(a.places>0)||
        a.distance-b.distance||b.places-a.places||a.edge_id-b.edge_id);
    // Confirm representative ordinary walking journeys with the *actual*
    // search engine before picking the district preset. This is computation,
    // not a claim of a current field-verified journey.
    let best=candidates[0],sample=null;
    const tried=new Set();
    for(const c of candidates){
        if(!c.places||tried.has(c.group)||tried.size>=7)continue;tried.add(c.group);
        const [y,x]=c.coordinates;
        const targets=[...new Map(c.reachable.map(p=>[p.place.id,p.place])).values()].sort((a,b)=>
            Number(['destination','transit'].includes(b.kind)&&b.source!=='gtfs')-Number(['destination','transit'].includes(a.kind)&&a.source!=='gtfs')||
            metres([x,y],[a.lng,a.lat])-metres([x,y],[b.lng,b.lat])).slice(0,6);
        for(const target of targets){
            const command={type:'journey',input:{origin:c.coordinates,destination:target,profile:'everyday',needs:{...DEFAULT_NEEDS,max_slope_pct:20,budget_min:45},departure_at:'2026-12-01T04:00:00Z'},modes:['direct']};
            const scope=windowCitySnapshot(routingSnapshot,command);
            const plan=planJourney(scope.nodes,scope.edges,scope.walking,command.input,[],null,['direct']);
            if(plan.recommended&&plan.routes.direct.length_m>=80){best=c;sample={place_id:target.id,place_name:target.name,distance_m:Math.round(plan.routes.direct.length_m),departure_at:command.input.departure_at,budget_min:45,profile:'everyday',evidence:'computed map-only sample, not field-verified'};break;}
        }
        if(sample)break;
    }
    return {...anchor,local_paths:paths.length,connected_to_core:!!best&&best.group===core,
        ...(best?{start:{coordinates:best.coordinates,edge_id:best.edge_id,distance_m:Math.round(best.distance)},local_places:best.places,...(sample?{sample}: {})}: {})};
});
bundle.context.walking_details={paths:details.paths,facilities:details.facilities};
// Add a separate city-wide population context without inferring pedestrians.
bundle.context.demographics=prior.context.demographics;
bundle.context.demand=prior.context.demand;
bundle.context.landmarks=details.qids;
bundle.context.transit=transit;bundle.context.sources=sources;
const offset=200_000_000_000_000;
bundle.graph.nodes=bundle.graph.nodes.map(n=>({...n,id:offset+n.id}));
bundle.graph.edges=bundle.graph.edges.map(e=>({...e,from_node:e.from_node+offset,to_node:e.to_node+offset}));
const dataset=hash({nodes:bundle.graph.nodes,edges:bundle.graph.edges,assets:bundle.walking.assets});
bundle.graph.source.dataset_id=bundle.context.dataset_id=bundle.walking.dataset_id=dataset;
const {coverage,component,largest}=networkCoverage(bundle.graph.nodes,bundle.graph.edges,bundle.walking.assets);
bundle.context.coverage=coverage;
// A small, truthful cell coverage metric for viewing gaps, independent of
// route success or inspection status.
const grid=new SpatialGrid(.01);
for(const e of bundle.graph.edges)grid.add(e,geometryBounds(e.geometry));
const cells=[];
const [s,w,n,e]=PILOTS[area].bounds,step=.01;
for(let row=Math.floor(s/step);row<=Math.floor(n/step);row++)for(let col=Math.floor(w/step);col<=Math.floor(e/step);col++){
    const bounds=[row*step,col*step,(row+1)*step,(col+1)*step];const localEdges=grid.query(bounds);
    if(localEdges.length||pointInPilot([(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2],area))cells.push({id:row+'-'+col,bounds,paths:localEdges.length,core_paths:localEdges.filter(p=>component.get(p.from_node)===largest).length});
}
bundle.context.city_coverage={boundary_ref:'relation/2939672',archive_date:asOf,excluded_boundary_segments:initial-graph.edges.length,moved_vertex_groups:conflicts,cells};
validatePilotSnapshot(bundle,area);
await writeFile(dir+'bundle.json.gz',gzipSync(JSON.stringify(bundle),{level:9}));
console.log('City graph',coverage,'kilometres',Math.round(bundle.graph.edges.reduce((s,e)=>s+e.length_m,0)/1000),'GTFS stops',transit.stops.length,'boundary omissions',initial-graph.edges.length,'versioned vertices',conflicts);
console.table(bundle.context.neighbourhoods.map(n=>({neighbourhood:n.name,paths:n.local_paths,start:!!n.start,core:n.connected_to_core})));
