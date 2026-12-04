'use client';

import {useEffect,useMemo,useState} from 'react';
import {Building2,Check,ClipboardCheck,Download,FileUp,Search,Star,X} from 'lucide-react';
import {loadGraph,loadWalkingData} from '@/lib/api';
import {loadDiscoveryCatalogue,loadPlaceQueue,publishVenueFacts,reviewRecommendation} from '@/lib/discovery-api';
import type {DiscoveryCatalogue,VenueFacts} from '@/lib/discovery-data';
import {validVenueFacts,QUEST_TAG_NAMES,type Contribution} from '@/lib/discovery-contributions';
import {applyIndoorSurvey} from '@/lib/indoor-survey';
import type {PilotId} from '@/lib/pilots';
import type {WalkingAsset} from '@/lib/walking';
import type {PathEdge} from '@/lib/routing';
import {IS_PAGES_PREVIEW,sitePath} from '@/lib/site';

const input='w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base font-normal text-slate-900';
const button='min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold disabled:opacity-45 inline-flex items-center justify-center gap-2';
const primary=button+' !bg-[#83243c] !text-white !border-[#83243c]';
const card='rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 min-w-0';
const label='flex flex-col gap-1 text-sm font-semibold text-slate-800';
const csv=(cells:unknown[][])=>cells.map(row=>row.map(value=>{
    let v=String(value??'');if(typeof value==='string'&&/^[\s]*[=+@-]/.test(v))v="'"+v;
    return '"'+v.replaceAll('"','""')+'"';
}).join(',')).join('\n')+'\n';
function download(name:string,body:string,type='text/csv;charset=utf-8'){
    const url=URL.createObjectURL(new Blob([body],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const initialFacts={cuisine:'',opening_hours:'',unit:'',floor_label:'',floor_level:'',price_min_rm:'',price_max_rm:'',free_entry:'',local_business:'',indoor:'',seating:''};

export default function DiscoveryAdmin({area,reviewerKey}:{area:PilotId;reviewerKey:string}){
    const [data,setData]=useState<{catalogue:DiscoveryCatalogue;assets:WalkingAsset[];edges:PathEdge[]}>();
    const [error,setError]=useState(''),[queue,setQueue]=useState<Contribution[]>([]),[revision,setRevision]=useState(0);
    const [reference,setReference]=useState(''),[busy,setBusy]=useState(''),[message,setMessage]=useState('');
    const [search,setSearch]=useState(''),[selected,setSelected]=useState(''),[facts,setFacts]=useState(initialFacts);
    const [survey,setSurvey]=useState<{filename:string;value:unknown;catalogue:DiscoveryCatalogue}|null>(null),[surveyError,setSurveyError]=useState('');
    useEffect(()=>{
        const controller=new AbortController();
        Promise.all([loadDiscoveryCatalogue(area,controller.signal),loadWalkingData(area),loadGraph(area)]).then(([catalogue,walking,graph])=>{
            if(controller.signal.aborted)return;
            if(catalogue.dataset_id!==walking.dataset_id&&!(area==='elmina'&&catalogue.counts.places===0))throw Error('Directory and walking graph versions do not match.');
            setData({catalogue:area==='elmina'&&walking.dataset_id?{...catalogue,dataset_id:walking.dataset_id}:catalogue,assets:walking.assets.filter(a=>a.kind==='destination'),edges:graph.edges});
        }).catch(e=>{if(!controller.signal.aborted)setError(e.message??'Directory is unavailable.');});
        return()=>controller.abort();
    },[area]);
    useEffect(()=>{
        if(!reviewerKey||IS_PAGES_PREVIEW)return;
        const controller=new AbortController();
        loadPlaceQueue(area,reviewerKey,controller.signal).then(r=>{if(!controller.signal.aborted)setQueue(r.contributions);})
            .catch(e=>{if(!controller.signal.aborted)setMessage(e.message??'Could not load contributions.');});
        return()=>controller.abort();
    },[area,reviewerKey,revision]);
    const destinations=useMemo(()=>{
        const list=data?.assets.filter(a=>a.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0,50)??[];
        const chosen=data?.assets.find(a=>a.id===selected);return chosen&&!list.some(a=>a.id===selected)?[chosen,...list]:list;
    },[data,search,selected]);
    function exportGaps(){
        if(!data)return;
        const rows:unknown[][]=[['building_id','building_name','point_id','place_or_point','asset_id','level','unit','lat','lng','missing','source','source_date']];
        for(const b of data.catalogue.buildings){
            if(!b.links.length||!b.joins.length)rows.push([b.id,b.name,'','','','','',...b.centre,[!b.links.length?'floor corridors and connectors':'',!b.joins.length?'outdoor entrance connection':''].filter(Boolean).join('; '),b.source_ref,b.source_date]);
            for(const p of b.points.filter(p=>p.kind==='place')){const gaps=[p.floor===null?'floor':'',!p.unit?'unit':'',!p.anchor?'exact door and corridor connection':'',!p.hours?'opening hours':''].filter(Boolean);if(gaps.length)rows.push([b.id,b.name,p.id,p.name,p.asset_id,p.floor,p.unit,...p.coordinates,gaps.join('; '),p.source_ref,p.source_date]);}
        }
        download('townshipgo-'+area+'-indoor-data-gaps.csv',csv(rows));
    }
    function exportVenueGaps(){
        if(!data)return;
        const rows:unknown[][]=[['asset_id','place','category','cuisine','level','unit','opening_hours','price_min_rm','price_max_rm','source','missing']];
        for(const a of data.assets){const m=data.catalogue.places[a.id];if(!m)continue;
            const isFood=['food','restaurant','cafe','fast_food'].some(k=>String(m.category??a.category).includes(k));
            const gaps=[!m.cuisines?.length&&isFood?'cuisine':'',!a.properties.opening_hours?'opening hours':'',isFood?'menu price range':'',m.indoor_required&&!m.anchor_id?'door connection':''].filter(Boolean);
            if(gaps.length)rows.push([a.id,a.name,m.category??a.category,m.cuisines?.join(';'),m.levels?.join(';'),m.unit,a.properties.opening_hours,'','',m.source_ref,gaps.join('; ')]);
        }
        download('townshipgo-'+area+'-venue-data-gaps.csv',csv(rows));
    }
    async function moderate(id:string,action:'approve'|'dismiss'){
        if(!reference.trim()||busy)return;setBusy(id);setMessage('');
        try{await reviewRecommendation(area,reviewerKey,{id,action,reference});setMessage(action==='approve'?'Recommendation approved. Ratings are published after three approved contributions.':'Recommendation dismissed.');setRevision(v=>v+1);}catch(e){setMessage(e instanceof Error?e.message:'Review failed.');}finally{setBusy('');}
    }
    async function publish(){
        if(!data||!selected||!reference.trim()||busy)return;
        setMessage('');setBusy('publish');
        try{
            const raw:Record<string,unknown>={};
            for(const [key,value] of Object.entries(facts)){
                if(!value.trim())continue;
                raw[key]=['floor_level','price_min_rm','price_max_rm'].includes(key)?Number(value):['free_entry','local_business','indoor','seating'].includes(key)?value==='yes':value;
            }
            const validated:VenueFacts=validVenueFacts(raw);
            await publishVenueFacts(area,reviewerKey,{asset_id:selected,dataset_id:data.catalogue.dataset_id,submission_id:crypto.randomUUID(),facts:validated,reference});
            setMessage('Directory facts published for 90 days. They do not verify a walking connection.');setFacts(initialFacts);setRevision(v=>v+1);
        }catch(e){setMessage(e instanceof Error?e.message:'Directory update failed.');}finally{setBusy('');}
    }
    async function checkSurvey(file:File|undefined){
        setSurvey(null);setSurveyError('');if(!file||!data)return;
        try{if(file.size>10*1024*1024)throw Error('Choose a public floor-plan JSON file smaller than 10 MB.');const value=JSON.parse(await file.text());const updated=applyIndoorSurvey(data.catalogue,data.edges,value);
            setSurvey({filename:file.name,value,catalogue:updated});
        }catch(e){setSurveyError(e instanceof Error?e.message:'Could not validate this file.');}
    }
    if(error)return <p role="alert" className={card}>{error}</p>;
    if(!data)return <p role="status" className={card}>Loading the mapped discovery catalogue…</p>;
    const counts=data.catalogue.counts;
    return <section className="space-y-4">
        <header className={card}><div className="flex items-start gap-3"><span className="rounded-xl bg-indigo-50 p-3 text-indigo-800"><Building2 aria-hidden/></span><div><h2 className="text-xl font-bold tracking-tight">Places & indoor data</h2><p className="mt-1 text-sm text-slate-600">Maintain useful local discovery and public building directories. Route checks are separate from recommendations.</p></div></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[['Building directories',counts.buildings],['Known place floors',counts.floor_places],['Mapped floor changes',counts.transitions],['Mapped shop doors',counts.exact_doors]].map(([l,n])=><div key={l} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><strong className="block text-2xl font-bold text-slate-900">{n}</strong><small className="text-slate-600">{l}</small></div>)}</div>
            <p className="text-xs text-slate-600">Source map {data.catalogue.dataset_id}. Counts describe mapped data, not field-verified coverage.</p>
            <p className="text-sm text-slate-600"><a className="font-semibold underline text-[#83243c]" href={sitePath('/osm-clipper.html')} target="_blank" rel="noreferrer">Prepare a regional OpenStreetMap PBF offline</a> — keeps complete local map geometry and exports smaller files for a versioned source refresh. It does not replace the live graph.</p>
            <div className="flex flex-wrap gap-2"><button className={button} type="button" onClick={exportGaps}><Download size={17}/>Indoor data gaps · CSV</button><button className={button} type="button" onClick={exportVenueGaps}><Download size={17}/>Venue data gaps · CSV</button></div>
        </header>
        <section className={card}><h3 className="font-bold flex items-center gap-2"><FileUp size={20}/>Validate a public floor-plan supplement</h3><p className="text-sm text-slate-600">Import geometry, units and floor labels in the documented JSON format. Only an exact door on an existing mapped same-floor corridor can become a routing anchor. Keep non-public rooms and personal data out of the file.</p>
            <label className={label}>Choose a JSON file <input className={input} type="file" accept="application/json,.json" onChange={e=>void checkSurvey(e.target.files?.[0])}/></label>
            {surveyError&&<p role="alert" className="text-sm font-semibold text-red-800">{surveyError}</p>}
            {survey&&<div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-2 text-sm text-emerald-950"><p className="font-bold flex items-center gap-2"><Check size={18}/>Structure and graph references validated</p><p>{survey.filename} · {survey.catalogue.counts.floor_places} known place floors · {survey.catalogue.counts.exact_doors} exact door anchors after import.</p><p>Confirm the licence and physical observations before publishing this file. This preview has not changed the live map.</p><button className={button} type="button" onClick={()=>download('indoor-survey.json',JSON.stringify(survey.value,null,2),'application/json')}><Download size={16}/>Download staged supplement</button><p className="text-xs">Place in data/{area}/source/indoor-survey.json and rebuild the versioned map.</p></div>}
        </section>
        {!reviewerKey||IS_PAGES_PREVIEW?<p className={card}>{IS_PAGES_PREVIEW?'Shared venue updates and moderation run on the connected server. The coverage exports and floor-plan validator work in this preview.':'Sign in with a verification reviewer or administrator credential to review contributions and publish dated directory details.'}</p>:<>
            <section className={card}><h3 className="font-bold flex gap-2 items-center"><ClipboardCheck size={19}/>Source / review reference</h3><label className={label}>Record a public source or internal inspection reference<input className={input} maxLength={300} value={reference} onChange={e=>setReference(e.target.value)} placeholder="e.g. venue directory, survey record ID"/></label><p className="text-xs text-slate-600">Only HTTPS source links are exposed with approved venue facts. Do not enter personal contact information.</p>{message&&<p role="status" className="rounded-xl bg-slate-100 p-3 text-sm">{message}</p>}</section>
            <section className={card}><h3 className="font-bold flex items-center gap-2"><Star size={20}/>Community recommendations</h3><p className="text-sm text-slate-600">Approve genuine place experiences. Popularity or ratings are not proof of accessibility. At least three approved recommendations are required for a rating to appear.</p>
                {!queue.length&&<p className="text-sm text-slate-600">No contributions loaded.</p>}
                <ul className="space-y-2">{queue.map(item=><li key={item.id} className="rounded-xl border border-slate-200 p-3 space-y-2"><div className="flex items-start justify-between gap-2"><div><p className="font-bold">{item.place_name}</p><p className="text-sm text-slate-600">{item.kind==='directory'?'Directory facts':item.rating+' / 5 · '+item.tags.map(t=>QUEST_TAG_NAMES[t]).join(', ')} · {item.created_at.slice(0,10)}</p></div><span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold">{item.status}</span></div>
                    {item.status==='pending'&&<div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={!!busy||reference.trim().length<3} onClick={()=>void moderate(item.id,'approve')}><Check size={16}/>Approve</button><button type="button" className={button} disabled={!!busy||reference.trim().length<3} onClick={()=>void moderate(item.id,'dismiss')}><X size={16}/>Dismiss</button></div>}</li>)}</ul>
            </section>
            <section className={card}><h3 className="font-bold flex items-center gap-2"><Search size={20}/>Publish venue information</h3><p className="text-sm text-slate-600">Update only information you have permission to publish. Leave unknown fields blank; existing checked values stay unchanged until they expire. Opening hours use OSM syntax.</p>
                <label className={label}>Find a place<input type="search" className={input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Shop, restaurant or public facility"/></label>
                <label className={label}>Destination<select className={input} value={selected} onChange={e=>{setSelected(e.target.value);setFacts(initialFacts);}}><option value="">Choose a mapped destination</option>{destinations.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{([['cuisine','Cuisine (semicolon-separated)'],['opening_hours','Opening hours'],['floor_level','Numeric floor (G = 0)'],['floor_label','Displayed floor label'],['unit','Public shop unit'],['price_min_rm','Typical minimum price (RM)'],['price_max_rm','Typical maximum price (RM)']] as const).map(([k,title])=><label key={k} className={label}>{title}<input className={input} type={k==='floor_level'||k.startsWith('price')?'number':'text'} step="any" value={facts[k]} onChange={e=>setFacts(old=>({...old,[k]:e.target.value}))} placeholder={k==='opening_hours'?'Mo-Fr 09:00-18:00':undefined}/></label>)}
                {([['free_entry','Free public entry'],['local_business','Local independent business'],['indoor','Inside building'],['seating','Seating available']] as const).map(([k,title])=><label key={k} className={label}>{title}<select className={input} value={facts[k]} onChange={e=>setFacts(old=>({...old,[k]:e.target.value}))}><option value="">Unknown / leave unchanged</option><option value="yes">Yes</option><option value="no">No</option></select></label>)}</div>
                <button className={primary} type="button" disabled={!selected||reference.trim().length<3||!!busy} onClick={()=>void publish()}>{busy==='publish'?'Publishing…':'Publish for 90 days'}</button>
                {message&&<p className="text-sm" role="status">{message}</p>}
            </section>
        </>}
    </section>;
}
