import type { PlanningCommand,PlanningSnapshot,SearchCommand } from './planning-dispatch.ts';
import { SpatialGrid,geometryBounds,type GeoBounds } from './spatial-grid.ts';
import { PROFILES,type PathEdge } from './routing.ts';
import { normaliseNeeds } from './journeys.ts';
import {questNeeds,normaliseQuest} from './sidequest.ts';
import type { WalkingAsset } from './walking.ts';

/** Index city geometry once per immutable edges array. Every cell contains a
 * reference to the complete original edge, not a synthetic boundary node. */
const indexes=new WeakMap<PathEdge[],SpatialGrid<PathEdge>>();
function index(edges:PathEdge[]){
    let grid=indexes.get(edges);if(grid)return grid;
    grid=new SpatialGrid<PathEdge>(.01);
    for(const edge of edges)if(edge.geometry.length>=2)grid.add(edge,geometryBounds(edge.geometry));
    indexes.set(edges,grid);return grid;
}
export function walkingSearchBounds(command:SearchCommand):GeoBounds{
    const input=command.input,needs=command.type==='sidequest'&&command.quest?questNeeds(input.needs,normaliseQuest(command.quest.filters)):normaliseNeeds(input.needs),speed=needs.speed_mps??PROFILES[input.profile].speed_mps;
    // The model never reduces travel time below distance / profile speed.
    // Include 200 m for entrance approach, GPS snap and numeric error; a square
    // is conservative (contains the entire attainable distance circle).
    const distanceLimit=command.type==='sidequest'&&command.quest?normaliseQuest(command.quest.filters).maxDistanceM:input.max_distance_m??0;
    const radius=Math.min(needs.budget_min*60*speed,distanceLimit||Infinity)+200;
    const [lat,lng]=input.origin,dy=radius/110000,dx=radius/(110000*Math.cos(lat*Math.PI/180));
    return [lat-dy,lng-dx,lat+dy,lng+dx];
}
/** Scope full-city searches geographically, not by neighbourhood identity.
 * Routes can cross any cells and district boundaries through real shared nodes.
 * All profile rules, current observations, hazard targets, roof/shade/time
 * costs and rest/entrance anchors remain intact. */
export function windowCitySnapshot(snapshot:PlanningSnapshot,command:PlanningCommand):PlanningSnapshot{
    if(command.type==='impact'||command.type==='optimize')return snapshot;
    const request=command.type==='departures'?command.plan:command;
    if(snapshot.walking.area_id!=='kuala-lumpur'&&request.type!=='sidequest')return snapshot;
    if(request.type==='indoor')return snapshot;
    // A community guide is a recorded sequence, not an ordinary search.
    if(request.type==='community'||!request.input.origin.every(Number.isFinite))return snapshot;
    const bounds=walkingSearchBounds(request),edges=index(snapshot.edges).query(bounds);
    if(edges.length>=snapshot.edges.length*.9)return snapshot;
    // Stable input order independent of which grid cell contains the edge.
    edges.sort((a,b)=>a.id-b.id);
    const edgeIds=new Set(edges.map(e=>e.id)),nodeIds=new Set(edges.flatMap(e=>[e.from_node,e.to_node]));
    const byId=new Map(snapshot.walking.assets.map(a=>[a.id,a]));
    const keep=new Map<string,WalkingAsset>();
    const add=(a:WalkingAsset|undefined)=>{if(!a||keep.has(a.id))return;keep.set(a.id,a);if(a.parent_id)add(byId.get(a.parent_id));};
    for(const a of snapshot.walking.assets)if(a.edge_id!==null&&edgeIds.has(a.edge_id))add(a);
    const selected=new Set<string>();
    if('destination' in request.input)selected.add(request.input.destination.id);
    if(request.input.start_asset_id)selected.add(request.input.start_asset_id);
    if('entrance_id' in request.input&&request.input.entrance_id)selected.add(request.input.entrance_id);
    for(const id of request.ids??[])selected.add(id);
    for(const stop of request.errands?.stops??[])if(stop.place_id)selected.add(stop.place_id);
    if(request.type==='sidequest')for(const b of request.quest?.buildings??[])if(b.asset_id){selected.add(b.asset_id);for(const p of b.points)if(p.asset_id)selected.add(p.asset_id);}
    for(const a of snapshot.walking.assets)if(selected.has(a.id)||(a.parent_id!==null&&selected.has(a.parent_id)))add(a);
    const assets=snapshot.walking.assets.filter(a=>keep.has(a.id));
    return {...snapshot,nodes:snapshot.nodes.filter(n=>nodeIds.has(n.id)),edges,
        walking:{...snapshot.walking,assets,verifications:snapshot.walking.verifications.filter(v=>v.target_type==='path'||v.target_type==='crossing'?edgeIds.has(Number(v.target_id)):keep.has(v.target_id))},
        hazards:snapshot.hazards.filter(h=>(h.edge_id!==null&&edgeIds.has(h.edge_id))||!!h.asset_id&&keep.has(h.asset_id))};
}
