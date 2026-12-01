'use client';
import {useState} from 'react';
import {Star,CheckCircle2,Send} from 'lucide-react';
import {QUEST_TAGS,type QuestTag} from '@/lib/discovery-data';
import {QUEST_TAG_NAMES} from '@/lib/discovery-contributions';
import {submitRecommendation} from '@/lib/discovery-api';
import {IS_PAGES_PREVIEW} from '@/lib/site';
import type {PilotId} from '@/lib/pilots';
import type {WalkingAsset} from '@/lib/walking';

export default function PlaceRecommendation({area,dataset,asset}:{area:PilotId;dataset:string|undefined;asset:WalkingAsset}){
    const [rating,setRating]=useState(0),[tags,setTags]=useState<QuestTag[]>([]),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[sent,setSent]=useState(false);
    const [submission]=useState(()=>crypto.randomUUID());
    const count=Number(asset.properties.discovery_review_count??0),average=Number(asset.properties.discovery_rating??0);
    async function send(){
        if(!dataset||!rating||busy||sent||IS_PAGES_PREVIEW)return;setBusy(true);setStatus('');
        try{await submitRecommendation(area,{asset_id:asset.id,dataset_id:dataset,submission_id:submission,rating,tags});setSent(true);setStatus('Thanks — your recommendation is awaiting review. It is not an accessibility check.');}
        catch(e){setStatus(e instanceof Error?e.message:'Could not send. Try again.');}finally{setBusy(false);}
    }
    return <details className="tg-details tg-quest-feedback">
        <summary><Star size={17} aria-hidden/> Place recommendations <span className="tg-small">{count>=3?average.toFixed(1)+' · '+count+' reviews':count?count+' approved · more needed':'Not rated yet'}</span></summary>
        <div className="tg-stack mt-2">
            {count>=3&&<p className="tg-small">Community rating {average.toFixed(1)} / 5 from {count} approved recommendations.</p>}
            {count>=3&&QUEST_TAGS.some(t=>Number(asset.properties['discovery_tag_'+t])>0)&&<div className="tg-quest-chips">{QUEST_TAGS.filter(t=>Number(asset.properties['discovery_tag_'+t])>0).map(t=><span key={t}>{QUEST_TAG_NAMES[t]} · {String(asset.properties['discovery_tag_'+t])}</span>)}</div>}
            <p className="tg-small">Visited this place? Share a structured recommendation. No name, exact location or walking profile is sent. Report access conditions separately.</p>
            {IS_PAGES_PREVIEW?<p className="tg-small">Shared recommendations are available on the connected server, not this read-only preview.</p>:sent?<p role="status" className="tg-note"><CheckCircle2 size={17} className="inline mr-1" aria-hidden/>{status}</p>:<>
                <div className="tg-rating-stars" role="group" aria-label="Rate your experience">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-pressed={n===rating} aria-label={n+' out of 5'} onClick={()=>setRating(n)}><Star size={26} fill={n<=rating?'currentColor':'none'} aria-hidden/></button>)}</div>
                <div className="tg-quest-chips">{QUEST_TAGS.map(t=><button type="button" key={t} aria-pressed={tags.includes(t)} disabled={!tags.includes(t)&&tags.length>=3} onClick={()=>setTags(old=>old.includes(t)?old.filter(x=>x!==t):[...old,t])}>{QUEST_TAG_NAMES[t]}</button>)}</div>
                <button className="tg-btn" type="button" disabled={!dataset||!rating||busy} onClick={send}><Send size={16} aria-hidden/>{busy?'Sending…':'Submit for review'}</button>
                {status&&<p role="status" className="tg-small">{status}</p>}
            </>}
        </div>
    </details>;
}
