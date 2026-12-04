import { evidenceFor } from './verification.ts';
import { arrivalFields, requiredEdgeFields } from './route-conditions.ts';
import { matchesGoal } from './place-goals.ts';
import { metres, pointAt } from './walking-geometry.ts';
import { DEFAULT_NEEDS, type JourneyPlan, type PlanningInput, type VerificationTarget, type WalkingAsset, type WalkingData } from './walking.ts';
import { type PathEdge } from './routing.ts';
import type { StartPoint } from './start-points.ts';
import type { OperatorGeometry } from './operator.ts';
import type { PilotId } from './pilots.ts';

type Service = 'Healthcare' | 'Transit' | 'Toilet' | 'Rest facility' | 'Education' | 'Groceries' | 'Community service';
function service(place: WalkingAsset): Service | null {
    if (place.kind === 'rest') return 'Rest facility';
    if (place.kind === 'toilet') return 'Toilet';
    if (place.kind === 'transit') return 'Transit';
    if (place.kind !== 'destination') return null;
    if (place.category === 'healthcare' || matchesGoal(place, 'pharmacy')) return 'Healthcare';
    if (matchesGoal(place, 'groceries')) return 'Groceries';
    const type = String(place.properties.osm_amenity);
    if (['school','university','college','kindergarten','library'].includes(type) ||
        /\b(faculty|fakulti|library|perpustakaan|lecture hall|dewan kuliah)\b/i.test(place.name)) return 'Education';
    if (['community_centre','social_centre','townhall','post_office'].includes(type)) return 'Community service';
    return null;
}

export interface SurveyScenario {
    id: string;
    origin: string;
    service: Service;
    input: PlanningInput;
}

/** A bounded, reproducible sample. Distance selects candidates; only the route planner establishes graph connections. */
export function surveyScenarios(start: StartPoint, places: WalkingAsset[], departure: string): SurveyScenario[] {
    const nearest = new Map<Service,{place:WalkingAsset;distance:number}>();
    for (const place of places) {
        const group = service(place);
        if (!group || place.id === start.id || place.id === start.asset_id) continue;
        const distance = metres([start.coordinates[1],start.coordinates[0]],[place.lng,place.lat]);
        const prior = nearest.get(group);
        if (distance > 1200 || (prior && (distance > prior.distance || (distance === prior.distance && place.id >= prior.place.id)))) continue;
        nearest.set(group,{place,distance});
    }
    const scenarios: SurveyScenario[] = [];
    for (const [group,{place}] of [...nearest].sort(([a],[b])=>a.localeCompare(b))) {
        for (const profile of ['wheelchair','cane_walker'] as const) {
            scenarios.push({ id:[start.id,place.id,profile].join('/'), origin:start.label, service:group,
                input:{ origin:start.coordinates, start_asset_id:start.asset_id, destination:place, profile, departure_at:departure,
                    needs:{...DEFAULT_NEEDS, step_free:profile==='wheelchair', require_rests:profile==='cane_walker',
                        rest_interval_min:5, budget_min:20} } });
        }
    }
    return scenarios;
}

export type SurveyState = 'mapped' | 'modelled' | 'community-reported' | 'unverified' | 'field-verified' | 'reviewer-verified' | 'expired' | 'unknown';
export interface SurveyField {
    key:string; state:SurveyState; observed_at:string|null; valid_until:string|null; method:string|null; scenarios:string[];
}
export interface SurveyJourney {
    id:string; destination:string; origin:string; service:Service; profile:PlanningInput['profile']; routeFound:boolean;
}
export interface SurveyTarget {
    key:string; type:VerificationTarget; id:string; label:string; point:[number,number]; geometry:OperatorGeometry;
    source:string; fields:SurveyField[]; scenarios:string[]; diagnostics:string[]; score:number;
}
export interface SurveyResult {
    dataset:string; sourceDate:string|null; asOf:string; outcomes:SurveyJourney[]; pending:SurveyTarget[];
    coverage:{targets:number; fields:number; current:number; site:number; stale:number};
}
export interface SurveyTrace { scenario:SurveyScenario; plan:JourneyPlan }
const isCurrent = (field:SurveyField)=>field.state==='field-verified'||field.state==='reviewer-verified';
export const pendingSurveyFields = (row:SurveyTarget)=>row.fields.filter(field=>!isCurrent(field));

