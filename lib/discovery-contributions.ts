import { QUEST_TAGS,type QuestTag,type VenueFacts } from './discovery-data.ts';
import { openingAt } from './verification.ts';
export const QUEST_TAG_NAMES:Record<QuestTag,string>={food:'Good food',value:'Good value',welcoming:'Welcoming',quiet:'Quiet spot',local:'Local favourite',family:'Family friendly'};
export interface Contribution {
    id:string;asset_id:string;place_name:string;kind:'recommendation'|'directory';rating:number|null;tags:QuestTag[];facts:VenueFacts;
    status:'pending'|'approved'|'dismissed';created_at:string;reviewed_at:string|null;valid_until:string|null;review_reference:string|null;
}
export function validVenueFacts(value:unknown):VenueFacts {
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Provide a directory update.');
    const v=value as Record<string,unknown>,facts:VenueFacts={};
    const allowed=['cuisine','price_min_rm','price_max_rm','opening_hours','free_entry','unit','floor_label','floor_level','local_business','indoor','seating'];
    if(Object.keys(v).some(k=>!allowed.includes(k)))throw Error('Only public venue fields can be updated.');
    for(const key of ['cuisine','opening_hours','unit','floor_label'] as const)if(v[key]!==undefined){
        if(typeof v[key]!=='string'||!v[key].trim()||v[key].length>(key==='opening_hours'?200:100))throw Error('Enter a short value for '+key.replaceAll('_',' ')+'.');
        facts[key]=v[key].trim();
    }
    if(facts.opening_hours&&openingAt(facts.opening_hours,'2026-12-01T04:00:00Z')===null)throw Error('Use supported opening hours such as Mo-Fr 09:00-18:00; Sa 10:00-16:00 or 24/7.');
    for(const k of ['free_entry','local_business','indoor','seating'] as const)if(v[k]!==undefined){if(typeof v[k]!=='boolean')throw Error('Choose yes or no.');facts[k]=v[k];}
    if(v.floor_level!==undefined){if(typeof v.floor_level!=='number'||!Number.isFinite(v.floor_level)||v.floor_level< -20||v.floor_level>150)throw Error('Choose a valid numeric floor.');facts.floor_level=v.floor_level;}
    if(v.price_min_rm!==undefined||v.price_max_rm!==undefined){
        const a=v.price_min_rm,b=v.price_max_rm;
        if(typeof a!=='number'||typeof b!=='number'||!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<a||b>10000)throw Error('Provide a valid minimum and maximum price in RM.');
        facts.price_min_rm=a;facts.price_max_rm=b;
    }
    if(!Object.keys(facts).length)throw Error('Add at least one directory detail.');
    return facts;
}
export function validRecommendation(value:unknown){const v=value as {rating?:unknown;tags?:unknown};
    if(!v||typeof v.rating!=='number'||!Number.isInteger(v.rating)||v.rating<1||v.rating>5)throw Error('Choose a rating from 1 to 5.');
    if(!Array.isArray(v.tags)||v.tags.length>3||v.tags.some(t=>!QUEST_TAGS.includes(t)))throw Error('Choose up to three public recommendation tags.');
    return {rating:v.rating,tags:[...new Set(v.tags)] as QuestTag[]};
}
