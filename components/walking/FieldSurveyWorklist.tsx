'use client';
import { useEffect,useState } from 'react';
import type { PilotId } from '@/lib/pilots';
import { sitePath } from '@/lib/site';

type Summary={version:1;area:PilotId;dataset_id:string;network_date:string|null;target_count:number;reference_count:number;priority_counts:Record<string,number>;field_counts:Record<string,number>;source_only:true};
export default function FieldSurveyWorklist({area}:{area:PilotId}){
    const [result,setResult]=useState<Summary|null>(null);
    const [loaded,setLoaded]=useState(false);
    const [open,setOpen]=useState(false);
    useEffect(()=>{if(!open)return;const controller=new AbortController();fetch(sitePath(`/map-area/${area}-field-worklist.json`),{signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json() as Promise<Summary>;}).then(data=>{if(data.area===area&&data.version===1&&!controller.signal.aborted){setResult(data);setLoaded(true);}}).catch(()=>{if(!controller.signal.aborted)setLoaded(true);});return()=>controller.abort();},[area,open]);
    const data=result?.area===area?result:null;
    return <details className="rounded-xl border-2 border-slate-300 bg-white p-3 text-slate-900" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
        <summary className="min-h-9 cursor-pointer font-bold">Plan a field survey</summary>
        <div className="space-y-3 pt-2 text-sm"><p>Start with crossings, barriers and level connections, then ordinary paths, entrances and amenities. Download the real target IDs and relevant observation fields; an unchecked target is not a confirmed defect.</p>
            {data?<><p><strong>{data.target_count.toLocaleString()} mapped targets</strong> · network date {data.network_date?.slice(0,10)??'not supplied'}. This is a source-only worklist, not live verification progress.</p>
                {data.reference_count>0&&<p className="text-xs">Also includes {data.reference_count.toLocaleString()} transit reference entries. Map the actual entrances or boarding points before attaching verified observations to them.</p>}
                <ul className="space-y-2">{Object.entries(data.priority_counts).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=><li key={key} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2"><span>{key}</span><strong>{value.toLocaleString()}</strong></li>)}</ul>
                <details><summary className="min-h-10 cursor-pointer font-semibold">Check counts by field</summary><dl className="grid gap-1">{Object.entries(data.field_counts).sort((a,b)=>b[1]-a[1]).map(([key,count])=><div className="flex justify-between gap-2" key={key}><dt>{key.replaceAll('_',' ')}</dt><dd>{count.toLocaleString()}</dd></div>)}</dl></details></>:<p role="status">{loaded?'The checklist summary is unavailable.':'Loading the public worklist…'}</p>}
            <div className="flex flex-wrap gap-3 font-semibold underline"><a href={sitePath(`/map-area/${area}-field-worklist.csv`)} download className="inline-flex min-h-11 items-center">Field checklist CSV</a><a href={sitePath(`/map-area/${area}-survey-gaps.geojson`)} download className="inline-flex min-h-11 items-center">Geometry gap map (GeoJSON)</a></div>
            <p className="text-xs">Use the CSV in a spreadsheet or the geometry gap file in QGIS/QField. Record observation dates, source IDs, measurement method and recheck date. Use the authorised verification workspace to add checked facts; exporting a list never changes the walking database.</p>
        </div>
    </details>;
}