export function rankSurveyChecks(edges:PathEdge[], data:WalkingData, traces:SurveyTrace[], sourceDate:string|null=null):SurveyResult {
    const at=data.as_of;
    const edgeById=new Map(edges.map(e=>[String(e.id),e]));
    const assetById=new Map(data.assets.map(a=>[a.id,a]));
    const rows=new Map<string,SurveyTarget>();
    const recordsByTarget=new Map<string,WalkingData['verifications']>();
    for(const record of data.verifications){
        const key=record.target_type+':'+record.target_id;
        const list=recordsByTarget.get(key)??[];
        list.push(record); recordsByTarget.set(key,list);
    }
    const outcomes:SurveyJourney[]=[];
    const seen=new Set<string>();
    function include(target:VerificationTarget,id:string,fields:string[],scenario:SurveyScenario,diagnostic:boolean){
        const edge=(target==='path'||target==='crossing')?edgeById.get(id):undefined;
        const asset=(target==='entrance'||target==='facility')?assetById.get(id):undefined;
        if((!edge&&!asset)||(edge&&!edge.geometry.length))return;
        const key=target+':'+id;
        let row=rows.get(key);
        if(!row){
            const [lng,lat]=edge?pointAt(edge.geometry,.5):[asset!.lng,asset!.lat];
            row={key,type:target,id,label:edge?.name||asset?.name||(target==='crossing'?'Mapped crossing':'Mapped footpath'),
                point:[lat,lng],geometry:edge?{type:'LineString',coordinates:edge.geometry}:{type:'Point',coordinates:[lng,lat]},
                source:edge?.osm_way_id?'https://www.openstreetmap.org/way/'+edge.osm_way_id:asset?.source_ref??'',
                fields:[],scenarios:[],diagnostics:[],score:0};
            rows.set(key,row);
        }
        if(!row.scenarios.includes(scenario.id))row.scenarios.push(scenario.id);
        if(diagnostic&&!row.diagnostics.includes(scenario.id))row.diagnostics.push(scenario.id);
        const facts=evidenceFor(recordsByTarget.get(key)??[],target,id,at);
        const mapped=edge?edge as unknown as Record<string,unknown>:asset!.properties;
        for(const field of fields){
            const existing=row.fields.find(f=>f.key===field);
            if(existing){if(!existing.scenarios.includes(scenario.id))existing.scenarios.push(scenario.id);continue;}
            const fact=facts[field];
            let state:SurveyState='unknown';
            if(fact) {
                if(fact.status==='stale') state='expired';
                else if(fact.status==='verified') state=fact.method==='site_visit'?'field-verified':'reviewer-verified';
                else if(fact.status==='reported') state='community-reported';
                else state=fact.method==='osm_import'?'mapped':'unverified';
            } else if(asset?.properties.connection_model==='approximate_approach'&&['path_connection','connection_length_m'].includes(field))state='modelled';
            else if((field.startsWith('shade_')&&edge?.shade_source==='modelled')||(field==='lit_ratio'&&edge?.lighting_source==='modelled'))state='modelled';
            else if(mapped[field]!=null && !(field==='has_steps'&&edge?.has_steps===false)) state='mapped';
            row.fields.push({key:field,state,observed_at:fact?.observed_at??null,valid_until:fact?.valid_until??null,method:fact?.method??null,scenarios:[scenario.id]});
        }
    }
    for(const {scenario,plan} of traces){
        if(seen.has(scenario.id))continue;
        seen.add(scenario.id);
        const route=plan.routes.direct;
        outcomes.push({id:scenario.id,destination:scenario.input.destination.name,origin:scenario.origin,service:scenario.service,profile:scenario.input.profile,routeFound:!!route});
        if(route){
            for(const id of new Set(route.edge_ids)){
                const edge=edgeById.get(String(id)); if(!edge)continue;
                const fields=requiredEdgeFields(edge,scenario.input,'direct');
                include(edge.is_crossing?'crossing':'path',String(id),fields,scenario,false);
            }
            for(const asset of [route.entrance,...route.rest_stops]){
                const requiresLift=asset.properties.requires_lift===true||asset.properties.lift_available!==undefined;
                include(asset.kind==='entrance'?'entrance':'facility',asset.id,arrivalFields(asset,scenario.input,requiresLift),scenario,false);
            }
        } else {
            // A diagnostic is one candidate check on a failed journey. It does not establish that a repair would reconnect it.
            for(const barrier of plan.barriers??[])include(barrier.target_type,barrier.target_id,[barrier.field],scenario,true);
        }
    }
    const byScenario=new Map(outcomes.map(item=>[item.id,item]));
    const coverage={targets:rows.size,fields:0,current:0,site:0,stale:0};
    const pending:SurveyTarget[]=[];
    for(const row of rows.values()){
        const missing=pendingSurveyFields(row);
        const stale=missing.filter(field=>field.state==='expired').length;
        coverage.fields+=row.fields.length; coverage.current+=row.fields.length-missing.length;
        coverage.stale+=stale; coverage.site+=row.fields.filter(field=>field.state==='field-verified').length;
        if(!missing.length)continue;
        row.scenarios=[...new Set(missing.flatMap(field=>field.scenarios))];
        row.diagnostics=row.diagnostics.filter(id=>row.scenarios.includes(id));
        row.score=row.scenarios.reduce((weight,id)=>{
            const outcome=byScenario.get(id)!;
            return weight+1+Number(['Healthcare','Transit'].includes(outcome.service))+Number(outcome.profile==='wheelchair')+Number(row.diagnostics.includes(id));
        },0)+Number(stale>0)+Number(assetById.get(row.id)?.kind==='rest');
        row.fields.sort((a,b)=>Number(isCurrent(a))-Number(isCurrent(b))||Number(b.state==='expired')-Number(a.state==='expired')||a.key.localeCompare(b.key));
        pending.push(row);
    }
    pending.sort((a,b)=>b.score-a.score||b.scenarios.length-a.scenarios.length||a.key.localeCompare(b.key));
    return {dataset:data.dataset_id??'',sourceDate,asOf:at,outcomes,pending,coverage};
}

