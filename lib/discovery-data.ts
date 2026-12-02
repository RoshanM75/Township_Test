import type { PilotId } from './pilots.ts';
import type { WalkingAsset,WalkingData,ObservationValue } from './walking.ts';
import type { GeoBounds } from './spatial-grid.ts';

export type Coordinate=[number,number]; // WGS84 latitude, longitude
export const QUEST_ACTIVITIES=['food','coffee','shops','parks','culture','surprise'] as const;
export type QuestActivity=typeof QUEST_ACTIVITIES[number];
export const QUEST_TAGS=['food','value','welcoming','quiet','local','family'] as const;
export type QuestTag=typeof QUEST_TAGS[number];
export const QUEST_DIETS=['halal','vegetarian','vegan'] as const;
export type QuestDiet=typeof QUEST_DIETS[number];
export type QuestSpend='any'|'free'|'10'|'25'|'50';

export interface PlaceMetadata {
    source_ref:string;
    source_date?:string;
    category?:string;
    cuisines?:string[];
    diets?:Partial<Record<QuestDiet,string>>;
    brand?:string;
    setting?:'indoor'|'outdoor';
    levels?:number[];
    floor_label?:string;
    unit?:string;
    building_id?:string;
    building_name?:string;
    /** A place can have a floor known without any usable route to its door. */
    indoor_required?:boolean;
    anchor_id?:string;
}
export type IndoorGeometry={type:'Point';coordinates:[number,number]}|{type:'LineString';coordinates:[number,number][]}|{type:'Polygon';coordinates:[number,number][][]}|{type:'MultiPolygon';coordinates:[number,number][][][]};
export type IndoorKind='corridor'|'room'|'unit'|'door'|'entry'|'stairs'|'escalator'|'lift'|'ramp'|'toilet'|'seat'|'water'|'other';
export interface IndoorFeature {
    id:string;
    kind:IndoorKind;
    name?:string;
    floors:number[];
    geometry:IndoorGeometry;
    source_ref:string;
    source_date?:string;
    restricted?:boolean;
}
export interface IndoorAnchor {edge_id:number;fraction:number;}
export interface IndoorPoint {
    id:string;
    kind:'place'|'entry'|'checkpoint'|'lift'|'door'|'toilet'|'seat'|'water';
    name:string;
    floor:number|null;
    floor_label?:string;
    unit?:string;
    coordinates:Coordinate;
    asset_id?:string;
    source_ref:string;
    source_date?:string;
    anchor?:IndoorAnchor;
    outside_anchor?:IndoorAnchor;
    door_ref?:string;
    location_known?:boolean;
    // Mapped (not necessarily operational) access facts, not a verification.
    step_free?:boolean;
    hours?:string;
}
export interface IndoorLink {
    edge_id:number;
    from_floor:number;
    to_floor:number;
    kind:'corridor'|'stairs'|'escalator'|'lift'|'ramp';
    source_ref:string;
}
export interface IndoorJoin {node_id:number;floor:number;}
export interface IndoorBuilding {
    id:string;
    name:string;
    asset_id?:string;
    centre:Coordinate;
    bounds:GeoBounds;
    footprint:[number,number][][][]; // mapped building outline; NOT per-floor geometry
    source_ref:string;
    source_date?:string;
    floors:{level:number;label:string;places:number;features:number}[];
    points:IndoorPoint[];
    features:IndoorFeature[];
    links:IndoorLink[];
    joins:IndoorJoin[];
    /** Unknown-floor/other edges inside the outline are excluded from exact indoor rules. */
    interior_edges:number[];
}
export interface DiscoveryCatalogue {
    version:1;
    area:PilotId;
    dataset_id:string;
    places:Record<string,PlaceMetadata>;
    buildings:IndoorBuilding[];
    counts:{places:number;cuisine:number;hours:number;diet:number;buildings:number;floor_places:number;unit_places:number;floor_features:number;links:number;transitions:number;exact_doors:number;outdoor_joins:number};
    attribution:string;
}
export interface PlaceRating {count:number;average:number;tags:Partial<Record<QuestTag,number>>;}
export interface VenueFacts {
    cuisine?:string;
    price_min_rm?:number;
    price_max_rm?:number;
    opening_hours?:string;
    free_entry?:boolean;
    unit?:string;
    floor_label?:string;
    floor_level?:number;
    local_business?:boolean;
    indoor?:boolean;
    seating?:boolean;
}
export interface PublishedPlace {
    asset_id:string;
    rating?:PlaceRating;
    facts?:VenueFacts;
    fact_dates?:Partial<Record<keyof VenueFacts,string>>;
    source_ref?:string;
}

