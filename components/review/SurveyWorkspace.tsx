'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { loadGraph, loadHazards, loadPilotContext, requestSurveyCheck, type GraphData } from '@/lib/api';
import { createPlannerClient } from '@/lib/planner-client';
import { buildGraph, PROFILES } from '@/lib/routing';
import { IS_PAGES_PREVIEW, sitePath } from '@/lib/site';
import { presetStartPoints, type StartPoint } from '@/lib/start-points';
import { pendingSurveyFields, rankSurveyChecks, surveyAuditHref, surveyExport, surveyScenarios, type SurveyResult, type SurveyTarget, type SurveyTrace } from '@/lib/survey-priority';
import { observationFields } from '@/lib/verification-fields';
import type { PilotId } from '@/lib/pilots';
import type { JourneyPlan, VerificationTarget, WalkingData } from '@/lib/walking';
import type { MaintenanceDefect } from '@/lib/types';
import AssignmentEditor from '@/components/operator/AssignmentEditor';

const SurveyMap=dynamic(()=>import('@/components/map/InteractiveMap'), {ssr:false});
const control='min-h-11 min-w-0 max-w-full w-full rounded-lg border border-slate-400 bg-white px-3 text-sm text-slate-900';
const action='min-h-11 rounded-lg border border-slate-400 bg-white px-3 font-semibold text-slate-900 disabled:opacity-50';
const primary='min-h-11 rounded-lg bg-[#85252b] px-4 font-semibold text-white disabled:opacity-50';
const area='um-campus';
type Observe=(type:VerificationTarget,id:string)=>void;

function exportFile(result:SurveyResult,format:'csv'|'geojson'){
    const body=surveyExport(area,result,format);
    const url=URL.createObjectURL(new Blob([body],{type:format==='csv'?'text/csv;charset=utf-8':'application/geo+json'}));
    const a=document.createElement('a');
    a.href=url; a.download='um-survey-'+result.asOf.slice(0,10)+'.'+format; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
}

function Visit({row,result,reviewerKey,onObserve}:{row:SurveyTarget;result:SurveyResult;reviewerKey?:string;onObserve?:Observe}){
    const fields=observationFields(row.type);
    const label=(key:string)=>fields.find(f=>f.key===key)?.label??key.replaceAll('_',' ');
    const missing=pendingSurveyFields(row);
    const [field,setField]=useState(missing[0].key);
    const [issued,setIssued]=useState<MaintenanceDefect|null>(null);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    async function issue(){
        if(!reviewerKey)return;
        setBusy(true);setError('');
        try{
            const byEdge=row.type==='path'||row.type==='crossing';
            const response=await requestSurveyCheck(area,reviewerKey,{area_id:area,kind:'check_requested',requested_field:field,
                dataset:result.dataset,lat:row.point[0],lng:row.point[1],...(byEdge?{edge_id:Number(row.id)}:{asset_id:row.id})});
            setIssued(response.report);
        }catch(e){setError(e instanceof Error?e.message:'The field check could not be opened.');}
        finally{setBusy(false);}
    }
    return <section className="min-w-0 space-y-3 rounded-xl border border-slate-300 bg-slate-50 p-4" aria-label="Selected survey target">
        <div><h3 className="font-bold">{row.label}</h3><p className="break-words text-sm">{row.type} · {row.id} · {row.point.map(n=>n.toFixed(6)).join(', ')}</p></div>
        <ul className="space-y-1 text-sm" aria-label="Affected sample journeys">{result.outcomes.filter(o=>row.scenarios.includes(o.id)).map(o=><li key={o.id}>
            {o.origin} → {o.destination} · {PROFILES[o.profile].label} · {row.diagnostics.includes(o.id)?'flagged in a no-route diagnostic':'on the calculated route'}
        </li>)}</ul>
        <details open><summary className="min-h-10 cursor-pointer font-semibold">On-site checklist</summary>
            <ul className="space-y-2 text-sm">{row.fields.map(f=><li key={f.key}><strong>{label(f.key)}</strong> · {f.state.replaceAll('-',' ')}
                {f.observed_at&&' · observed '+f.observed_at.slice(0,10)}{f.valid_until&&' · due '+f.valid_until.slice(0,10)}</li>)}</ul>
        </details>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
            {row.source.startsWith('https://')&&<a className="inline-flex min-h-11 items-center underline" href={row.source} target="_blank" rel="noreferrer">View map source</a>}
            <Link className="inline-flex min-h-11 items-center underline" href={surveyAuditHref(area,row.type,row.id,result.dataset)}>Photo-assisted report</Link>
            {onObserve&&<button className={action} onClick={()=>onObserve(row.type,row.id)}>Review target and evidence</button>}
        </div>
        {reviewerKey&&!IS_PAGES_PREVIEW&&<div className="space-y-2 border-t border-slate-300 pt-3 text-sm">
            <label className="grid gap-1 font-medium">Field to assign<select className={control} disabled={busy} value={field} onChange={e=>{setField(e.target.value);setIssued(null);setError('');}}>
                {missing.map(f=><option key={f.key} value={f.key}>{label(f.key)}</option>)}</select></label>
            {!issued&&<button className={action} disabled={busy} onClick={issue}>{busy?'Checking…':'Open field-check assignment'}</button>}
            {issued&&<><p role="status">Field check #{issued.id} · {issued.responsible_team||'Awaiting team assignment'}</p>
                <AssignmentEditor area={area} reviewerKey={reviewerKey} report={issued} onSaved={setIssued}/></>}
            {error&&<p role="alert">{error}</p>}
        </div>}
    </section>;
}

