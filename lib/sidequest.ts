import { planJourney,normaliseNeeds } from './journeys.ts';
import { planErrands,type ErrandRequest } from './errand-planner.ts';
import { planIndoorJourney,type IndoorResult } from './indoor-routing.ts';
import { QUEST_ACTIVITIES,QUEST_DIETS,questMatchesActivity,placeCuisines,type QuestActivity,type QuestDiet,type QuestSpend,type IndoorBuilding } from './discovery-data.ts';
import { requiresStepFreeProfile,PROFILES,type Mode } from './routing.ts';
import { metres } from './walking-geometry.ts';
import { placeHours } from './place-details.ts';
import { assetFacts,accessTerms } from './route-conditions.ts';
import { unavailableAssetIds } from './report-status.ts';
import { forecastWeights } from './comfort.ts';
import type { PlanningInput,WalkingAsset,JourneyRoute,WalkingNeeds } from './walking.ts';
import type { PlanningSnapshot } from './planning-dispatch.ts';
import type { SolarModel } from './solar-shade.ts';

export interface SidequestFilters {
    activity:QuestActivity;
    minutes:number;
    maxDistanceM:number; // 0 = no separate limit; otherwise total mapped walk distance
    cuisine:string;
    diet:'any'|QuestDiet;
    spending:QuestSpend;
    openOnly:boolean;
    setting:'any'|'indoor'|'outdoor';
    prefer:'balanced'|'shelter'|'shade'|'seating';
    discovery:'mix'|'new'|'local';
    minimumRating:0|3|4;
    includeBuildingApproaches:boolean;
    returnToStart:boolean;
    dwell:number;
    second:'none'|QuestActivity;
}
export const DEFAULT_QUEST:SidequestFilters={activity:'surprise',minutes:15,maxDistanceM:0,cuisine:'',diet:'any',spending:'any',openOnly:false,setting:'any',
    prefer:'balanced',discovery:'mix',minimumRating:0,includeBuildingApproaches:false,returnToStart:false,dwell:10,second:'none'};
