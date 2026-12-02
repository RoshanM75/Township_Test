import 'server-only';
import {getPool} from './postgres.ts';
import {RequestError,validateReportId} from './validation.ts';
import {pilotContext} from './pilots.ts';
import {validRecommendation,validVenueFacts,type Contribution} from '../discovery-contributions.ts';
import type {PilotId} from '../pilots.ts';
import {QUEST_TAGS,type PublishedPlace,type VenueFacts,type QuestTag} from '../discovery-data.ts';

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw new RequestError('Provide a JSON object.');return v as Record<string,unknown>;};
const validate=<T,>(fn:()=>T):T=>{try{return fn();}catch(e){throw new RequestError(e instanceof Error?e.message:'Invalid details.');}};
const reference=(v:unknown)=>{if(typeof v!=='string'||v.trim().length<3||v.length>300)throw new RequestError('Record a source or operator verification reference.');return v.trim();};
export async function publishedPlaces(area:PilotId){
    const context=await pilotContext(area),{rows}=await getPool().query<Contribution>(`SELECT asset_id::text,kind,rating,tags,facts,reviewed_at,review_reference
        FROM discovery_contributions WHERE area_id=$1 AND dataset_id=$2 AND status='approved' AND valid_until>NOW()
        ORDER BY reviewed_at ASC,id ASC`,[area,context.dataset_id]);
    const published=new Map<string,PublishedPlace>(),sums=new Map<string,number>();
    for(const row of rows){
        const p=published.get(row.asset_id)??{asset_id:row.asset_id};
        if(row.kind==='recommendation'&&row.rating!==null){
            const rating=p.rating??{count:0,average:0,tags:{} as Partial<Record<QuestTag,number>>};
            rating.count++;sums.set(p.asset_id,(sums.get(p.asset_id)??0)+row.rating);rating.average=Math.round(sums.get(p.asset_id)!/rating.count*10)/10;
            for(const tag of row.tags)if(QUEST_TAGS.includes(tag))rating.tags[tag]=(rating.tags[tag]??0)+1;p.rating=rating;
        }else if(row.kind==='directory'){
            p.facts={...p.facts,...row.facts};p.fact_dates??={};
            for(const key of Object.keys(row.facts) as (keyof VenueFacts)[])p.fact_dates[key]=new Date(row.reviewed_at!).toISOString();
            // Reviewer notes remain private; only a valid public source URL is exported.
            if(row.review_reference?.match(/^https:\/\//))p.source_ref=row.review_reference;
        }
        published.set(p.asset_id,p);
    }
    return {dataset_id:context.dataset_id,places:[...published.values()].flatMap(p=>{
        if(p.rating&&p.rating.count<3)delete p.rating;
        return p.rating||p.facts?[p]:[];
    })};
}
export async function placeContribution(area:PilotId,body:unknown,directory=false){
    const v=object(body),context=await pilotContext(area);
    if(v.dataset_id!==context.dataset_id)throw new RequestError('The map changed. Refresh before submitting.',409);
    if(!uuid(v.submission_id))throw new RequestError('Choose a valid submission ID.');
    const id=validateReportId(typeof v.asset_id==='string'?v.asset_id:'');
    const result=await getPool().query('SELECT id FROM walking_assets WHERE area_id=$1 AND id=$2 AND kind=\'destination\'',[area,id]);
    if(!result.rowCount)throw new RequestError('That public destination was not found in this area.',404);
    const fields=directory?{rating:null,tags:[],facts:validate(()=>validVenueFacts(v.facts)),ref:reference(v.reference)}:
        {...validate(()=>validRecommendation(v)),facts:{},ref:null};
    const {rows}=await getPool().query(`INSERT INTO discovery_contributions(submission_id,area_id,dataset_id,asset_id,kind,rating,tags,facts,status,reviewed_at,valid_until,review_reference)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,CASE WHEN $9='approved' THEN NOW() END,
        CASE WHEN $9='approved' THEN NOW()+INTERVAL '90 days' END,$10)
        ON CONFLICT (submission_id) DO NOTHING RETURNING id,status`,[v.submission_id,area,context.dataset_id,id,directory?'directory':'recommendation',
        fields.rating,JSON.stringify(fields.tags),JSON.stringify(fields.facts),directory?'approved':'pending',fields.ref]);
    if(rows[0])return rows[0];
    const existing=await getPool().query('SELECT id,status FROM discovery_contributions WHERE submission_id=$1 AND area_id=$2 AND dataset_id=$3 AND asset_id=$4 AND kind=$5',
        [v.submission_id,area,context.dataset_id,id,directory?'directory':'recommendation']);
    if(!existing.rowCount)throw new RequestError('That submission belongs to another record.',409);
    return existing.rows[0];
}
export async function queuePlaces(area:PilotId){
    const context=await pilotContext(area);
    const {rows}=await getPool().query<Contribution>(`SELECT d.id,d.asset_id::text,a.name AS place_name,d.kind,d.rating,d.tags,d.facts,d.status,
        d.created_at,d.reviewed_at,d.valid_until,d.review_reference FROM discovery_contributions d JOIN walking_assets a ON a.id=d.asset_id
        WHERE d.area_id=$1 AND d.dataset_id=$2 ORDER BY (d.status='pending') DESC,d.created_at DESC LIMIT 100`,[area,context.dataset_id]);
    return {dataset_id:context.dataset_id,contributions:rows};
}
export async function reviewPlace(area:PilotId,body:unknown){
    const v=object(body),context=await pilotContext(area);
    if(!uuid(v.id)||!['approve','dismiss'].includes(String(v.action)))throw new RequestError('Choose a valid review action.');
    const state=v.action==='approve'?'approved':'dismissed',ref=reference(v.reference);
    const {rows}=await getPool().query(`UPDATE discovery_contributions SET status=$1,reviewed_at=NOW(),review_reference=$2,valid_until=CASE WHEN $1='approved' THEN NOW()+INTERVAL '180 days' ELSE NULL END
        WHERE id=$3 AND area_id=$4 AND dataset_id=$5 AND status='pending' RETURNING id,status`,[state,ref,v.id,area,context.dataset_id]);
    if(!rows.length)throw new RequestError('That pending contribution was not found in this area.',404);
    return rows[0];
}
