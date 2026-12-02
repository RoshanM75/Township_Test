import { planJourney } from './journeys.ts';
import { requiresStepFreeProfile,type Mode,type PathNode,type PathEdge } from './routing.ts';
import { metres,pointAt } from './walking-geometry.ts';
import { assetFacts } from './route-conditions.ts';
import { evidenceFor,isConfirmed } from './verification.ts';
import type { PlanningSnapshot } from './planning-dispatch.ts';
import type { IndoorBuilding,IndoorPoint,IndoorLink,Coordinate } from './discovery-data.ts';
import type { PlanningInput,WalkingAsset,JourneyRoute,JourneyStep } from './walking.ts';
import type { SolarModel } from './solar-shade.ts';

export interface IndoorRequest {building:IndoorBuilding;start:'outside'|string;target:string;dataset_id:string;}
export interface FloorStep extends JourneyStep {from_floor:number|null;to_floor:number|null;connector?:IndoorLink['kind'];}
export interface IndoorResult {route:JourneyRoute|null;steps:FloorStep[];reason:string;target:IndoorPoint|null;outside:boolean;}
type Base=Omit<PlanningInput,'destination'|'entrance_id'>;

const samePoint=(a:Coordinate,b:Coordinate)=>metres([a[1],a[0]],[b[1],b[0]])<=.7;
const fail=(target:IndoorPoint|null,outside:boolean,reason:string):IndoorResult=>({route:null,steps:[],reason,target,outside});

/** Build a floor-keyed graph over original eligible edges. Every floor node is
 * local to a source node AND level. Equal lat/lng or overlapping footprints
 * never make a connection. Only source-qualified public joins share a node
 * with the outdoor graph. All original edge IDs and evidence remain intact. */
export function indoorNetwork(snapshot:PlanningSnapshot,building:IndoorBuilding,includeOutside:boolean,input:Base) {
    const baseNodes=new Map(snapshot.nodes.map(n=>[n.id,n])),links=new Map(building.links.map(l=>[l.edge_id,l]));
    const interior=new Set(building.interior_edges),joinLevels=new Map<number,Set<number>>();
    for(const j of building.joins){const set=joinLevels.get(j.node_id)??new Set<number>();set.add(j.floor);joinLevels.set(j.node_id,set);}
    const join=new Set(building.joins.filter(j=>joinLevels.get(j.node_id)?.size===1).map(j=>j.node_id+':'+j.floor));
    const nodes=new Map<number,PathNode>(),edges:PathEdge[]=[],outsideIds=new Set<number>(),mapped=new Map<string,number>();
    let next=snapshot.nodes.reduce((n,p)=>Math.min(n,p.id-1),-1);
    const add=(node:number,level:number|null)=>{
        const raw=baseNodes.get(node);if(!raw)return null;
        if(level===null||includeOutside&&join.has(node+':'+level)){nodes.set(node,raw);return node;}
        const key=node+':'+level;let id=mapped.get(key);if(id===undefined){id=next--;mapped.set(key,id);nodes.set(id,{...raw,id});}return id;
    };
    const stepFree=input.needs.step_free||requiresStepFreeProfile(input.profile);
    for(const e of snapshot.edges){
        if(e.pedestrian_access===false||e.kind==='street')continue;
        const l=links.get(e.id);
        if(l){
            if(l.source_ref!=='https://www.openstreetmap.org/way/'+e.osm_way_id||!Number.isFinite(l.from_floor)||!Number.isFinite(l.to_floor))continue;
            if(l.from_floor!==l.to_floor&&!['stairs','escalator','ramp','lift'].includes(l.kind))continue;
            if(stepFree&&(l.kind==='stairs'||l.kind==='escalator'||e.has_steps))continue;
            if(l.kind==='lift'){
                // An elevator icon or floor tag is not proof of a working
                // lift. Require a current connection and availability check.
                const facts=evidenceFor(snapshot.walking.verifications,'path',e.id,input.departure_at);
                if(!isConfirmed(facts,'level_connection_checked')||facts.level_connection_checked.value!==true||
                    !isConfirmed(facts,'path_open')||facts.path_open.value!==true||
                    snapshot.hazards.some(h=>h.edge_id===e.id&&h.status!=='fixed'&&h.kind==='lift_out'))continue;
            }
            if(l.kind==='ramp'&&l.from_floor!==l.to_floor&&stepFree&&(!Number.isFinite(e.slope_pct)||Math.abs(e.slope_pct!)>input.needs.max_slope_pct))continue;
            const a=add(e.from_node,l.from_floor),b=add(e.to_node,l.to_floor);if(a===null||b===null)continue;
            edges.push({...e,from_node:a,to_node:b,has_steps:e.has_steps||l.kind==='stairs'||l.kind==='escalator',
                world:{...e.world,source:'osm',structure:'indoor',levels:l.from_floor===l.to_floor?[l.from_floor]:[l.from_floor,l.to_floor],
                    levelGroups:[...new Set([l.from_floor,l.to_floor].map(f=>f===0?'ground' as const:f<0?'below' as const:'above' as const))],
                    restricted:e.world?.restricted??false,connector:l.kind==='escalator'?'stairs':l.kind==='corridor'?e.world?.connector:l.kind}});
        }else if(includeOutside&&!interior.has(e.id)&&e.world?.structure!=='indoor'&&
            (!e.world?.levels.length||e.world.levels.every(f=>f===0)||building.joins.some(j=>e.world?.levels.includes(j.floor)&&(e.from_node===j.node_id||e.to_node===j.node_id)))){
            // Do not use an unidentified floor as a shortcut into the building.
            const a=add(e.from_node,null),b=add(e.to_node,null);if(a===null||b===null)continue;
            edges.push({...e,from_node:a,to_node:b});outsideIds.add(e.id);
        }
    }
    return {nodes:[...nodes.values()],edges,outsideIds,links};
}

