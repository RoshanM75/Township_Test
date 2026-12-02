import type { PlanningSnapshot } from './planning-dispatch.ts';
import type { PilotId } from './pilots.ts';
import type { DetailFeature } from './map-detail.ts';
import type { StartPoint } from './start-points.ts';
import type { WorldSource } from './pedestrian-world.ts';
import type { HazardKind, HazardReport } from './routing.ts';
import type { WalkingAsset } from './walking.ts';

export type NeighbourhoodBounds = [south: number, west: number, north: number, east: number];
export interface NeighbourhoodInfo {
    id: string;
    name: string;
    area: PilotId;
    bounds: NeighbourhoodBounds;
    network_date: string | null;
    dataset_id: string;
    counts: { paths: number; network_m: number; places: number; buildings: number; features: number; qualified_heights: number; canopy: number; survey_targets: number };
    routing: boolean;
    connected_to_core?: boolean;
}
export interface NeighbourhoodEntry extends NeighbourhoodInfo {
    file: string;
    sha256: string;
    bytes: number;
}
export interface NeighbourhoodPack {
    version: 1;
    info: NeighbourhoodInfo;
    snapshot: PlanningSnapshot;
    starts: StartPoint[];
    features: DetailFeature[];
    sources: WorldSource[];
}
export interface NeighbourhoodCatalogue { version: 1; entries: NeighbourhoodEntry[] }

export function insidePack([lat,lng]: [number,number], [s,w,n,e]: NeighbourhoodBounds){return lat>=s&&lat<=n&&lng>=w&&lng<=e;}
export function packFeatureBounds(feature: DetailFeature): NeighbourhoodBounds|null {
    const g=feature.geometry;
    if(!g||g.type==='GeometryCollection')return null;
    let s=Infinity,w=Infinity,n=-Infinity,e=-Infinity;
    function visit(points:unknown){
        if(!Array.isArray(points))return;
        if(typeof points[0]==='number'&&typeof points[1]==='number'){
            const [x,y]=points;if(Number.isFinite(x)&&Number.isFinite(y)){w=Math.min(w,x);e=Math.max(e,x);s=Math.min(s,y);n=Math.max(n,y);}return;
        }
        for(const child of points)visit(child);
    }
    visit(g.coordinates);return Number.isFinite(s)?[s,w,n,e]:null;
}
export function boundsIntersect(a:NeighbourhoodBounds,b:NeighbourhoodBounds){return a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];}

export function isNeighbourhoodEntry(value:unknown):value is NeighbourhoodEntry {
    if(!value||typeof value!=='object')return false;
    const e=value as NeighbourhoodEntry;
    return typeof e.id==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(e.id)&&['kuala-lumpur','pasar-seni','um-campus','elmina'].includes(e.area)
        &&typeof e.name==='string'&&typeof e.dataset_id==='string'&&e.dataset_id.length>0
        &&Array.isArray(e.bounds)&&e.bounds.length===4&&e.bounds.every(Number.isFinite)&&e.bounds[0]<e.bounds[2]&&e.bounds[1]<e.bounds[3]
        &&typeof e.sha256==='string'&&/^[a-f0-9]{64}$/.test(e.sha256)&&e.file===`${e.id}-${e.sha256.slice(0,16)}.json`
        &&Number.isSafeInteger(e.bytes)&&e.bytes>0&&e.bytes<=64*1024*1024&&!!e.counts&&typeof e.routing==='boolean'
        &&['paths','network_m','places','buildings','features','qualified_heights','canopy','survey_targets'].every(key=>Number.isSafeInteger(e.counts[key as keyof typeof e.counts])&&e.counts[key as keyof typeof e.counts]>=0);
}
/** The pack is a public snapshot, never an authority for current field checks.
 * Refuse mismatched identity or broken graph references before enabling search. */
export function validateNeighbourhoodPack(value:unknown,entry:NeighbourhoodEntry):value is NeighbourhoodPack {
    if(!value||typeof value!=='object')return false;
    const p=value as NeighbourhoodPack,s=p.snapshot;
    if(p.version!==1||p.info?.id!==entry.id||p.info.area!==entry.area||p.info.dataset_id!==entry.dataset_id||JSON.stringify(p.info.bounds)!==JSON.stringify(entry.bounds)||p.info.network_date!==entry.network_date
        ||!s||!s.walking||s.walking.area_id!==entry.area||s.walking.dataset_id!==entry.dataset_id||!Array.isArray(s.walking.verifications)||s.walking.verifications.length!==0||!Array.isArray(s.hazards)||s.hazards.length!==0
        ||s.weather||!Array.isArray(s.nodes)||!Array.isArray(s.edges)||!Array.isArray(s.walking.assets)||!Array.isArray(p.features)||!Array.isArray(p.starts)||!Array.isArray(p.sources))return false;
    if(p.features.length!==entry.counts.features||s.edges.length!==entry.counts.paths)return false;
    const nodes=new Set(s.nodes.map(n=>n.id)),edges=new Set(s.edges.map(e=>e.id)),assets=new Set(s.walking.assets.map(a=>a.id));
    if(nodes.size!==s.nodes.length||edges.size!==s.edges.length||assets.size!==s.walking.assets.length)return false;
    return s.nodes.every(n=>Number.isSafeInteger(n.id)&&insidePack([n.lat,n.lng],entry.bounds))
        &&s.edges.every(e=>Number.isSafeInteger(e.id)&&nodes.has(e.from_node)&&nodes.has(e.to_node)&&e.kind!=='street'&&e.pedestrian_access===true&&e.geometry.length>=2&&e.geometry.every(([x,y])=>insidePack([y,x],entry.bounds))&&e.length_m>0)
        &&s.walking.assets.every(a=>insidePack([a.lat,a.lng],entry.bounds)&&(a.edge_id===null||edges.has(a.edge_id))&&(a.parent_id===null||assets.has(a.parent_id)))
        &&p.starts.every(p=>insidePack(p.coordinates,entry.bounds)&&(!p.asset_id||assets.has(p.asset_id)));
}
export function neighbourhoodDestinations(assets:WalkingAsset[]){
    const reachable=new Set(assets.filter(a=>a.edge_id!==null).map(a=>a.parent_id??a.id));
    return assets.filter(a=>a.kind!=='entrance'&&a.properties.discovery_indoor_required!==true&&reachable.has(a.id)).sort((a,b)=>a.name.localeCompare(b.name));
}

/** Only reports explicitly associated with this exact source graph and still
 * represented in this pack affect offline routing. No coordinates, photos or
 * personal text are copied into a public pack or sent to a server. */
export function offlineDeviceHazards(pack:NeighbourhoodPack,records:unknown):HazardReport[]{
    if(!Array.isArray(records))return [];
    const edges=new Set(pack.snapshot.edges.map(e=>e.id)),assets=new Set(pack.snapshot.walking.assets.map(a=>a.id));
    const kinds:HazardKind[]=['blocked','lift_out','broken_surface','light_out','no_ramp','no_shade'];
    return records.flatMap((r,i)=>{
        if(!r||r.dataset!==pack.info.dataset_id||!kinds.includes(r.kind)||r.status==='fixed')return [];
        const edge=typeof r.edge_id==='number'&&edges.has(r.edge_id)?r.edge_id:null;
        const asset=typeof r.asset_id==='string'&&assets.has(r.asset_id)?r.asset_id:null;
        if(edge===null&&!asset)return [];
        return [{id:-(i+1),edge_id:edge,asset_id:asset,kind:r.kind,status:'open' as const}];
    });
}
