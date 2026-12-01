import { buildGraph,nearestEdge } from '../lib/routing.ts';
import { enrichWorldEdges } from '../lib/pedestrian-world.ts';
import { withMappedDetails } from '../lib/pilot-walking-details.ts';
import { presetStartPoints } from '../lib/start-points.ts';
import { PILOTS } from '../lib/pilots.ts';
import { insidePack,packFeatureBounds,neighbourhoodDestinations } from '../lib/neighbourhood-pack.ts';
import { SpatialGrid,geometryBounds } from '../lib/spatial-grid.ts';
import { metres,projectPoint } from '../lib/walking-geometry.ts';

export function neighbourhoodBounds(area,centre,radiusM=1250){
    const [s,w,n,e]=PILOTS[area].bounds,[lat,lng]=centre;
    const dy=radiusM/110574,dx=radiusM/(111320*Math.cos(lat*Math.PI/180));
    return [Math.max(s,lat-dy),Math.max(w,lng-dx),Math.min(n,lat+dy),Math.min(e,lng+dx)];
}

export function packDefinitions(area,context){
    if(area==='kuala-lumpur')return (context.neighbourhoods??[]).map(n=>({id:'kl-city-'+n.id,area,name:'KL · '+n.name,
        bounds:neighbourhoodBounds(area,n.coordinates,1650),centre:n.coordinates,
        origin:n.start?{label:n.name+' walking start',coordinates:n.start.coordinates}:null,connected_to_core:n.connected_to_core}));
    const whole={id:area==='pasar-seni'?'central-kl':area,area,name:PILOTS[area].name,bounds:PILOTS[area].bounds,centre:context.origin.coordinates,origin:context.origin};
    const items=[whole];
    if(area==='pasar-seni'){
        items.push({id:'pasar-seni-core',area,name:'Pasar Seni & Masjid Jamek',bounds:neighbourhoodBounds(area,context.origin.coordinates,1050),centre:context.origin.coordinates,origin:context.origin,connected_to_core:true});
        for(const n of context.neighbourhoods??[])items.push({id:n.id,area,name:n.id==='bukit-bintang'?'Bukit Bintang & KLCC':n.name,
            bounds:neighbourhoodBounds(area,n.coordinates,n.id==='bukit-bintang'?1650:1250),centre:n.coordinates,
            origin:n.start?{label:`${n.name} walking start`,coordinates:n.start.coordinates}:null,connected_to_core:n.connected_to_core});
    }
    return items;
}

const preparedPacks=new WeakMap();
function preparePacks(bundle,world,basemap,gaps){
    let value=preparedPacks.get(bundle);if(value)return value;
    const {edges,walking}=withMappedDetails(enrichWorldEdges(bundle.graph.edges,world,bundle.graph.source.dataset_id),bundle.walking,bundle.context);
    const indexed=new SpatialGrid(.0125),featureIndex=new SpatialGrid(.0125),gapIndex=new SpatialGrid(.0125);
    for(const edge of edges)indexed.add(edge,geometryBounds(edge.geometry));
    for(const feature of basemap.features){const bounds=packFeatureBounds(feature);if(bounds)featureIndex.add(feature,bounds);}
    for(const feature of gaps.features){const bounds=packFeatureBounds(feature);if(bounds)gapIndex.add(feature,bounds);}
    value={edges,walking,indexed,featureIndex,gapIndex,original:presetStartPoints(bundle.context,walking.assets,buildGraph(bundle.graph.nodes,edges))};
    preparedPacks.set(bundle,value);return value;
}
/** Clip graph by complete real edges. No artificial connections or truncated
 * entrance anchors are created at the boundary. The full area's small solar
 * geometry is retained so tall buildings outside the clip can still cast shade. */