function anchoredAsset(point:IndoorPoint,building:IndoorBuilding,snapshot:PlanningSnapshot,edgeMap:Map<number,PathEdge>):WalkingAsset|null {
    const anchor=point.anchor,edge=anchor&&edgeMap.get(anchor.edge_id);
    if(!anchor||!edge||point.floor===null||!Number.isFinite(anchor.fraction)||anchor.fraction<0||anchor.fraction>1)return null;
    const link=building.links.find(l=>l.edge_id===anchor.edge_id);
    if(!link||link.from_floor!==link.to_floor&&((anchor.fraction<.000001?link.from_floor:anchor.fraction>.999999?link.to_floor:null)!==point.floor)||
        link.from_floor===link.to_floor&&link.from_floor!==point.floor)return null;
    const [lng,lat]=pointAt(edge.geometry,anchor.fraction);
    if(!samePoint(point.coordinates,[lat,lng]))return null;
    // Reuse actual evidence only for an entry already attached at THIS point.
    const existing=snapshot.walking.assets.find(a=>a.kind==='entrance'&&(a.source_ref===point.source_ref||a.source_ref===point.door_ref)&&a.edge_id===anchor.edge_id&&
        a.edge_fraction!==null&&a.connection_distance_m!==null&&a.connection_distance_m<=.7&&samePoint([a.lat,a.lng],point.coordinates));
    return {id:existing?.id??'indoor:'+building.id+':'+point.id,external_id:null,parent_id:null,kind:'entrance',category:'other',name:point.name,
        lat:point.coordinates[0],lng:point.coordinates[1],source:'osm',source_ref:point.door_ref??point.source_ref,
        properties:{...existing?.properties,connection_model:'mapped_entrance',osm_level:String(point.floor),...(point.hours?{opening_hours:point.hours}:{}),
            ...(point.step_free===undefined?{}:{step_free:point.step_free})},
        edge_id:anchor.edge_id,edge_fraction:anchor.fraction,connection_distance_m:0,anchor_lat:lat,anchor_lng:lng};
}
export function planIndoorJourney(snapshot:PlanningSnapshot,input:Base,request:IndoorRequest,solar?:SolarModel):IndoorResult {
    const b=request.building,target=b.points.find(p=>p.id===request.target)??null,outside=request.start==='outside';
    if(snapshot.walking.dataset_id!==request.dataset_id)return fail(target,outside,'The indoor map and walking graph have different source versions. Refresh the map.');
    if(!target?.anchor)return fail(target,outside,'The exact door or corridor connection is not mapped. Use the floor directory or route to the building entrance.');
    const start=outside?null:b.points.find(p=>p.id===request.start);
    if(!outside&&!start?.anchor)return fail(target,false,'Select a mapped entrance or passage on your current floor.');
    if(start?.id===target.id)return fail(target,false,'Choose a different arrival point.');
    if(outside&&!b.joins.length)return fail(target,true,'The outdoor-to-indoor connection is not mapped. Choose your position inside the building, or route to its entrance separately.');
    const network=indoorNetwork(snapshot,b,outside,input),edgeMap=new Map(network.edges.map(e=>[e.id,e]));
    const end=anchoredAsset(target,b,snapshot,edgeMap),begin=start&&anchoredAsset(start,b,snapshot,edgeMap);
    if(!end||start&&!begin)return fail(target,outside,'The selected floor connection is incomplete or conflicts with your walking requirements.');
    const actual=target.asset_id?snapshot.walking.assets.find(a=>a.id===target.asset_id):undefined;
    if(actual?.properties.discovery_indoor_required===true&&actual.properties.discovery_anchor!==target.id)return fail(target,outside,'The floor or entrance has changed. Its connection needs a fresh check.');
    if(actual&&assetFacts(actual,snapshot.walking,input.departure_at).values.available===false)return fail(target,outside,'This place is recorded as unavailable.');
    // The regular planner carries continuous rest requirements and checks
    // throughout the joined graph. Only exact floor anchors can be stops.
    const extras:WalkingAsset[]=[],assets=snapshot.walking.assets.filter(a=>a.edge_id===null||network.outsideIds.has(a.edge_id));
    if(begin)extras.push(begin);
    if(actual&&(actual.kind==='destination'||actual.kind==='transit')){
        end.parent_id=actual.id;extras.push({...actual,edge_id:null,edge_fraction:null},end);
    }else extras.push(end);
    // Only seats with an explicit matching level and an exact graph anchor
    // may satisfy rest requirements indoors.
    for(const p of b.points.filter(p=>p.kind==='seat'&&p.asset_id&&p.anchor)){
        const a=snapshot.walking.assets.find(a=>a.id===p.asset_id&&a.kind==='rest'),anchor=anchoredAsset(p,b,snapshot,edgeMap);
        if(a&&anchor&&a.edge_id===anchor.edge_id&&a.connection_distance_m!==null&&a.connection_distance_m<.7&&samePoint([a.lat,a.lng],p.coordinates))extras.push({...a,edge_fraction:anchor.edge_fraction});
    }
    const data={...snapshot.walking,assets:[...new Map([...assets,...extras].map(a=>[a.id,a])).values()]};
    const destination=actual&&(actual.kind==='destination'||actual.kind==='transit')?extras.find(a=>a.id===actual.id)!:end;
    const modes:Mode[]=input.needs.comfort?.includes('shelter')?['direct','sheltered']:input.needs.comfort?.includes('shade')?['direct','coolest']:['direct'];
    const routeInput:PlanningInput={...input,destination,entrance_id:end.id,indoor_exact:true,...(begin?{origin:[begin.lat,begin.lng],start_asset_id:begin.id}:{start_edge_ids:[...network.outsideIds]})};
    const plan=planJourney(network.nodes,network.edges,data,routeInput,snapshot.hazards,null,modes,solar);
    const route=plan.recommended?plan.routes[plan.recommended]:null;
    if(!route)return fail(target,outside,plan.reasons[0]??'No connected route meets the selected needs and time.');
    // In particular, never display an end-to-end route which used an outdoor
    // connection approximation as its final indoor leg.
    const steps=(route.steps??[]).map<FloorStep>(step=>{
        const l=step.edge_id===undefined?undefined:network.links.get(step.edge_id);
        if(!l)return {...step,from_floor:null,to_floor:null};
        const e=edgeMap.get(l.edge_id)!;
        const a=e.geometry[0],z=e.geometry.at(-1)!,first=step.coordinates[0],forward=metres([first[1],first[0]],a)<=metres([first[1],first[0]],z);
        return {...step,from_floor:forward?l.from_floor:l.to_floor,to_floor:forward?l.to_floor:l.from_floor,connector:l.kind};
    });
    return {route,steps,reason:'',target,outside};
}