export function mapLevels(value:unknown):number[] {
    if(typeof value!=='string'||value.length>80)return [];
    const result=new Set<number>();
    for(const part of value.split(';')){
        if(/^-?\d+(?:\.\d+)?$/.test(part.trim())){
            const n=Number(part);if(n>=-20&&n<=150)result.add(n);else return [];
        }else{
            const r=/^(-?\d+)\s*-\s*(-?\d+)$/.exec(part.trim());
            if(!r)return [];
            const a=Number(r[1]),b=Number(r[2]);if(a< -20||b>150||b<a||b-a>40)return [];
            for(let k=a;k<=b;k++)result.add(k);
        }
    }
    return [...result].sort((a,b)=>a-b);
}
export function floorLabel(level:number):string{
    return level===0?'G':level<0?'B'+Math.abs(level):'L'+level;
}
export function placeFloorLabel(meta?:PlaceMetadata):string{
    if(!meta)return 'Floor unknown';
    return meta.floor_label||meta.levels?.map(floorLabel).join(' / ')||'Floor unknown';
}

export function inRing(point:[number,number],ring:[number,number][]):boolean{
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [x,y]=ring[i],[u,v]=ring[j];
        const cross=(point[0]-u)*(y-v)-(point[1]-v)*(x-u);
        if(Math.abs(cross)<1e-13&&point[0]>=Math.min(x,u)-1e-9&&point[0]<=Math.max(x,u)+1e-9&&point[1]>=Math.min(y,v)-1e-9&&point[1]<=Math.max(y,v)+1e-9)return true;
        if((y>point[1])!==(v>point[1])&&point[0]<(u-x)*(point[1]-y)/(v-y)+x)inside=!inside;
    }
    return inside;
}
export function inFootprint(point:[number,number],polys:IndoorBuilding['footprint']){
    return polys.some(r=>r.length>0&&inRing(point,r[0])&&!r.slice(1).some(h=>inRing(point,h)));
}
export const mappedPublic=(t:Record<string,string>)=>!['no','private','customers','permit','destination','staff','restricted','emergency'].includes(t.foot??'')&&
    (!['no','private','customers','permit','destination','staff','restricted','emergency'].includes(t.access??'')||['yes','designated','permissive','public'].includes(t.foot))&&
    !t['access:conditional']&&!t['foot:conditional']&&!t.locked?.match(/^(yes|true)$/)&&t.entrance!=='emergency'&&t.entrance!=='service'&&!t.barrier?.match(/^(gate|fence|wall)$/);
const split=(s:string|undefined)=>s?.split(';').map(v=>v.trim().toLowerCase()).filter(Boolean).slice(0,16)??[];
export function mappedPlaceMetadata(t:Record<string,string>,source_ref:string,source_date?:string):PlaceMetadata{
    const levels=mapLevels(t.level);
    const diets=Object.fromEntries(QUEST_DIETS.flatMap(d=>['yes','only','no','certified'].includes(t['diet:'+d])?[[d,t['diet:'+d]]]:[]));
    const category=t.amenity||t.shop||t.leisure||t.tourism||t.historic||'';
    const outdoor=['park','garden','playground','nature_reserve','square'].includes(t.leisure||t.place||'')||t.outdoor==='yes'&&t.indoor==='no';
    return {source_ref,...(source_date?{source_date}:{}),...(category?{category}:{}),...(t.cuisine?{cuisines:split(t.cuisine)}:{}),
        ...(Object.keys(diets).length?{diets}:{}),...(t.brand?{brand:t.brand.slice(0,120)}:{}),
        ...(levels.length?{levels}:{}),...(t['level:ref']?{floor_label:t['level:ref'].slice(0,60)}:{}),
        ...(t['addr:unit']?{unit:t['addr:unit'].slice(0,60)}:{}),...(t.indoor==='yes'||t.indoor==='room'||levels.some(l=>l!==0)?{setting:'indoor' as const}:outdoor?{setting:'outdoor' as const}:{})};
}
const badPlace=/^(bar|pub|nightclub|casino|gambling|stripclub|brothel|adult|erotic|alcohol|tobacco|vape|e-cigarette|cannabis|lottery|betting|adult_gaming_centre|hookah_lounge)$/i;
export function questPlaceAllowed(asset:WalkingAsset) {
    if(asset.kind!=='destination'||asset.source==='gtfs'||!asset.name||/^(mapped (place|shop|food place)|unknown|unnamed)$/i.test(asset.name))return false;
    const p=asset.properties;
    if([p.osm_amenity,p.osm_shop,p.discovery_category,p.tourism_type].some(v=>typeof v==='string'&&badPlace.test(v)))return false;
    // Everyday public destinations, not adult-oriented or restricted shops.
    if(/\b(casino|nightclub|vape|betting|tobacco|liquor|strip club|adult shop|hookah|shisha|bar|brewery|tavern|wine shop|pub)\b/i.test(asset.name))return false;
    return !['private','permission'].includes(String(p.public_access))&&p.available!==false;
}