export function surveyExport(area:PilotId,result:SurveyResult,format:'csv'|'geojson') {
    const outcomes=new Map(result.outcomes.map(o=>[o.id,o]));
    const rows=result.pending.map((target,index)=>({
        area,dataset:result.dataset,graph_date:result.sourceDate??'',as_of:result.asOf,rank:index+1,target_type:target.type,target_id:target.id,name:target.label,
        lat:target.point[0],lng:target.point[1],source_ref:target.source,score:target.score,
        scenarios:target.scenarios.join(' | '),scenario_details:target.scenarios.map(id=>outcomes.get(id)),diagnostic_scenarios:target.diagnostics.join(' | '),
        fields:target.fields,observed_at:'',review_due:'',evidence_ref:'',surveyor_notes:'',
    }));
    if(format==='geojson')return JSON.stringify({type:'FeatureCollection',features:rows.map((properties,i)=>({
        type:'Feature',id:result.pending[i].key,geometry:result.pending[i].geometry,properties
    }))});
    const columns=['area','dataset','graph_date','as_of','rank','target_type','target_id','name','lat','lng','source_ref','score','scenarios','scenario_details','diagnostic_scenarios','fields','observed_at','review_due','evidence_ref','surveyor_notes'] as const;
    function cell(v:unknown){
        const value=typeof v==='object'?JSON.stringify(v):String(v??'');
        const safe=/^\s*[=+@-]/.test(value)&&typeof v!=='number'?"'"+value:value;
        return '"'+safe.replaceAll('"','""')+'"';
    }
    return [columns.join(','),...rows.map(row=>columns.map(key=>cell(row[key])).join(','))].join('\r\n')+'\r\n';
}

export function surveyAuditHref(area:PilotId,type:VerificationTarget,id:string,dataset?:string){
    const params=new URLSearchParams({area,[type==='path'||type==='crossing'?'auditEdge':'auditAsset']:id});
    if(dataset)params.set('auditDataset',dataset);
    return '/resident?'+params.toString();
}