export function buildNeighbourhoodPack(definition,bundle,world,basemap,shade,gaps){
    const {bounds,area}=definition;
    const prepared=preparePacks(bundle,world,basemap,gaps),sourceWalking=prepared.walking;
    const edges=prepared.indexed.query(bounds).sort((a,b)=>a.id-b.id).filter(e=>e.pedestrian_access===true&&e.kind!=='street'&&!e.world?.restricted&&e.geometry.every(([x,y])=>insidePack([y,x],bounds)));
    const nodeIds=new Set(edges.flatMap(e=>[e.from_node,e.to_node]));
    const nodes=bundle.graph.nodes.filter(n=>nodeIds.has(n.id)&&insidePack([n.lat,n.lng],bounds));
    const keptNodes=new Set(nodes.map(n=>n.id)),complete=edges.filter(e=>keptNodes.has(e.from_node)&&keptNodes.has(e.to_node));
    const keptEdges=new Set(complete.map(e=>e.id));
    // Parent/place identity and valid entrance edge/fraction are preserved.
    const local=sourceWalking.assets.filter(a=>insidePack([a.lat,a.lng],bounds)&&(a.edge_id===null||keptEdges.has(a.edge_id)));
    const parentIds=new Set(local.map(a=>a.id));
    const assets=local.filter(a=>a.parent_id===null||parentIds.has(a.parent_id));
    const graph=buildGraph(nodes,complete),original=prepared.original;
    const starts=[];
    const add=start=>{
        if(!start||!insidePack(start.coordinates,bounds)||starts.some(s=>s.id===start.id||metres([s.coordinates[1],s.coordinates[0]],[start.coordinates[1],start.coordinates[0]])<4))return;
        const edge=start.asset_id?assets.find(a=>a.id===start.asset_id)?.edge_id:nearestEdge(graph,...start.coordinates)?.edge_id;
        if(edge===null||edge===undefined||!graph.edges.has(edge))return;
        if(!start.asset_id&&(nearestEdge(graph,...start.coordinates)?.distance_m??Infinity)>15)return;
        starts.push(start);
    };
    if(definition.origin)add({id:'neighbourhood-start',label:definition.origin.label,coordinates:definition.origin.coordinates});
    for(const s of original)add(s);
    // Offer a local start on an existing mapped path if no official preset is
    // available (e.g. sparse Pudu). This is not a new connecting segment.
    if(!starts.length&&complete.length){
        const origin=[definition.centre[1],definition.centre[0]];
        const best=complete.filter(e=>!e.has_steps&&(!e.world||e.world.levelGroups.includes('ground'))).map(e=>({edge:e,...projectPoint(e.geometry,origin)})).sort((a,b)=>a.distance-b.distance)[0];
        if(best&&best.distance<=600)add({id:'mapped-local-start',label:`Mapped path near ${definition.name}`,coordinates:[best.point[1],best.point[0]]});
    }
    const named=assets.filter(a=>a.kind==='entrance'&&a.edge_id!==null&&a.edge_fraction!==null&&graph.edges.has(a.edge_id)).sort((a,b)=>a.name.localeCompare(b.name));
    for(const a of named){
        if(starts.length>=25)break;
        add({id:`entry-${a.id}`,label:a.name,coordinates:[a.lat,a.lng],asset_id:a.id});
    }
    const sources=[...new Map([...(bundle.context.sources??[]).map(s=>({id:s.id,name:s.name,url:s.url,license:s.license,records:s.records,data_at:s.data_at??undefined,note:s.note})),...world.sources].map(s=>[s.id,s])).values()];
    const features=prepared.featureIndex.query(bounds);
    const buildings=features.filter(f=>f.properties.kind==='building');
    const places=neighbourhoodDestinations(assets);
    const gapCount=prepared.gapIndex.query(bounds).length;
    const localShade=features.filter(f=>f.properties.kind==='vegetation'&&f.properties.solarEligible).length;
    const info={id:definition.id,area,name:definition.name,bounds,network_date:bundle.graph.source.snapshot_at??null,dataset_id:bundle.graph.source.dataset_id,
        counts:{paths:complete.length,network_m:Math.round(complete.reduce((n,e)=>n+e.length_m,0)),places:places.length,features:features.length,buildings:buildings.length,
            qualified_heights:buildings.filter(f=>f.properties.heightSource&&f.properties.heightSource!=='approximate').length,canopy:localShade,survey_targets:gapCount},
        routing:starts.length>0&&places.length>0&&complete.length>0,...(definition.connected_to_core!==undefined?{connected_to_core:definition.connected_to_core}:{})};
    const usedNodes=new Set(complete.flatMap(e=>[e.from_node,e.to_node]));
    return {version:1,info,starts,features,sources,
        snapshot:{nodes:nodes.filter(n=>usedNodes.has(n.id)),edges:complete,walking:{...sourceWalking,assets,verifications:[],as_of:info.network_date??sourceWalking.as_of},hazards:[],shade}};
}
