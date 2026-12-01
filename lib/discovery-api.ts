import {IS_PAGES_PREVIEW,sitePath} from './site.ts';
import {fetchPublicJSON} from './public-json.ts';
import type {PilotId} from './pilots.ts';
import type {DiscoveryCatalogue,PublishedPlace,VenueFacts,QuestTag} from './discovery-data.ts';
import type {Contribution} from './discovery-contributions.ts';

export async function loadDiscoveryCatalogue(area:PilotId,signal?:AbortSignal){
    const value=await fetchPublicJSON<DiscoveryCatalogue>(sitePath('/map-area/'+area+'-discovery.json'),{signal},true);
    if(value.version!==1||value.area!==area||!value.places||!Array.isArray(value.buildings))throw Error('The discovery data is unavailable.');
    return value;
}
async function request<T>(area:PilotId,method='GET',body?:unknown,key?:string,review=false,signal?:AbortSignal):Promise<T>{
    if(IS_PAGES_PREVIEW)throw Error('Shared place feedback is unavailable in the public preview.');
    const response=await fetch(sitePath('/api/discovery?area='+area+(review?'&review=1':'')),{cache:'no-store',method,signal,
        headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(key?{Authorization:'Bearer '+key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'The place service is unavailable.');return data;
}
export async function loadPublicPlaces(area:PilotId,signal?:AbortSignal){
    if(IS_PAGES_PREVIEW)return {dataset_id:null,places:[] as PublishedPlace[]};
    return request<{dataset_id:string;places:PublishedPlace[]}>(area,'GET',undefined,undefined,false,signal);
}
export const submitRecommendation=(area:PilotId,body:{asset_id:string;dataset_id:string;submission_id:string;rating:number;tags:QuestTag[]})=>
    request<{id:string;status:string}>(area,'POST',body);
export const loadPlaceQueue=(area:PilotId,key:string,signal?:AbortSignal)=>request<{dataset_id:string;contributions:Contribution[]}>(area,'GET',undefined,key,true,signal);
export const publishVenueFacts=(area:PilotId,key:string,body:{asset_id:string;dataset_id:string;submission_id:string;facts:VenueFacts;reference:string})=>request<{id:string;status:string}>(area,'PUT',body,key);
export const reviewRecommendation=(area:PilotId,key:string,body:{id:string;action:'approve'|'dismiss';reference:string})=>request<{id:string;status:string}>(area,'PATCH',body,key);