const oneOf=<T extends string>(v:unknown,values:readonly T[],fallback:T):T=>values.includes(v as T)?v as T:fallback;
export function normaliseQuest(value:unknown):SidequestFilters{
    const f=value&&typeof value==='object'?value as Partial<SidequestFilters>:{};
    return {activity:oneOf(f.activity,QUEST_ACTIVITIES,'surprise'),minutes:[5,10,15,20,30,45,60,90].includes(f.minutes??0)?f.minutes!:15,
        maxDistanceM:[0,250,500,1000,2000,3000,5000].includes(f.maxDistanceM??-1)?f.maxDistanceM!:0,
        cuisine:typeof f.cuisine==='string'&&f.cuisine.length<=80?f.cuisine.toLowerCase().trim():'',diet:oneOf(f.diet,['any',...QUEST_DIETS],'any'),
        spending:oneOf(f.spending,['any','free','10','25','50'],'any'),openOnly:f.openOnly===true,setting:oneOf(f.setting,['any','indoor','outdoor'],'any'),
        prefer:oneOf(f.prefer,['balanced','shelter','shade','seating'],'balanced'),discovery:oneOf(f.discovery,['mix','new','local'],'mix'),
        minimumRating:f.minimumRating===3||f.minimumRating===4?f.minimumRating:0,includeBuildingApproaches:f.includeBuildingApproaches===true,
        returnToStart:f.returnToStart===true,dwell:[0,5,10,15,20,30].includes(f.dwell??-1)?f.dwell!:10,second:oneOf(f.second,['none',...QUEST_ACTIVITIES],'none')};
}
export function questNeeds(needs:WalkingNeeds,filters:SidequestFilters):WalkingNeeds{
    return normaliseNeeds({...needs,budget_min:filters.minutes,comfort:[...new Set([...(needs.comfort??[]),...(filters.prefer==='balanced'?[]:[filters.prefer])])]});
}
export interface QuestTaste {enabled:boolean;weights:Record<string,number>;liked:string[];dismissed:string[];}
export const emptyQuestTaste=():QuestTaste=>({enabled:false,weights:{},liked:[],dismissed:[]});
export const QUEST_STORAGE='townshipgo:sidequest:v1',TASTE_STORAGE='townshipgo:sidequest-taste:v1';
export function readQuestTaste(storage:Pick<Storage,'getItem'>):QuestTaste{
    try{
        const t=JSON.parse(storage.getItem(TASTE_STORAGE)??'null') as QuestTaste|null;if(!t||t.enabled!==true)return emptyQuestTaste();
        const weights=Object.fromEntries(Object.entries(t.weights??{}).filter(([k,v])=>k.length<=100&&Number.isFinite(v)).slice(0,70).map(([k,v])=>[k,Math.max(-4,Math.min(4,v))]));
        const ids=(a:unknown)=>Array.isArray(a)?a.filter((v):v is string=>typeof v==='string'&&v.length<=100).slice(-80):[];
        return {enabled:true,weights,liked:ids(t.liked),dismissed:ids(t.dismissed)};
    }catch{return emptyQuestTaste();}
}
function tasteKeys(asset:WalkingAsset){return [...new Set(['category:'+asset.category,...placeCuisines(asset).map(c=>'cuisine:'+c)])];}
export function learnQuest(taste:QuestTaste,asset:WalkingAsset,positive:boolean):QuestTaste {
    if(!taste.enabled)return taste;
    const keys=tasteKeys(asset),weights={...taste.weights};
    for(const key of keys)weights[key]=Math.max(-4,Math.min(4,(weights[key]??0)+(positive?1:-1)));
    return {enabled:true,weights:Object.fromEntries(Object.entries(weights).slice(-70)),liked:positive?[...new Set([...taste.liked,asset.id])].slice(-80):taste.liked.filter(id=>id!==asset.id),
        dismissed:positive?taste.dismissed.filter(id=>id!==asset.id):[...new Set([...taste.dismissed,asset.id])].slice(-80)};
}
export interface QuestRequest {filters:SidequestFilters;taste?:QuestTaste;seen?:string[];examined?:string[];seed:number;buildings?:IndoorBuilding[];}
export interface QuestOption {
    id:string;
    destination:WalkingAsset;
    route:JourneyRoute;
    route_destination:WalkingAsset;
    score:number;
    hours:'open'|'unknown';
    why:string[];
    approach_only?:boolean;
    distance_limit_m?:number;
    indoor?:{building_id:string;point_id:string;result:IndoorResult};
    errands?:ErrandRequest;
}
export interface QuestResult {options:QuestOption[];matched:number;checked:number;examined:string[];more:boolean;unknownPrices:number;unknownRatings:number;reason:string;}
type Base=Omit<PlanningInput,'destination'|'entrance_id'>;