type PilotProps={data:WalkingData;graph?:GraphData|null;reviewerKey?:string;onObserve?:Observe};
function CampusSurvey({data,graph,reviewerKey,onObserve}:PilotProps){
    const [graphData,setGraphData]=useState<GraphData|null>(null);
    const [starts,setStarts]=useState<StartPoint[]>([]);
    const [startId,setStartId]=useState('area-start');
    const [analysis,setAnalysis]=useState<SurveyResult|null>(null);
    const [selected,setSelected]=useState('');
    const [progress,setProgress]=useState('');
    const [error,setError]=useState('');
    const [limit,setLimit]=useState(8);
    const [attempt,setAttempt]=useState(0);
    const [showMap,setShowMap]=useState(false);
    const run=useRef(0);
    const client=useRef<ReturnType<typeof createPlannerClient>|null>(null);
    useEffect(()=>{
        let current=true;
        Promise.all([graph??loadGraph(area),loadPilotContext(area),loadHazards(area)]).then(([g,c,h])=>{
            if(!current)return;
            if(g.source.dataset_id!==data.dataset_id||c.dataset_id!==data.dataset_id)throw Error('The graph and survey records use different releases. Refresh the page.');
            setStarts(presetStartPoints(c,data.assets,buildGraph(g.nodes,g.edges)));
            setGraphData(g);setError('');
            client.current=createPlannerClient({nodes:g.nodes,edges:g.edges,walking:data,hazards:h.hazards},sitePath('/planning-worker/planning-entry.js'));
        }).catch(err=>{if(current)setError(err instanceof Error?err.message:'UM survey data could not be loaded.');});
        return ()=>{current=false;client.current?.close();client.current=null;};
    },[graph,data,attempt]);
    const start=starts.find(s=>s.id===startId)??starts[0];
    async function analyse(){
        if(!start||!graphData||!client.current)return;
        const executing=client.current;
        const id=++run.current;
        const isActive=()=>id===run.current&&client.current===executing;
        const scenarios=surveyScenarios(start,data.assets,data.as_of);
        setAnalysis(null);setError('');setLimit(8);setShowMap(false);
        try{
            const traces:SurveyTrace[]=[];
            for(const scenario of scenarios){
                setProgress('Checking sample journey '+(traces.length+1)+' of '+scenarios.length+'…');
                const plan=await executing.run<JourneyPlan>({type:'journey',input:scenario.input,modes:['direct']});
                if(!isActive())return;
                traces.push({scenario,plan});
            }
            const result=rankSurveyChecks(graphData.edges,data,traces,graphData.source.snapshot_at);
            setAnalysis(result);setSelected(result.pending[0]?.key??'');
        }catch(e){if(isActive())setError(e instanceof Error?e.message:'The survey comparison could not finish.');}
        finally{if(isActive())setProgress('');}
    }
    const shown=useMemo(()=>analysis?.pending.slice(0,limit)??[],[analysis,limit]);
    const selectedRow=shown.find(row=>row.key===selected);
    const pins=useMemo(()=>shown.map((row,i)=>({id:row.key,rank:i+1,lat:row.point[0],lng:row.point[1],severity:'comfort' as const,title:row.label,
        detail:pendingSurveyFields(row).length+' fields to check'})),[shown]);
    return <div className="space-y-4">
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <label className="grid min-w-0 gap-1 text-sm font-semibold">Start of survey corridor<select className={control} value={start?.id??''} disabled={!!progress||!starts.length} onChange={e=>{setStartId(e.target.value);setAnalysis(null);}}>
                {!starts.length&&<option value="">Loading campus map…</option>}{starts.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
            <button className={primary} onClick={analyse} disabled={!starts.length||!!progress||!graphData}>Rank survey visits</button>
        </div>
        <p className="text-sm text-slate-700">Compare 20-minute wheelchair journeys and cane or walker journeys with a rest every five minutes. Each service category contributes its nearest mapped place within 1.2 km. The planner checks the walking connection.</p>
        {progress&&<p role="status">{progress}</p>}{error&&<div role="alert">{error} <button className="min-h-11 px-2 underline" onClick={()=>{setError('');setAttempt(n=>n+1);}}>Reload survey data</button></div>}
        {analysis&&<>
            <p role="status" className="rounded-lg bg-[#f3ebe7] p-3"><strong>{analysis.pending.length} targets need a visit.</strong> {analysis.coverage.current} of {analysis.coverage.fields} relevant fields have current checks, including {analysis.coverage.site} on site. {analysis.coverage.stale} checks have expired.</p>
            <p className="text-sm">Coverage is for {analysis.coverage.targets} targets in this sample. {analysis.outcomes.filter(o=>o.routeFound).length} of {analysis.outcomes.length} profile–destination pairs returned a modelled route. Evidence as of {analysis.asOf.slice(0,10)}.</p>
            <details><summary className="min-h-10 cursor-pointer font-semibold">Sample journeys and priority method</summary>
                <p className="text-sm">Pedestrian graph from OpenStreetMap contributors{analysis.sourceDate?' · '+analysis.sourceDate.slice(0,10):''}. Dataset {analysis.dataset.slice(0,12)}.</p>
                <p className="text-sm">Each different journey adds one point to a target with a missing check. Healthcare or transit, wheelchair journeys, and a barrier identified in a failed search each add one. An expired check or a rest facility adds one point per target. These counts describe this sample. A check can confirm a barrier or reveal a usable connection.</p>
                <ul className="mt-2 space-y-1 text-sm">{analysis.outcomes.map(o=><li key={o.id}>{o.destination} · {o.service} · {PROFILES[o.profile].label} · {o.routeFound?'modelled route':'no matching route'}</li>)}</ul>
            </details>
            {analysis.pending.length>0&&<>
                <div className="flex flex-wrap gap-2"><button className={action} onClick={()=>setShowMap(v=>!v)} aria-expanded={showMap}>{showMap?'Hide survey map':'Show survey map'}</button>
                    <button className={action} onClick={()=>exportFile(analysis,'csv')}>Download ranked CSV</button><button className={action} onClick={()=>exportFile(analysis,'geojson')}>Download survey GeoJSON</button></div>
                {showMap&&<div className="relative h-64 overflow-hidden rounded-lg border border-slate-300" aria-label="Map of ranked survey visits">
                    <SurveyMap localBasemap={sitePath('/map-area/um-campus.geojson')} pins={pins} selectedPinId={selected}
                        onPinSelect={id=>setSelected(String(id))} fitLabel="Show survey visits"/></div>}
                <label className="grid gap-1 text-sm font-semibold">Ranked targets<select className={control} value={selected} onChange={e=>setSelected(e.target.value)}>
                    {shown.map((row,index)=><option key={row.key} value={row.key}>{index+1}. {row.label} · {row.scenarios.length} sample journeys</option>)}</select></label>
                {analysis.pending.length>limit&&<button className={action} onClick={()=>setLimit(n=>n+12)}>Show more survey targets</button>}
                {selectedRow&&<Visit key={selectedRow.key} row={selectedRow} result={analysis} reviewerKey={reviewerKey} onObserve={onObserve}/>}
            </>}
        </>}
        {IS_PAGES_PREVIEW&&<p className="text-sm text-slate-700">Public snapshot. Export a worklist for the field. Team assignments and signed observations are available on the institutional server.</p>}
    </div>;
}

export default function SurveyWorkspace({area:activeArea,data,graph,reviewerKey,onObserve}:{area:PilotId;data:WalkingData|null;graph?:GraphData|null;reviewerKey?:string;onObserve?:Observe}){
    return <section id="survey" className="min-w-0 space-y-3 rounded-2xl border border-slate-300 bg-white p-4 text-slate-900 sm:p-5">
        <h2 className="text-xl font-bold">Prioritise a field visit</h2>
        {activeArea!==area?<><p className="text-sm">Follow real walking connections from a campus starting point to decide which access conditions to check first.</p>
            <Link href="/verification?area=um-campus#survey" className="inline-flex min-h-11 items-center font-semibold underline">Open the Universiti Malaya survey pilot</Link></>:
        data?<CampusSurvey key={data.as_of+':'+(reviewerKey?'staff':'public')} data={data} graph={graph} reviewerKey={reviewerKey} onObserve={onObserve}/>:<p role="status">Loading UM walking records…</p>}
    </section>;
}
