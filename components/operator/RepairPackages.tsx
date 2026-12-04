'use client';

import { useState } from 'react';
import type { PlanningSnapshot } from '@/lib/planning-dispatch';
import { ESSENTIAL_TYPES, type EssentialType, type RepairPriority, type RepairRequest, type RepairResult } from '@/lib/repair-optimizer';
import type { RepairScenario } from '@/lib/maintenance-impact';
import { PROFILES, type Profile } from '@/lib/routing';
import type { StartPoint } from '@/lib/start-points';
import { usePlannerResult } from '@/lib/use-planner';
import ReachComparison from './ReachComparison';

const control='mt-1 block min-h-11 w-full rounded-lg border border-slate-400 bg-white px-3 text-sm';
const myr=(amount:number)=>new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(amount);
const decimal=(n:number)=>n.toLocaleString('en-MY',{maximumFractionDigits:2});
function amount(text:string){return /^\d+(?:\.\d{1,2})?$/.test(text)&&Number.isSafeInteger(Math.round(Number(text)*100))?Number(text):null;}
function toggle<T>(values:T[],value:T){return values.includes(value)?values.filter(v=>v!==value):[...values,value];}

export default function RepairPackages({snapshot,starts,start,profile,projects,minutes,departure}:{snapshot:PlanningSnapshot;starts:StartPoint[];start:StartPoint;profile:Profile;projects:RepairScenario[];minutes:number;departure:string|null}) {
    const [budget,setBudget]=useState('');
    const [costs,setCosts]=useState<Record<string,string>>({});
    const [otherProfiles,setOtherProfiles]=useState<Profile[]>([]);
    const [otherStarts,setOtherStarts]=useState<string[]>([]);
    const [priority,setPriority]=useState<RepairPriority>('essentials');
    const [controlled,setControlled]=useState(false);
    const [types,setTypes]=useState<EssentialType[]>(Object.keys(ESSENTIAL_TYPES) as EssentialType[]);
    const [query,setQuery]=useState('');
    const [placeIds,setPlaceIds]=useState<string[]>([]);
    const [last,setLast]=useState('');
    const [groupIndex,setGroupIndex]=useState(0);
    const request:RepairRequest={
        budget:amount(budget)??0, projects:projects.map(s=>({scenario:s,cost:amount(costs[s.id]??'')})),
        origins:[start,...starts.filter(s=>s.id!==start.id&&otherStarts.includes(s.id))].slice(0,3),
        profiles:[profile,...otherProfiles.filter(p=>p!==profile)],priority,minutes,departure_at:departure??'',
        essentialTypes:types,essentialIds:placeIds,controlledCrossings:controlled,
    };
    const valid=amount(budget)!==null && !!departure && projects.some(p=>amount(costs[p.id]??'')!==null)
        && projects.every(p=>!costs[p.id]||amount(costs[p.id])!==null);
    const key=JSON.stringify(request);
    const calculation=usePlannerResult<RepairResult>(valid&&last===key?snapshot:null,valid&&last===key?{type:'optimize',request}:null);
    const result=calculation.result, best=result?.winner, group=best?.groups[groupIndex]??best?.groups[0];
    const label=(id:string)=>projects.find(p=>p.id===id)?.name??id;
    const search=query.trim().toLowerCase();
    const matches=search?snapshot.walking.assets.filter(a=>a.kind!=='entrance'&&a.name.toLowerCase().includes(search)).slice(0,12):[];
    return <section aria-label="Budget and repair packages" className="space-y-4 rounded-xl border border-slate-300 p-4">
        <h3 className="text-lg font-bold">Build a repair package</h3>
        <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-bold">Available budget (MYR)<input inputMode="decimal" className={control} value={budget} onChange={e=>setBudget(e.target.value)} placeholder="Enter budget"/></label>
            <label className="text-sm font-bold">Investment priority<select className={control} value={priority} onChange={e=>setPriority(e.target.value as RepairPriority)}>
                <option value="essentials">Reach essential services</option><option value="mobility">Extend access and reduce walking time</option><option value="comfort">Add rest, shelter and shade</option>
            </select></label>
        </div>
        {!projects.length?<p className="text-sm">Choose a mapped project above to enter its actual cost or your estimate.</p>:
        <fieldset><legend className="font-bold text-sm">Project costs (MYR)</legend><p className="text-sm">Use your quote or estimate. Leave an unknown cost blank to exclude that project from budget ranking.</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">{projects.map(p=><label className="block text-sm" key={p.id}>{p.name} · {p.kind.replaceAll('_',' ')}<input inputMode="decimal" className={control} value={costs[p.id]??''} onChange={e=>setCosts({...costs,[p.id]:e.target.value})} placeholder="Unknown cost"/></label>)}</div>
        </fieldset>}
        <details className="rounded-lg border border-slate-200 p-3"><summary className="min-h-9 cursor-pointer font-bold">Include more people, origins or essential places</summary>
            <div className="space-y-4 pt-2 text-sm">
                <fieldset><legend className="font-bold">Compare with {PROFILES[profile].label}</legend><div className="flex flex-wrap gap-x-4">{(Object.keys(PROFILES) as Profile[]).filter(p=>p!==profile).map(p=><label className="flex min-h-11 items-center gap-2" key={p}><input type="checkbox" checked={otherProfiles.includes(p)} onChange={()=>setOtherProfiles(toggle(otherProfiles,p))}/>{PROFILES[p].label}</label>)}</div></fieldset>
                <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={controlled} onChange={e=>setControlled(e.target.checked)}/>Require a marked or signalised crossing for every profile</label>
                <label className="block font-bold">Additional starting points (up to two)<select className={control} value="" onChange={e=>e.target.value&&setOtherStarts([...otherStarts.filter(k=>k!==start.id),e.target.value])} disabled={request.origins.length>=3}><option value="">Add a starting point</option>{starts.filter(s=>s.id!==start.id&&!otherStarts.includes(s.id)).map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
                {request.origins.slice(1).map(s=><button type="button" className="min-h-11 underline mr-3" key={s.id} onClick={()=>setOtherStarts(otherStarts.filter(v=>v!==s.id))}>Remove {s.label}</button>)}
                <fieldset><legend className="font-bold">Services to prioritize</legend><div className="flex flex-wrap gap-x-4">{Object.entries(ESSENTIAL_TYPES).map(([id,name])=><label key={id} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={types.includes(id as EssentialType)} onChange={()=>setTypes(toggle(types,id as EssentialType))}/>{name}</label>)}</div></fieldset>
                <label className="block font-bold">Prioritize an individual destination<input className={control} type="search" placeholder="Search mapped places" value={query} onChange={e=>setQuery(e.target.value)}/></label>
                {search&&<ul>{matches.map(a=><li key={a.id}><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={placeIds.includes(a.id)} onChange={()=>setPlaceIds(toggle(placeIds,a.id))}/>{a.name} · {a.kind}</label></li>)}{!matches.length&&<li>No matching mapped place.</li>}</ul>}
                {placeIds.map(id=><button key={id} type="button" className="mr-3 min-h-11 underline" onClick={()=>setPlaceIds(placeIds.filter(p=>p!==id))}>Remove {snapshot.walking.assets.find(a=>a.id===id)?.name??id}</button>)}
            </div>
        </details>
        <button type="button" className="min-h-11 rounded-xl bg-[#842332] px-5 py-2 font-bold text-white disabled:opacity-50" disabled={!valid||calculation.pending} onClick={()=>{setGroupIndex(0);setLast(key);}}>{calculation.pending?'Evaluating repair packages…':'Find the best repair package'}</button>
        {!valid&&<p className="text-sm">Enter a budget and at least one project cost, using up to two decimal places, and choose a valid scenario time.</p>}
        {calculation.pending&&<p role="status">Comparing the combined projects for each origin and walking profile.</p>}
        {calculation.error&&<p role="alert">{calculation.error}</p>}
        {best&&result&&group&&<div className="space-y-3" aria-live="polite">
            <h4 className="font-bold text-lg">Recommended package</h4>
            <div className="rounded-xl bg-emerald-50 p-4">
                <p className="font-bold">{best.projectIds.length?best.projectIds.map(label).join(' + '):'Keep the budget unallocated'}</p>
                <p className="text-sm">{myr(best.cost)} allocated · {myr(best.unspent)} available · {result.distinctGains} distinct newly reachable places across the evaluated groups.</p>
                {best.projectIds.length>0&&<ul className="mt-2 text-sm">{best.projectIds.map(id=><li key={id}>{label(id)} · {projects.find(s=>s.id===id)?.kind.replaceAll('_',' ')} · {myr(amount(costs[id])!)}</li>)}</ul>}
                <p className="mt-2 text-sm">{result.method==='exact'?'Exact search of all feasible priced packages.':'Bounded search. Other feasible combinations may score higher.'} {result.evaluated} packages evaluated, including the current network. Model score {decimal(best.score)}{best.pointsPerThousand===null?'':` · ${decimal(best.pointsPerThousand)} points per RM1,000`}.</p>
            </div>
            {[[result.unknown,'Missing a cost'],[result.overBudget,'Above budget individually'],[result.invalid,'Outside the available model']].map(([ids,title])=>(ids as string[]).length>0&&<p className="text-sm" key={String(title)}>{title} — {(ids as string[]).map(label).join(', ')}</p>)}
            <label className="block text-sm font-bold">Compare before and after for<select className={control} value={groupIndex} onChange={e=>setGroupIndex(Number(e.target.value))}>{best.groups.map((g,i)=><option key={i} value={i}>{g.originLabel} · {PROFILES[g.profile].label}</option>)}</select></label>
            <ReachComparison before={group.beforeLines} after={group.afterLines} origin={group.origin} beforeCount={group.before} afterCount={group.after}/>
            <table className="w-full text-left text-sm"><caption className="text-left font-bold mb-2">Within {minutes} minutes of {group.originLabel}</caption><thead><tr><th scope="col">Measure</th><th scope="col">Current</th><th scope="col">Proposed</th></tr></thead><tbody>{
                [['Reachable places',group.before,group.after],['Essential services',group.essentialBefore,group.essentialAfter],['Reachable network (m)',group.beforeMetrics.full_path_m,group.afterMetrics.full_path_m],['Rest opportunities',group.beforeMetrics.rest_places,group.afterMetrics.rest_places],['Roof cover (m)',group.beforeMetrics.roof_m,group.afterMetrics.roof_m],['Modelled shade (m)',group.beforeMetrics.shade_m,group.afterMetrics.shade_m],['Unknown shade (m)',group.beforeMetrics.unknown_shade_m,group.afterMetrics.unknown_shade_m],['Network missing current access checks (m)',group.uncheckedBefore,group.uncheckedAfter]].map(([name,b,a])=><tr key={name} className="border-t border-slate-200"><th scope="row" className="py-1 pr-2 font-medium">{name}</th><td>{b}</td><td>{a}</td></tr>)}</tbody></table>
            <p className="text-sm">{group.shorter} existing destinations at least 30 seconds quicker. Net time saved across common destinations is {decimal(group.minutesSaved)} min.</p>
            {group.gained.length>0&&<details><summary className="cursor-pointer min-h-11 font-bold">Newly reachable places ({group.gained.length})</summary><ul className="text-sm">{group.gained.map(p=><li key={p.id}>{p.name} · {Math.ceil(p.minutes)} min{group.essentials.some(e=>e.id===p.id)?' · essential':''}</li>)}</ul></details>}
            {group.lost.length>0&&<p className="text-sm">Outside this scenario’s catchment after the change — {group.lost.map(p=>p.name).join(', ')}.</p>}
            <details><summary className="cursor-pointer min-h-11 font-bold">Other packages and ranking method</summary>
                <ul className="text-sm">{result.alternatives.map(alt=><li className="py-1" key={alt.projectIds.join('|')}>{alt.projectIds.map(label).join(' + ')||'Keep current network'} · {myr(alt.cost)} · score {decimal(alt.score)}</li>)}</ul>
                <p className="text-sm">Every origin and profile has an equal vote. Changes in essential access, destination reach, connected path length, time, seats, shelter and shade contribute to the score. Gains are scaled against each group’s starting access. The chosen priority increases its weight. Ties favour lower cost, then fewer projects.</p>
            </details>
            <p className="text-sm text-slate-600">These are hypothetical network results based on mapped access and the selected time. Missing access measurements, opening hours, land permissions and design feasibility need a site check. Counts describe destinations and opportunities rather than people served. A reachable seat may still need a usability check.</p>
        </div>}
    </section>;
}