export function questFilter(asset:WalkingAsset,f:SidequestFilters,secondary=false):boolean {
    const activity=secondary?(f.second==='none'?f.activity:f.second):f.activity,p=asset.properties;
    if(!questMatchesActivity(asset,activity))return false;
    if(!secondary&&f.cuisine&&!placeCuisines(asset).includes(f.cuisine))return false;
    if(!secondary&&f.diet!=='any'&&!['yes','only','certified'].includes(String(p['discovery_diet_'+f.diet])))return false;
    if(f.setting!=='any'&&p.discovery_setting!==f.setting)return false;
    if(f.spending==='free'&&(!['park','community'].includes(asset.category)||(p.discovery_free_entry!==true&&p.fee!==false)))return false;
    if(f.spending!=='any'&&f.spending!=='free'&&(typeof p.discovery_price_max!=='number'||p.discovery_price_max>Number(f.spending)))return false;
    // A rating needs multiple approved, dated contributions. No invented
    // star ratings from popularity, mapping confidence or missing data.
    if(f.minimumRating&&!(Number(p.discovery_review_count)>=3&&Number(p.discovery_rating)>=f.minimumRating))return false;
    return true;
}
function seeded(seed:number){let s=(seed>>>0)||1;return()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296;};}
export function shuffleEligible<T extends {score:number;id:string}>(items:T[],seed:number,seen:readonly string[]=[]):T[]{
    const rand=seeded(seed),exclude=new Set(seen),pool=items.filter(item=>!exclude.has(item.id));
    // Randomised weighted sampling WITHOUT replacement. All items have already
    // passed the hard route and place constraints. Prefer higher-scoring picks.
    return pool.map(item=>({item,key:-Math.log(Math.max(1e-12,rand()))/Math.max(.1,item.score)})).sort((a,b)=>a.key-b.key).map(x=>x.item);
}
function hoursState(a:WalkingAsset,route:JourneyRoute,snapshot:PlanningSnapshot,arrive=route.arrival_at):'closed'|'open'|'unknown'{
    const place=placeHours(a,arrive,snapshot.walking.verifications).open,entry=placeHours(route.entrance,arrive,snapshot.walking.verifications).open;
    if(place===false||entry===false)return 'closed';
    return place===true&&entry===true?'open':'unknown';
}
function novelty(a:WalkingAsset,taste?:QuestTaste){
    if(!taste?.enabled)return 0;
    return Math.max(-1,Math.min(1,(tasteKeys(a).reduce((n,k)=>n+(taste.weights[k]??0),0))/8+(taste.liked.includes(a.id)?.35:0)-(taste.dismissed.includes(a.id)?.9:0)));
}
function scoreOption(a:WalkingAsset,r:JourneyRoute,hours:'open'|'unknown',f:SidequestFilters,taste?:QuestTaste){
    const p=a.properties,roof=r.length_m>0?Math.max(0,1-r.unsheltered_m/r.length_m):0;
    const rating=Number(p.discovery_review_count)>=3?Number(p.discovery_rating)/5:0;
    const local=Number(p.discovery_tag_local??0)>0||p.discovery_local===true;
    const travel=Math.max(0,1-r.total_min/f.minutes);
    const reliability=r.suitability==='green'?1:Math.max(0,r.evidence_coverage*.7);
    const unknownWeight=hours==='open'?1:.6;
    const comfortable=(f.prefer==='shelter'?roof:f.prefer==='shade'?Math.max(0,1-r.uncovered_m/Math.max(1,r.length_m)):f.prefer==='seating'?Number((r.verified_rest_stops+(r.mapped_rest_stops??0))>0):.5);
    const score=30+25*reliability+20*travel+12*comfortable+8*rating+5*unknownWeight+(local&&f.discovery==='local'?14:0)+8*novelty(a,taste)+
        (f.discovery==='new'&&taste?.enabled&&!taste.liked.includes(a.id)&&!taste.dismissed.includes(a.id)?12:0);
    const why=[f.cuisine?'Matches your selected cuisine':'Matches your chosen activity',
        hours==='open'?'Recorded hours cover arrival':'Hours need checking',r.suitability==='green'?'Current required route checks match':'Route conditions need review'];
    if(f.maxDistanceM)why.push('Within your '+f.maxDistanceM+' m walking limit');
    if(roof>.05)why.push(Math.round(roof*100)+'% mapped roof cover');
    if(local)why.push(p.discovery_local===true?'Recorded local business':'Local recommendation recorded');
    if(taste?.enabled&&novelty(a,taste)>.25)why.push('Matches preferences saved on this device');
    return {score:Math.max(1,score),why};
}

/** A bounded batch; a shuffle consumes precomputed candidates. More batches
 * are explicit and never imply that all 7,000+ city places were checked. */
