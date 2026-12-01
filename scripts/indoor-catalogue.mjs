// Source-addressable public building directory. No generated shop boxes,
// guessed floor levels, or proximity-only indoor routes.
import {mapLevels,floorLabel,inFootprint,mappedPublic,mappedPlaceMetadata} from '../lib/discovery-data.ts';
import {SpatialGrid,geometryBounds} from '../lib/spatial-grid.ts';
import {representative} from '../lib/data/osm.ts';
import {metres,pointAt,projectPoint} from '../lib/walking-geometry.ts';
import {closedRing,relationGeometry,wayCoordinates} from './map-cartography.mjs';
const url=ref=>'https://www.openstreetmap.org/'+ref;
const name=t=>String(t['name:en']??t.name??t['name:ms']??'').trim().slice(0,160);
const refOf=e=>e.type+'/'+e.id;
const sourceOf=a=>a.source_ref.replace(/^https:\/\/www\.openstreetmap\.org\//,'');
const normalizeRef=r=>String(r??'').replace(/^way\/(way|relation)\/(\d+):\d+$/,'$1/$2');
const publicBuilding=t=>!['private','no'].includes(t.access)&&!['house','residential','apartments','detached','dormitory','garage','industrial','warehouse','roof','hotel'].includes(t.building)&&
    (t.shop==='mall'||['mall','retail','train_station','transportation','university','college','hospital','commercial','civic','public','library','supermarket','museum','education'].includes(t.building)||['marketplace','library','hospital','university','arts_centre','community_centre','bus_station'].includes(t.amenity)||t.railway==='station'||t.public_transport==='station');
const rings=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
const priority=b=>b.mall?0:b.station?1:2;
function rawGeometry(e,ways){
    if(e.type==='node'&&Number.isFinite(e.lat)&&Number.isFinite(e.lon))return {type:'Point',coordinates:[e.lon,e.lat]};
    if(e.type==='relation')return relationGeometry(e,ways);
    const line=wayCoordinates(e);if(!line.length)return null;
    return closedRing(line)&&(e.tags?.indoor&&e.tags.indoor!=='wall'||e.tags?.area==='yes'||e.tags?.shop||e.tags?.building)
        ?{type:'Polygon',coordinates:[line]}:{type:'LineString',coordinates:line};
}
const geometryCoords=g=>g.type==='Point'?[g.coordinates]:g.type==='LineString'?g.coordinates:g.type==='Polygon'?g.coordinates.flat():g.coordinates.flat(2);
function geometryInside(g,b){return geometryCoords(g).some(p=>inFootprint(p,b.footprint));}
const inside=(p,b)=>inFootprint([p[1],p[0]],b.footprint);
const knownFloor=(e)=>mapLevels(e.tags?.level??e.tags?.repeat_on);
const connectorKind=t=>t.highway==='elevator'?'lift':t.highway==='steps'?(t.conveying&&t.conveying!=='no'?'escalator':'stairs'):t.ramp==='yes'||t['ramp:wheelchair']==='yes'?'ramp':'corridor';
function featureKind(t){
    if(t.highway==='elevator'||t.room==='elevator')return 'lift';
    if(t.highway==='steps')return connectorKind(t);
    if(t.entrance&&t.entrance!=='no')return 'entry';
    if(t.door||t.indoor==='door')return 'door';
    if(t.amenity==='toilets')return 'toilet';if(t.amenity==='bench')return 'seat';if(t.amenity==='drinking_water')return 'water';
    if(t.shop||['restaurant','fast_food','cafe','food_court'].includes(t.amenity))return 'unit';
    if(t.indoor==='room')return 'room';
    if(t.indoor==='area'||t.indoor==='corridor'||t.highway==='corridor')return 'corridor';
    if(t.indoor==='wall')return 'other';
    if(t.indoor==='level')return 'room';
    if(t.highway&&t.level)return connectorKind(t);
    return null;
}
// Each link retains the actual existing edge ID. An explicit multilevel
// connector is eligible only if both end levels are unambiguous from
// neighbouring single-floor edges sharing the actual graph node.
export function floorLinks(edges,byRef){
    const at=new Map(),single=[],multi=[];
    for(const e of edges){
        const raw=byRef.get('way/'+e.osm_way_id),t=raw?.tags??{},floors=knownFloor(raw??{});
        if(!raw||!mappedPublic(t)||!e.pedestrian_access||e.kind==='street'||!floors.length)continue;
        const kind=connectorKind(t);
        if(floors.length===1){
            if(kind==='lift'||kind==='escalator'&&t.conveying==='reversible')continue;
            single.push({edge_id:e.id,from_floor:floors[0],to_floor:floors[0],kind,source_ref:url(refOf(raw))});
            for(const node of [e.from_node,e.to_node]){if(!at.has(node))at.set(node,new Set());at.get(node).add(floors[0]);}
        }else if(['stairs','escalator','lift','ramp'].includes(kind)&&t.conveying!=='reversible')multi.push({e,kind,floors,raw});
    }
    for(const {e,kind,floors,raw} of multi){
        const a=[...(at.get(e.from_node)??[])].filter(n=>floors.includes(n)),z=[...(at.get(e.to_node)??[])].filter(n=>floors.includes(n));
        if(a.length!==1||z.length!==1||a[0]===z[0])continue;
        // No jump to unspecified intermediate floors.
        single.push({edge_id:e.id,from_floor:a[0],to_floor:z[0],kind,source_ref:url(refOf(raw))});
    }
    return single;
}
export function buildDiscoveryCatalogue({area,bundle,elements,features,dataDate}){
    const assets=bundle?.walking.assets??[],edges=bundle?.graph.edges??[];
    const refs=new Map([...elements.values()].map(e=>[refOf(e),e]));
    const ways=new Map([...refs.values()].filter(e=>e.type==='way').map(e=>[e.id,e]));
    const sourceDate=e=>e?.sourceDate??(area==='kuala-lumpur'?undefined:dataDate??undefined);
    const bySource=new Map();for(const a of assets){if(!bySource.has(sourceOf(a)))bySource.set(sourceOf(a),[]);bySource.get(sourceOf(a)).push(a);}
    const buildings=new Map(),grid=new SpatialGrid(.0025);
    for(const f of features){
        if(f.properties.kind!=='building'||f.properties.part||f.properties.use==='canopy')continue;
        const ref=normalizeRef(f.properties.osmRef),raw=refs.get(ref),t=raw?.tags??{};
        if(!raw||!publicBuilding(t))continue;
        const polys=rings(f.geometry);if(!polys.length)continue;
        const buildingName=name(t)||f.properties.name;
        if(!buildingName)continue;
        const matched=(bySource.get(ref)??[]).find(a=>a.kind==='destination'||a.kind==='transit');
        const b=buildings.get(ref)??{id:ref,name:buildingName==='Pasar Seni'&&t.shop==='mall'?'Central Market':buildingName,asset_id:matched?.id,
            centre:matched?[matched.lat,matched.lng]:representative(raw)??[0,0],footprint:[],source_ref:url(ref),source_date:sourceDate(raw),
            mall:t.shop==='mall'||t.building==='mall',station:t.building==='train_station'||t.public_transport==='station',floors:[],points:[],features:[],links:[],joins:[],interior_edges:[]};
        b.footprint.push(...polys);buildings.set(ref,b);
    }
    for(const b of buildings.values()){
        b.bounds=geometryBounds(b.footprint.flat(2));if(!b.centre.every(Number.isFinite)||b.centre[0]===0)b.centre=[(b.bounds[0]+b.bounds[2])/2,(b.bounds[1]+b.bounds[3])/2];
        grid.add(b,b.bounds);
    }
    const owner=(p)=>grid.query([p[0],p[1],p[0],p[1]]).filter(b=>inside(p,b)).sort((a,b)=>priority(a)-priority(b)||areaSize(a)-areaSize(b))[0];
    const areaSize=b=>(b.bounds[2]-b.bounds[0])*(b.bounds[3]-b.bounds[1]);
    const metadata={};
    for(const a of assets){
        if(a.kind!=='destination'&&a.kind!=='transit'&&a.kind!=='toilet'&&a.kind!=='rest'&&a.kind!=='water')continue;
        const raw=refs.get(sourceOf(a)),t=raw?.tags??{};
        const m=mappedPlaceMetadata(t,a.source_ref,sourceDate(raw));
        const b=owner([a.lat,a.lng]),isBuilding=buildings.has(sourceOf(a))||b?.asset_id===a.id;
        if(b&&!isBuilding&&(m.levels?.length||m.setting==='indoor'||b.mall&&['food','shopping'].includes(a.category))){
            m.building_id=b.id;m.building_name=b.name;m.setting='indoor';m.indoor_required=true;
            const point={id:'place:'+a.id,kind:'place',name:a.name,floor:m.levels?.length===1?m.levels[0]:null,floor_label:m.floor_label,unit:m.unit,coordinates:[a.lat,a.lng],asset_id:a.id,source_ref:a.source_ref,source_date:m.source_date,hours:t.opening_hours};
            b.points.push(point);
        }else if(!isBuilding&&(m.setting==='indoor'||m.levels?.some(l=>l!==0))){m.indoor_required=true;}
        metadata[a.id]=m;
    }
    // Match real source geometry to the existing route graph, using the
    // original vertex identity AND the original position, never proximity.
    const byEdge=new Map(edges.map(e=>[e.id,e])),nodeIncident=new Map();
    for(const e of edges){
        for(const n of [e.from_node,e.to_node]){if(!nodeIncident.has(n))nodeIncident.set(n,[]);nodeIncident.get(n).push(e);}
    }
    const links=floorLinks(edges,refs);
    for(const e of edges){
        const p=pointAt(e.geometry,.5),c=[p[1],p[0]];
        for(const b of grid.query([c[0],c[1],c[0],c[1]])){
            // Exclude unknown-level paths that lie inside target building.
            if(inside(c,b))b.interior_edges.push(e.id);
        }
    }
    for(const l of links){
        const e=byEdge.get(l.edge_id),p=pointAt(e.geometry,.5);
        const bounds=geometryBounds(e.geometry);
        for(const b of grid.query(bounds)){
            if(!e.geometry.some(q=>inFootprint(q,b.footprint))&&!inFootprint(p,b.footprint))continue;
            // Require the path to run in/through the mapped venue outline;
            // paths that merely pass next to it do not become indoor links.
            if(!inFootprint(p,b.footprint)&&!e.geometry.every(q=>inFootprint(q,b.footprint)))continue;
            b.links.push(l);
        }
    }
    for(const e of refs.values()){
        const t=e.tags??{};const k=featureKind(t);if(!k||!knownFloor(e).length&&!['entry','door','lift'].includes(k))continue;
        const g=rawGeometry(e,ways);if(!g)continue;
        const p=representative(e);if(!p)continue;
        for(const b of grid.query(geometryBounds(geometryCoords(g)))){
            if(!geometryInside(g,b)&&!(g.type==='Point'&&metres([p[1],p[0]],[b.centre[1],b.centre[0]])<1))continue;
            if(k==='unit'&&!t.level&&!t['level:ref'])continue;
            // Only public-facing spatial features. Show public point hazards as
            // unknown, never expose private rooms or access-controlled passages.
            if(!mappedPublic(t))continue;
            const floors=knownFloor(e);
            b.features.push({id:refOf(e),kind:k,...(name(t)?{name:name(t)}:{}),floors,geometry:g,source_ref:url(refOf(e)),source_date:sourceDate(e),...(!mappedPublic(t)?{restricted:true}:{})});
            if(g.type==='Point'&&['entry','door','lift','toilet','seat','water'].includes(k)){
                b.points.push({id:refOf(e),kind:k,name:name(t)||({entry:'Mapped entrance',door:'Mapped door',lift:'Mapped lift',toilet:'Mapped toilet',seat:'Mapped seat',water:'Drinking water'}[k]),floor:floors.length===1?floors[0]:null,coordinates:p,source_ref:url(refOf(e)),source_date:sourceDate(e),hours:t.opening_hours,step_free:t.wheelchair==='yes'?true:t.wheelchair==='no'?false:undefined});
            }
        }
    }
    // Link the exact original door/POI node to a same-level path vertex.
    // The OSM raw node must appear in that way; coordinates alone cannot link.
    const nodeRaw=new Map([...refs.values()].filter(e=>e.type==='node').map(e=>[e.id,e]));
    for(const b of buildings.values()){
        const lookup=new Map(b.links.map(l=>[l.edge_id,l])),entryKeys=new Set();
        const anchorForNode=(raw,floor)=>{
            const candidates=[];
            for(const l of b.links){
                if(l.from_floor!==floor||l.to_floor!==floor)continue;
                const e=byEdge.get(l.edge_id),w=ways.get(Number(e.osm_way_id));
                if(!w?.nodes?.includes(raw.id))continue;
                const projection=projectPoint(e.geometry,[raw.lon,raw.lat]);
                if(projection.distance<=.4&&e.geometry.some(q=>metres(q,[raw.lon,raw.lat])<=.4))candidates.push({edge_id:e.id,fraction:projection.fraction});
            }
            return candidates[0];
        };
        for(const point of b.points){
            const raw=refs.get(point.source_ref.replace(/^https:\/\/www\.openstreetmap\.org\//,''));
            if(!raw||!mappedPublic(raw.tags??{}))continue;
            if(point.kind==='place'){
                // Door must be explicitly part of the destination polygon,
                // on its recorded floor, and a vertex of a routable corridor.
                if(point.floor===null)continue;
                const candidates=raw.type==='node'?[raw]:(raw.nodes??[]).map(id=>nodeRaw.get(id)).filter(n=>n&&(n.tags?.door||n.tags?.entrance)&&mappedPublic(n.tags??{}));
                for(const door of candidates){
                    const floors=knownFloor(door);
                    if(floors.length&&(!floors.includes(point.floor)||floors.length!==1))continue;
                    const anchor=anchorForNode(door,point.floor);
                    if(anchor&&(door.tags?.door||door.tags?.entrance)){
                        point.anchor=anchor;point.coordinates=[door.lat,door.lon];point.door_ref=url(refOf(door));
                        if(point.asset_id)metadata[point.asset_id].anchor_id=point.id;break;
                    }
                }
            }else if(raw.type==='node'){
                let floors=point.floor===null?[]:[point.floor];
                if(!floors.length&&(point.kind==='entry'||point.kind==='door')){
                    // A unique explicit incident floor is evidence for the door's
                    // map level; we do not guess from height or layer number.
                    floors=[...new Set(b.links.flatMap(l=>{
                        const e=byEdge.get(l.edge_id),w=ways.get(Number(e.osm_way_id));return l.from_floor===l.to_floor&&w?.nodes?.includes(raw.id)?[l.from_floor]:[];
                    }))];
                }
                if(floors.length!==1)continue;point.floor=floors[0];point.anchor=anchorForNode(raw,point.floor);
                if(!point.anchor)continue;
                const edge=byEdge.get(point.anchor.edge_id);
                const node=point.anchor.fraction<.000001?edge.from_node:point.anchor.fraction>.999999?edge.to_node:null;
                if(node===null||point.kind!=='entry')continue;
                const outdoor=(nodeIncident.get(node)??[]).find(e=>{
                    if(lookup.has(e.id)||b.interior_edges.includes(e.id))return false;
                    const w=ways.get(Number(e.osm_way_id)),t=w?.tags??{},ls=knownFloor(w??{});
                    return w?.nodes?.includes(raw.id)&&mappedPublic(t)&&(!ls.length&&point.floor===0&&!t.indoor&&!t.bridge&&!t.tunnel||ls.length===1&&ls[0]===point.floor&&!t.indoor)&&!e.has_steps;
                });
                if(outdoor){
                    const fraction=outdoor.from_node===node?0:1;point.outside_anchor={edge_id:outdoor.id,fraction};
                    const key=node+':'+point.floor;if(!entryKeys.has(key)){entryKeys.add(key);b.joins.push({node_id:node,floor:point.floor});}
                }
            }
        }
        // Add actual selectable corridor endpoints as honest manual map
        // anchors. They are not described as a door or a full floor plan.
        const keys=new Map();
        for(const l of b.links){
            const e=byEdge.get(l.edge_id);
            for(const [node,floor,fraction,coord] of [[e.from_node,l.from_floor,0,e.geometry[0]],[e.to_node,l.to_floor,1,e.geometry.at(-1)]]){
                if(l.kind!=='corridor')continue;
                const key=node+':'+floor;if(keys.has(key))continue;keys.set(key,1);
                if(b.points.some(p=>p.floor===floor&&p.anchor&&metres([p.coordinates[1],p.coordinates[0]],coord)<.5))continue;
                b.points.push({id:'checkpoint:'+node+':'+floor,kind:'checkpoint',name:'Mapped passage · '+floorLabel(floor)+' · '+keys.size,floor,coordinates:[coord[1],coord[0]],source_ref:l.source_ref,anchor:{edge_id:e.id,fraction}});
            }
        }
        // A building without known geometry is not labelled as a full map.
        const allFloors=[...new Set([...b.points.flatMap(p=>p.floor===null?[]:[p.floor]),...b.features.flatMap(f=>f.floors),...b.links.flatMap(l=>[l.from_floor,l.to_floor])])].sort((a,b)=>a-b);
        b.floors=allFloors.map(level=>({level,label:b.points.find(p=>p.floor===level&&p.floor_label)?.floor_label??floorLabel(level),
            places:b.points.filter(p=>p.kind==='place'&&p.floor===level).length,features:b.features.filter(f=>f.floors.includes(level)).length}));
        // dedupe visual copies of graph paths, prefer original surveyed geometry.
        b.interior_edges=[...new Set(b.interior_edges)];delete b.mall;delete b.station;
    }
    const retained=[...buildings.values()].filter(b=>b.points.length||b.features.length||b.links.length||/Central Market|Pasar Seni|KL Sentral|Nu Sentral|Pavilion|Suria KLCC/i.test(b.name)).sort((a,b)=>b.links.length-a.links.length||b.points.length-a.points.length||a.name.localeCompare(b.name));
    const uniquePoints=retained.flatMap(b=>b.points.filter(p=>p.kind==='place'));
    return {version:1,area,dataset_id:bundle?.context.dataset_id??'elmina-original',places:metadata,buildings:retained,attribution:'© OpenStreetMap contributors · ODbL 1.0. Building outlines and tagged points are mapped evidence, not surveyed floor plans.',
        counts:{places:Object.keys(metadata).length,cuisine:Object.values(metadata).filter(m=>m.cuisines?.length).length,hours:assets.filter(a=>a.kind==='destination'&&a.properties.opening_hours).length,
            diet:Object.values(metadata).filter(m=>Object.keys(m.diets??{}).length).length,buildings:retained.length,floor_places:uniquePoints.filter(p=>p.floor!==null).length,unit_places:uniquePoints.filter(p=>p.unit).length,
            floor_features:retained.reduce((s,b)=>s+b.features.length,0),links:retained.reduce((s,b)=>s+b.links.length,0),
            transitions:retained.reduce((s,b)=>s+b.links.filter(l=>l.from_floor!==l.to_floor).length,0),exact_doors:uniquePoints.filter(p=>p.anchor).length,outdoor_joins:retained.reduce((s,b)=>s+b.joins.length,0)}};
}
