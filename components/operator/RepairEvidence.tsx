'use client';

import { useEffect,useState } from 'react';
import type {FormEvent} from 'react';
import Link from 'next/link';
import {readCaseEvidence,updateRepairCase,type CaseEvidence} from '@/lib/api';
import type {PilotId} from '@/lib/pilots';
import type {MaintenanceDefect} from '@/lib/types';
import type {WalkingAsset} from '@/lib/walking';
import {physicalRepair,repairField,observedJourneyChange} from '@/lib/repair-evidence';

const fieldClass='block my-1 min-h-11 max-w-full w-full border rounded px-2 bg-white';
const date=(value?:string|null)=>value?new Date(value).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):'—';

export default function RepairEvidence({report,area,access,canReview,assets,related,onChange}:{
    report:MaintenanceDefect;area:PilotId;access:string;canReview:boolean;assets:WalkingAsset[];related:MaintenanceDefect[];onChange:()=>void;
}){
    const id=String(report.id);
    const [data,setData]=useState<CaseEvidence|null>(null);
    const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
    const [search,setSearch]=useState('');
    useEffect(()=>{
        let current=true;
        readCaseEvidence(id,area,access).then(value=>{if(current){setData(value);setError('');}}).catch(reason=>{if(current)setError(String(reason.message));});
        return ()=>{current=false;};
    },[id,area,access,report.checked_at,report.work_completed_at,report.fixed_at,revision]);
    async function save(action:'journey-checks'|'duplicate',body:unknown){
        setMessage('');setError('');setBusy(true);
        try{
            await updateRepairCase(id,area,access,action,body);
            setMessage(action==='duplicate'?'Reports linked. The original case remains open.':'Witnessed walk saved.');
            setRevision(n=>n+1);onChange();
        }catch(reason){setError(reason instanceof Error?reason.message:'Could not save.');}finally{setBusy(false);}
    }
    function submit(event:FormEvent<HTMLFormElement>){
        event.preventDefault();
        const fields=new FormData(event.currentTarget);
        const phase=report.after_observation_id?'after':'before';
        const baseline=data?.checks.filter(row=>row.phase==='before')[Number(fields.get('baseline'))];
        const endpoints=phase==='after'&&baseline?{origin_id:baseline.origin_id,destination_id:baseline.destination_id,profile:baseline.profile,budget_min:baseline.budget_min}:
            {origin_id:fields.get('origin'),destination_id:fields.get('destination'),profile:fields.get('profile'),budget_min:Number(fields.get('budget'))};
        const local=String(fields.get('observed'));
        void save('journey-checks',{...endpoints,phase,outcome:fields.get('outcome'),observed_at:new Date(local+'+08:00').toISOString(),source_ref:fields.get('reference')});
    }
    const physical=physicalRepair(report.kind),field=repairField(report);
    const matched=observedJourneyChange(data?.checks??[]);
    const samples=data?.checks.filter(row=>row.phase==='before')??[];
    const candidates=search.trim()?assets.filter(a=>a.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0,100):assets.slice(0,100);
    return <section aria-label="Case evidence" className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-sm">
        <h4 className="font-bold">Case evidence</h4>
        {error&&<p role="alert" className="text-red-800">{error}</p>}{message&&<p role="status">{message}</p>}
        {!data&&!error&&<p role="status">Loading case evidence…</p>}
        {data&&<>
            {physical&&field&&<p>Inspect <strong>{field.replaceAll('_',' ')}</strong> on the selected {data.target.type}. Record a site visit with a field sheet reference before work. Recheck this condition after completion.</p>}
            <Link className="inline-flex items-center min-h-11 font-bold underline" href={`/verification?area=${area}&type=${data.target.type}&target=${data.target.id}#evidence`}>Open field observation form</Link>
            {report.work_completed_at&&<p>Work logged {date(report.work_completed_at)} MYT. {report.after_observation_id?'Reinspection recorded.':'Routing keeps the verified restriction until reinspection.'}</p>}
            {data.observations.map(record=><p key={record.id}><strong>{record.id===report.after_observation_id?'After work':'Before work'} · record #{record.id}</strong><br/>
                {date(record.observed_at)} MYT · {record.reviewer} · {field?.replaceAll('_',' ')} {String(field?record.attributes[field]:'')} · expires {date(record.valid_until)} MYT{record.source_ref&&` · ${record.source_ref}`}</p>)}
            {canReview&&!report.checked_at&&related.filter(row=>Number(row.id)<Number(report.id)).map(row=><button key={row.id} disabled={busy} className="block min-h-11 underline"
                onClick={()=>void save('duplicate',{original_id:String(row.id)})}>Link repeat report to open case #{row.id}</button>)}
            {physical&&report.checked_at&&!report.dismissed_at&&<details>
                <summary className="min-h-11 cursor-pointer py-2 font-bold">Witnessed journeys ({matched.matched} paired)</summary>
                <p>Repeat the same public endpoints, walking profile and time budget before and after work with an authorised observer. Record a blocked approach if it can be observed without attempting the barrier.</p>
                {matched.matched>0?<p><strong>{matched.gained.length} newly reached · {matched.lost.length} newly blocked</strong> across {matched.matched} matched journeys. Each origin and profile is counted separately.</p>:<p>No paired field walks recorded.</p>}
                {data.checks.map(c=><p className="mt-2" key={[c.phase,c.origin_id,c.destination_id,c.profile,c.budget_min].join('/')}><strong>{c.phase==='before'?'Before':'After'} · {c.outcome}</strong> · {c.origin_name} → {c.destination_name} · {c.profile}, {c.budget_min} min · {date(c.observed_at)} MYT · {c.source_ref}</p>)}
                {canReview&&(!report.work_completed_at&&!report.fixed_at || !!report.after_observation_id&&samples.length>0)&&<form className="mt-3 space-y-2" onSubmit={submit}>
                    {report.after_observation_id?<label>Repeat a baseline journey<select className={fieldClass} name="baseline" required>{samples.map((c,i)=><option key={i} value={i}>{c.origin_name} → {c.destination_name} · {c.profile}, {c.budget_min} min</option>)}</select></label>:<>
                    <label>Find public places<input value={search} onChange={e=>setSearch(e.target.value)} className={fieldClass} placeholder="Filter mapped names"/></label>
                    {(['origin','destination'] as const).map(name=><Endpoint key={name} name={name} options={candidates} all={assets}/>)}
                    <label>Walking profile<select name="profile" className={fieldClass}><option value="wheelchair">Wheelchair</option><option value="everyday">Everyday</option></select></label>
                    <label>Walking time budget (min)<input name="budget" className={fieldClass} type="number" required min="1" max="120" defaultValue="10"/></label></>}
                    <label>Observation time (Malaysia)<input type="datetime-local" step="1" name="observed" required className={fieldClass}/></label>
                    <label>Observed outcome<select name="outcome" required defaultValue="" className={fieldClass}><option disabled value="">Choose observed outcome</option><option value="blocked">Journey could not be completed within budget</option><option value="reached">Destination reached within budget</option></select></label>
                    <label>Field sheet reference<input name="reference" required maxLength={160} className={fieldClass} placeholder="Use a reference without participant names"/></label>
                    <button disabled={busy} className="min-h-11 font-bold underline">Save witnessed walk</button>
                </form>}
            </details>}
        </>}
    </section>;
}

function Endpoint({name,options,all}:{name:'origin'|'destination';options:WalkingAsset[];all:WalkingAsset[]}){
    const [value,setValue]=useState('');
    const chosen=all.find(a=>a.id===value), choices=chosen&&!options.some(a=>a.id===value)?[chosen,...options]:options;
    return <label>{name==='origin'?'Start':'Destination'}<select required name={name} value={value} onChange={e=>setValue(e.target.value)} className={fieldClass}>
        <option value="" disabled>Select a mapped place</option>{choices.map(a=><option value={a.id} key={a.id}>{a.name} · {a.kind} #{a.id}</option>)}</select></label>;
}
