import { enrichWorldEdges } from '../lib/pedestrian-world.ts';
import { withMappedDetails } from '../lib/pilot-walking-details.ts';
import { pointAt } from '../lib/walking-geometry.ts';
import { observationFields } from '../lib/verification-fields.ts';

export function pathSurveyFields(edge){
    const fields=['path_open','has_steps','surface_rating','slope_pct','crossfall_pct','clear_width_m','has_tactile','tactile_continuous','covered','shade_morning','shade_midday','shade_afternoon','lit_ratio'];
    if(edge.has_steps||edge.world?.connector==='stairs')fields.push('step_count','handrail');
    if(edge.world?.connector==='ramp')fields.push('handrail','crossfall_pct');
    if(edge.is_crossing)fields.push('crossing_type','has_kerb_ramp','kerb_height_m','audible_signal','crossing_width_m','ped_green_s','has_refuge');
    if(edge.world&&edge.world.structure!=='surface')fields.push('level_connection_checked','opening_hours');
    if(edge.world?.structure==='bridge')fields.push('deck_height_m');
    if(edge.covered)fields.push('roof_height_m','roof_width_m');
    return [...new Set(fields)];
}
export function facilitySurveyFields(asset){
    const common=['available','public_access','opening_hours','fee'];
    if(asset.kind==='destination'||asset.kind==='transit')return common;
    const fields=[...common,'path_connection','step_free','clear_width_m','connection_length_m','tactile_continuous'];
    if(asset.kind==='entrance'){if(asset.properties.requires_lift===true||asset.properties.lift_available!==undefined||asset.properties.osm_level)fields.push('lift_available');}
    if(asset.kind==='rest')fields.push('has_seat','sheltered','backrest','armrests','wheelchair_space');
    if(asset.kind==='shelter')fields.push('sheltered');
    if(asset.kind==='toilet')fields.push('accessible_toilet');
    if(asset.kind==='water')fields.push('water_available');
    return [...new Set(fields)];
}
const safeCsv=value=>{
    let s=String(value??'');if(/^[=+@\t\r\n]/.test(s)||(/^-[^0-9]/.test(s)))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
};
export const surveyColumns=['area','dataset_id','priority','target_type','target_id','target_status','label','latitude','longitude','source_ref','source_date','source_archive','network_date','fields_to_check','mapped_values_not_verified','observed_at','valid_until','review_result','notes','evidence_ref'];
export function buildSurveyWorklist(bundle,world){
    const area=bundle.graph.source.area_id,dataset=bundle.graph.source.dataset_id,networkDate=bundle.graph.source.snapshot_at??'';
    const {edges,walking}=withMappedDetails(enrichWorldEdges(bundle.graph.edges,world,dataset),bundle.walking,bundle.context);
    const mappedAssets=new Set(bundle.walking.assets.map(a=>a.id));
    const rows=[],summary={version:1,area,dataset_id:dataset,network_date:networkDate||null,target_count:0,reference_count:0,priority_counts:{},field_counts:{},source_only:true};
    function push(priority,type,id,label,lat,lng,ref,fields,facts,mapped=true,provenance={}){
        const valid=new Set(observationFields(type).map(f=>f.key));
        if(!fields.every(f=>valid.has(f)))throw Error(`Survey field unsupported for ${type}: ${fields.filter(f=>!valid.has(f)).join(', ')}`);
        rows.push({area,dataset_id:dataset,priority,target_type:type,target_id:String(id),target_status:mapped?'existing mapped target':'reference only - map actual access point first',label,latitude:lat,longitude:lng,source_ref:ref,source_date:provenance.date??'',source_archive:provenance.archive??'',network_date:networkDate,
            fields_to_check:fields.join('; '),mapped_values_not_verified:fields.filter(k=>facts[k]!==undefined&&facts[k]!==null).map(k=>`${k}=${String(facts[k])}`).join('; '),observed_at:'',valid_until:'',review_result:'',notes:'',evidence_ref:''});
        if(mapped){summary.target_count++;summary.priority_counts[priority]=(summary.priority_counts[priority]??0)+1;for(const f of fields)summary.field_counts[f]=(summary.field_counts[f]??0)+1;}
        else summary.reference_count++;
    }
    for(const edge of edges){if(edge.kind==='street'||edge.pedestrian_access!==true)continue;const [lng,lat]=pointAt(edge.geometry,.5);
        const priority=edge.is_crossing||edge.has_steps||edge.has_kerb_ramp===false||edge.world?.structure==='bridge'||edge.world?.structure==='tunnel'||edge.world?.structure==='indoor'?'P1 crossing / level / barrier':'P2 ordinary footpath';
        push(priority,edge.is_crossing?'crossing':'path',edge.id,edge.name||`Mapped path ${edge.id}`,lat,lng,edge.osm_way_id?`https://www.openstreetmap.org/way/${edge.osm_way_id}`:'',pathSurveyFields(edge),{...edge,opening_hours:edge.world?.openingHours,step_count:edge.world?.stepCount,kerb_height_m:edge.world?.kerbHeight},true,{date:edge.world?.sourceDate,archive:edge.world?.sourceArchive});
    }
    for(const a of walking.assets){const type=a.kind==='entrance'?'entrance':'facility',priority=a.kind==='entrance'||a.kind==='transit'||a.edge_id===null&&a.parent_id?'P1 access / entrance':'P3 destination / amenity';
        // GTFS-only approach points are useful survey references, but not
        // database assets to which an authorised reviewer can attach evidence.
        push(priority,type,a.id,a.name,a.lat,a.lng,a.source_ref,facilitySurveyFields(a),a.properties,mappedAssets.has(a.id),{date:a.properties.map_snapshot,archive:a.properties.map_archive});
    }
    rows.sort((a,b)=>a.priority.localeCompare(b.priority)||a.label.localeCompare(b.label)||a.target_id.localeCompare(b.target_id));
    return {summary,rows,csv:surveyColumns.join(',')+'\n'+rows.map(row=>surveyColumns.map(key=>safeCsv(row[key])).join(',')).join('\n')+'\n'};
}