export function planSidequest(snapshot:PlanningSnapshot,base:Base,request:QuestRequest,solar?:SolarModel):QuestResult{
    const f=normaliseQuest(request.filters),input={...base,needs:questNeeds(base.needs,f),max_distance_m:f.maxDistanceM||undefined},needs=input.needs;
    const rejected=new Set(request.examined??[]),seen=new Set(request.seen??[]);
    const blocked=unavailableAssetIds(snapshot.hazards,needs.step_free||requiresStepFreeProfile(input.profile)),assetsById=new Map(snapshot.walking.assets.map(a=>[a.id,a]));
    const connected=new Set(snapshot.walking.assets.filter(a=>a.edge_id!==null&&a.edge_fraction!==null).map(a=>a.parent_id??a.id));
    const buildings=new Map((request.buildings??[]).map(b=>[b.id,b]));
    const timeDistance=(needs.speed_mps??PROFILES[input.profile].speed_mps)*needs.budget_min*60;
    const maxDistance=Math.min(timeDistance,f.maxDistanceM||Infinity)+40;
    const distance=(a:WalkingAsset)=>metres([a.lng,a.lat],[input.origin[1],input.origin[0]]);
    const available=(a:WalkingAsset)=>{const facts=assetFacts(a,snapshot.walking,input.departure_at),terms=accessTerms(facts.values,input.departure_at);
        return !blocked.has(a.id)&&facts.values.available!==false&&!['private','permission'].includes(terms.access);};
    const all=snapshot.walking.assets.filter(a=>questMatchesActivity(a,f.activity)&&distance(a)<=maxDistance&&available(a));
    const matches=all.filter(a=>questFilter(a,f)).sort((a,b)=>distance(a)-distance(b));
    const usable=matches.filter(a=>{
        if(!a.properties.discovery_indoor_required)return connected.has(a.id);
        const building=buildings.get(String(a.properties.discovery_building??''));
        if(a.properties.discovery_anchor&&building?.joins.length&&!f.returnToStart&&f.second==='none')return true;
        return f.includeBuildingApproaches&&!f.openOnly&&!needs.verified_only&&!needs.step_free&&!requiresStepFreeProfile(input.profile)&&!f.returnToStart&&f.second==='none'&&!!building?.asset_id&&connected.has(building.asset_id);
    });
    const unchecked=usable.filter(a=>!seen.has(a.id)&&!rejected.has(a.id));
    // Mix nearest candidates with a bounded seeded sample across the local
    // shortlist, so the same restaurants do not always dominate.
    const random=seeded(request.seed),limit=f.second!=='none'?4:f.returnToStart?6:10;
    const nearest=unchecked.slice(0,Math.ceil(limit*.65)),rest=unchecked.slice(nearest.length,Math.min(80,unchecked.length));
    const sampled=[...nearest,...rest.map(a=>({a,key:random()})).sort((a,b)=>a.key-b.key).slice(0,limit-nearest.length).map(x=>x.a)];
    const options:QuestOption[]=[];
    const modes:Mode[]=needs.comfort?.includes('shelter')||(forecastWeights(input.weather,Date.parse(input.departure_at)).rainRisk??0)>=.5?['direct','sheltered']:needs.comfort?.includes('shade')?['direct','coolest']:needs.comfort?.includes('lighting')||needs.comfort?.includes('controlled_crossings')?['direct','safest']:['direct'];
    for(const a of sampled){
        rejected.add(a.id);
        const building=buildings.get(String(a.properties.discovery_building??''));
        let route:JourneyRoute|null=null,routeDestination=a,approach=false,indoor:QuestOption['indoor'],errands:ErrandRequest|undefined;
        if(a.properties.discovery_indoor_required){
            if(a.properties.discovery_anchor&&building?.joins.length){
                const target=String(a.properties.discovery_anchor),result=planIndoorJourney(snapshot,input,{building,start:'outside',target,dataset_id:snapshot.walking.dataset_id!},solar);
                if(result.route){route=result.route;indoor={building_id:building.id,point_id:target,result};}
            }
            if(!route&&f.includeBuildingApproaches&&!f.openOnly&&building?.asset_id&&!needs.verified_only&&!requiresStepFreeProfile(input.profile)&&!needs.step_free){
                const parent=assetsById.get(building.asset_id);if(!parent||!available(parent))continue;
                const plan=planJourney(snapshot.nodes,snapshot.edges,snapshot.walking,{...input,destination:parent},snapshot.hazards,null,modes,solar);
                route=plan.recommended?plan.routes[plan.recommended]??null:null;routeDestination=parent;approach=true;
            }
        }else if(f.returnToStart||f.second!=='none'){
            let next:WalkingAsset|undefined;
            if(f.second!=='none'){
                const others=snapshot.walking.assets.filter(o=>o.id!==a.id&&!o.properties.discovery_indoor_required&&connected.has(o.id)&&questFilter(o,f,true)&&available(o)&&distance(o)<=maxDistance)
                    .sort((b,c)=>metres([b.lng,b.lat],[a.lng,a.lat])-metres([c.lng,c.lat],[a.lng,a.lat]));
                // Two candidate orderings are bounded and genuinely routed.
                for(const b of others.slice(0,2)){
                    const e={stops:[{place_id:a.id,dwell_min:f.dwell},{place_id:b.id,dwell_min:5}],return_to_start:f.returnToStart,compare_order:false};
                    const p=planErrands(snapshot.nodes,snapshot.edges,snapshot.walking,input,e,snapshot.hazards,null,solar);
                    if(p.recommended&&p.routes[p.recommended]&&(!f.maxDistanceM||p.routes[p.recommended]!.length_m<=f.maxDistanceM+.001)){route=p.routes[p.recommended]!;errands=e;next=b;break;}
                }
                if(!next)continue;
            }else{
                errands={stops:[{place_id:a.id,dwell_min:f.dwell}],return_to_start:true,compare_order:false};
                const p=planErrands(snapshot.nodes,snapshot.edges,snapshot.walking,input,errands,snapshot.hazards,null,solar);
                route=p.recommended?p.routes[p.recommended]??null:null;
            }
        }else{
            const plan=planJourney(snapshot.nodes,snapshot.edges,snapshot.walking,{...input,destination:a},snapshot.hazards,null,modes,solar);
            route=plan.recommended?plan.routes[plan.recommended]??null:null;
        }
        if(!route||route.suitability==='red'||route.total_min>needs.budget_min+.0001||f.maxDistanceM>0&&route.length_m>f.maxDistanceM+.001)continue;
        const stops=route.errand_stops;
        const hours=stops?.length?(stops.every(s=>s.hours_state==='open')?'open':'unknown'):hoursState(a,route,snapshot);
        if(hours==='closed'||f.openOnly&&hours!=='open')continue;
        const {score,why}=scoreOption(a,route,hours,f,request.taste);
        if(approach)why.push('Only the building approach is routed; indoor connection unknown');
        if(stops?.length)why.push('Includes planned stops'+(f.returnToStart?' and the return':''));
        options.push({id:a.id,destination:a,route,route_destination:routeDestination,score:approach?score*.55:score,hours,why,...(f.maxDistanceM?{distance_limit_m:f.maxDistanceM}:{}),...(approach?{approach_only:true}:{}),...(errands?{errands}:{}),...(indoor?{indoor}:{})});
    }
    const more=unchecked.length>sampled.length;
    return {options:shuffleEligible(options,request.seed,request.seen),matched:matches.length,checked:sampled.length,examined:[...rejected].slice(-2000),more,
        unknownPrices:all.filter(a=>typeof a.properties.discovery_price_max!=='number'&&a.properties.discovery_free_entry!==true&&a.properties.fee!==false).length,
        unknownRatings:all.filter(a=>Number(a.properties.discovery_review_count)<3||!a.properties.discovery_review_count).length,
        reason:options.length?'':!all.length?'No mapped places for this activity are close enough for your time and distance limits.':
            !matches.length?'No places match all selected filters. Some prices, cuisine, dietary information or ratings may not yet be recorded.':
                !usable.length?'These places have no usable mapped connection or their indoor approach is incomplete.':
                    !unchecked.length?'You have reached the end of the checked suggestions. Start a fresh shuffle or adjust your filters.':'No matching routes in this batch. Try more candidates or edit your preferences; your required walking conditions are unchanged.'};
}
