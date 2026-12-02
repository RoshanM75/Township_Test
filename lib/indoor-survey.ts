import type {DiscoveryCatalogue,IndoorBuilding,IndoorPoint,IndoorFeature,IndoorGeometry,IndoorKind,Coordinate} from './discovery-data.ts';
import {floorLabel} from './discovery-data.ts';
import {pointAt,metres} from './walking-geometry.ts';
import type {PathEdge} from './routing.ts';

/** An optional licensed public floor-plan supplement. It does not create
 * topology: a surveyed door must reference a real, same-floor graph edge.
 * New walkable segments are imported through the normal versioned graph. */
export interface IndoorSurvey {
    version:1;area:DiscoveryCatalogue['area'];dataset_id:string;
    source:{name:string;url:string;license:'CC0-1.0'|'CC-BY-4.0'|'ODbL-1.0'|'Written permission';observed_at:string;rights_confirmed:true};
    buildings:{building_id:string;floor_labels?:Record<string,string>;features?:Omit<IndoorFeature,'source_ref'|'source_date'|'restricted'>[];
        points?:Array<Omit<IndoorPoint,'source_ref'|'source_date'|'outside_anchor'|'step_free'|'door_ref'|'location_known'>&{connection_checked?:boolean;door_id?:string}>}[];
}