export function applyDiscoveryData(data:WalkingData,catalogue:DiscoveryCatalogue|null,published:PublishedPlace[]=[]):WalkingData {
    if(!catalogue||catalogue.area!==data.area_id||catalogue.dataset_id!==data.dataset_id)return data;
    const approved=new Map(published.map(p=>[p.asset_id,p])),buildingAssets=new Set(catalogue.buildings.flatMap(b=>b.asset_id?[b.asset_id]:[]));
    return {...data,assets:data.assets.map(asset=>{
        const m=catalogue.places[asset.id],pub=approved.get(asset.id),facts=pub?.facts;
        if(!m&&!pub)return asset;
        const p:Record<string,ObservationValue>={...asset.properties};
        if(m){
            if(m.category)p.discovery_category=m.category;
            if(m.cuisines?.length)p.discovery_cuisine=m.cuisines.join(';');
            for(const d of QUEST_DIETS){const value=m.diets?.[d];if(value)p['discovery_diet_'+d]=value;}
            if(m.brand)p.discovery_brand=m.brand;
            if(m.setting)p.discovery_setting=m.setting;
            if(m.levels?.length)p.discovery_levels=m.levels.join(';');
            if(m.floor_label||m.levels?.length)p.discovery_floor_label=placeFloorLabel(m);
            if(m.unit)p.discovery_unit=m.unit;
            if(m.building_id)p.discovery_building=m.building_id;
            if(m.building_name)p.discovery_building_name=m.building_name;
            if(m.indoor_required)p.discovery_indoor_required=true;
            if(m.anchor_id)p.discovery_anchor=m.anchor_id;
            if(m.source_date)p.discovery_source_date=m.source_date;
        }
        if(pub?.rating&&pub.rating.count>=1){
            p.discovery_review_count=pub.rating.count;p.discovery_rating=pub.rating.average;
            for(const tag of QUEST_TAGS)if(pub.rating.tags[tag])p['discovery_tag_'+tag]=pub.rating.tags[tag]!;
        }
        if(facts){
            if(facts.cuisine)p.discovery_cuisine=facts.cuisine;
            if(facts.price_min_rm!==undefined&&facts.price_max_rm!==undefined){p.discovery_price_min=facts.price_min_rm;p.discovery_price_max=facts.price_max_rm;}
            if(facts.free_entry!==undefined)p.discovery_free_entry=facts.free_entry;
            if(facts.opening_hours)p.discovery_hours=facts.opening_hours;
            if(facts.local_business!==undefined)p.discovery_local=facts.local_business;
            if(facts.unit)p.discovery_unit=facts.unit;
            if(facts.floor_label)p.discovery_floor_label=facts.floor_label;
            if(facts.floor_level!==undefined){
                if(m?.levels?.length!==1||m.levels[0]!==facts.floor_level){delete p.discovery_anchor;if(!buildingAssets.has(asset.id))p.discovery_indoor_required=true;if(!facts.floor_label)p.discovery_floor_label=floorLabel(facts.floor_level);}
                p.discovery_levels=String(facts.floor_level);
            }
            if(facts.indoor!==undefined){p.discovery_setting=facts.indoor?'indoor':'outdoor';if(facts.indoor&&!buildingAssets.has(asset.id))p.discovery_indoor_required=true;}
            if(facts.seating!==undefined)p.discovery_seating=facts.seating;
            const dates=Object.values(pub.fact_dates??{}).sort();
            if(dates.length)p.discovery_updated=dates.at(-1)!;
            if(pub.source_ref)p.discovery_reference=pub.source_ref;
        }
        return {...asset,properties:p};
    })};
}

export function questMatchesActivity(asset:WalkingAsset,activity:QuestActivity):boolean {
    if(!questPlaceAllowed(asset))return false;
    const p=asset.properties,t=String(p.discovery_category??p.osm_amenity??p.osm_shop??'');
    const coffee=t==='cafe'||/\b(coffee_shop|coffee|tea|dessert|ice_cream)\b/.test(String(p.discovery_cuisine??''));
    const culture=['museum','gallery','library','arts_centre','attraction','artwork','historic','community_centre','marketplace','cinema'].includes(t) ||
        (asset.category==='community'&&['museum','gallery','attraction','artwork','viewpoint'].includes(String(p.tourism_type)));
    if(activity==='food')return asset.category==='food';
    if(activity==='coffee')return asset.category==='food'&&coffee;
    if(activity==='shops')return asset.category==='shopping';
    if(activity==='parks')return asset.category==='park';
    if(activity==='culture')return culture||asset.category==='community'&&t==='library';
    return asset.category==='food'||asset.category==='shopping'||asset.category==='park'||culture;
}
export const QUEST_LABELS:Record<QuestActivity,string>={food:'Food',coffee:'Coffee & treats',shops:'Local shops',parks:'Outdoors',culture:'Explore culture',surprise:'Surprise me'};
export function placeCuisines(a:WalkingAsset){return split(typeof a.properties.discovery_cuisine==='string'?a.properties.discovery_cuisine:undefined);}