const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Expected a JSON object.');return v as Record<string,unknown>;};
const str=(v:unknown,max=150)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f]/.test(v))throw Error('Invalid public identifier or label.');return v.trim();};
const num=(v:unknown,min=-20,max=150)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid numeric floor or coordinate.');return v;};
const list=(v:unknown,max:number)=>{if(!Array.isArray(v)||v.length>max)throw Error('Invalid or oversized list in the floor-plan file.');return v;};
const kinds:IndoorKind[]=['corridor','room','unit','door','entry','stairs','escalator','lift','ramp','toilet','seat','water','other'];
const pointKinds:IndoorPoint['kind'][]=['place','entry','checkpoint','lift','door','toilet','seat','water'];
function keys(v:Record<string,unknown>,allowed:string[]){
    if(Object.keys(v).some(k=>!allowed.includes(k)))throw Error('Unexpected field. Include only public floor-plan facts and mapped connections.');
}
function inside(b:IndoorBuilding,c:unknown):Coordinate{
    if(!Array.isArray(c)||c.length!==2)throw Error('Coordinates require latitude/longitude pairs.');
    const lat=num(c[0],-90,90),lng=num(c[1],-180,180),[s,w,n,e]=b.bounds;
    if(lat<s-.0003||lat>n+.0003||lng<w-.0003||lng>e+.0003)throw Error('A point lies outside the mapped building. Check coordinate order and CRS.');
    return [lat,lng];
}
function geom(b:IndoorBuilding,raw:unknown):IndoorGeometry {
    const g=object(raw);keys(g,['type','coordinates']);
    const xy=(x:unknown)=>{if(!Array.isArray(x)||x.length!==2)throw Error('GeoJSON needs [longitude, latitude].');const p=inside(b,[x[1],x[0]]);return [p[1],p[0]] as [number,number];};
    const line=(x:unknown,min:number)=>{const a=list(x,3000).map(xy);if(a.length<min)throw Error('Floor feature geometry is incomplete.');return a;};
    const ring=(x:unknown)=>{const a=line(x,4);if(a[0][0]!==a.at(-1)![0]||a[0][1]!==a.at(-1)![1])throw Error('Polygon rings must be closed.');return a;};
    const polygon=(x:unknown)=>{const a=list(x,100).map(ring);if(!a.length)throw Error('A polygon needs a closed outline.');return a;};
    if(g.type==='Point')return {type:g.type,coordinates:xy(g.coordinates)};
    if(g.type==='LineString')return {type:g.type,coordinates:line(g.coordinates,2)};
    if(g.type==='Polygon')return {type:g.type,coordinates:polygon(g.coordinates)};
    if(g.type==='MultiPolygon')return {type:g.type,coordinates:list(g.coordinates,100).map(polygon)};
    throw Error('Only public GeoJSON point, line and polygon geometries are supported.');
}
export function applyIndoorSurvey(catalogue:DiscoveryCatalogue,edges:PathEdge[],raw:unknown):DiscoveryCatalogue{
    const survey=object(raw);keys(survey,['version','area','dataset_id','source','buildings']);
    if(survey.version!==1||survey.area!==catalogue.area||survey.dataset_id!==catalogue.dataset_id)throw Error('This survey references a different map or graph release.');
    const source=object(survey.source);keys(source,['name','url','license','observed_at','rights_confirmed']);
    const name=str(source.name),url=str(source.url,350),license=str(source.license,40),date=str(source.observed_at,30);
    if(!/^https:\/\/[^\s]+$/.test(url)||!['CC0-1.0','CC-BY-4.0','ODbL-1.0','Written permission'].includes(license)||source.rights_confirmed!==true||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date)))throw Error('Record a dated public source and a confirmed reusable licence or written permission.');
    const result=structuredClone(catalogue),byEdge=new Map(edges.map(e=>[e.id,e])),used=new Set<string>();
    for(const value of list(survey.buildings,300)){
        const v=object(value);keys(v,['building_id','floor_labels','features','points']);
        const id=str(v.building_id),b=result.buildings.find(b=>b.id===id);
        if(!b||used.has(id))throw Error('Choose each existing public building once.');used.add(id);
        const labels=new Map<number,string>();
        if(v.floor_labels!==undefined)for(const [floor,label] of Object.entries(object(v.floor_labels))){
            if(floor===''||!Number.isFinite(Number(floor)))throw Error('Floor labels need numeric level keys.');
            labels.set(num(Number(floor)),str(label,30));
        }
        const ids=new Set<string>(),links=new Map(b.links.map(l=>[l.edge_id,l]));
        for(const value of list(v.features??[],4000)){
            const f=object(value);keys(f,['id','kind','name','floors','geometry']);
            const fid=str(f.id),kind=f.kind as IndoorKind;if(!kinds.includes(kind)||ids.has(fid))throw Error('Invalid or duplicate floor feature ID.');ids.add(fid);
            const floors=[...new Set(list(f.floors,100).map(n=>num(n)))];if(!floors.length)throw Error('Floor geometry requires a known level.');
            const feature:IndoorFeature={id:'survey:'+fid,kind,...(f.name?{name:str(f.name)}:{}),floors,geometry:geom(b,f.geometry),source_ref:url,source_date:date};
            b.features=b.features.filter(x=>x.id!==feature.id);b.features.push(feature);
        }
        ids.clear();
        for(const value of list(v.points??[],4000)){
            const p=object(value);keys(p,['id','kind','name','floor','floor_label','unit','coordinates','asset_id','anchor','connection_checked','door_id','hours']);
            const pid=str(p.id),kind=p.kind as IndoorPoint['kind'];if(!pointKinds.includes(kind)||ids.has(pid))throw Error('Invalid or duplicate public point.');ids.add(pid);
            const floor=p.floor===null?null:num(p.floor),coordinates=inside(b,p.coordinates),asset=p.asset_id===undefined?undefined:str(p.asset_id);
            if(asset&&!Object.hasOwn(result.places,asset))throw Error('Point asset does not belong to this map release.');
            const previous=b.points.find(x=>x.id===pid||x.id==='survey:'+pid||asset&&x.asset_id===asset);
            if(previous&&previous.asset_id&&previous.asset_id!==asset)throw Error('Keep the mapped asset ID when updating a known point.');
            const metadata=asset?result.places[asset]:undefined;
            if(metadata?.building_id&&metadata.building_id!==b.id)throw Error('Place belongs to another building; check the directory first.');
            const point:IndoorPoint={id:previous?.id??'survey:'+pid,kind,name:str(p.name),floor,coordinates,source_ref:url,source_date:date,
                ...(asset?{asset_id:asset}:{}),...(p.floor_label?{floor_label:str(p.floor_label,30)}:{}),...(p.unit?{unit:str(p.unit,50)}:{}),...(p.hours?{hours:str(p.hours,200)}:{})};
            if(p.anchor!==undefined){
                const a=object(p.anchor);keys(a,['edge_id','fraction']);
                const eid=num(a.edge_id,1,Number.MAX_SAFE_INTEGER),fraction=num(a.fraction,0,1),edge=byEdge.get(eid),link=links.get(eid);
                if(floor===null||!edge||!link||link.from_floor!==floor||link.to_floor!==floor||link.kind!=='corridor'||p.connection_checked!==true||
                    (kind==='place'&&(!p.door_id||typeof p.door_id!=='string')))throw Error('An exact anchor needs a surveyed door/checkpoint on a mapped same-floor public corridor.');
                if(kind==='place')str(p.door_id);
                const [lng,lat]=pointAt(edge.geometry,fraction);
                if(metres([lng,lat],[coordinates[1],coordinates[0]])>.7)throw Error('The checked door/checkpoint does not coincide with the referenced graph position.');
                point.anchor={edge_id:eid,fraction};
                if(kind==='place')point.door_ref=url;
            }
            // A directory supplement is not proof of current operating
            // conditions, step-free access, or a new floor connection.
            b.points=b.points.filter(x=>x.id!==point.id);b.points.push(point);
            if(metadata&&kind==='place'){
                metadata.building_id=b.id;metadata.building_name=b.name;metadata.setting='indoor';metadata.indoor_required=true;
                if(floor!==null)metadata.levels=[floor];else delete metadata.levels;
                if(point.floor_label)metadata.floor_label=point.floor_label;else delete metadata.floor_label;
                if(point.unit)metadata.unit=point.unit;
                if(point.anchor)metadata.anchor_id=point.id;else delete metadata.anchor_id;
                metadata.source_date=date;
            }
        }
        const floors=[...new Set([...b.floors.map(f=>f.level),...labels.keys(),...b.points.flatMap(p=>p.floor===null?[]:[p.floor]),...b.features.flatMap(f=>f.floors)])].sort((a,b)=>a-b);
        b.floors=floors.map(level=>({level,label:labels.get(level)??b.floors.find(f=>f.level===level)?.label??b.points.find(p=>p.floor===level&&p.floor_label)?.floor_label??floorLabel(level),
            places:b.points.filter(p=>p.kind==='place'&&p.floor===level).length,features:b.features.filter(f=>f.floors.includes(level)).length}));
    }
    result.attribution+=' · '+name+' ('+license+', '+date+'): '+url+'. Supplementary public geometry and directory only.';
    const places=result.buildings.flatMap(b=>b.points.filter(p=>p.kind==='place'));
    result.counts={...result.counts,floor_places:places.filter(p=>p.floor!==null).length,unit_places:places.filter(p=>p.unit).length,
        floor_features:result.buildings.reduce((s,b)=>s+b.features.length,0),exact_doors:places.filter(p=>p.anchor).length};
    return result;
}
