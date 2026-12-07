'use client';

import { useEffect, useState } from 'react';
import { dataPath, IS_PAGES_PREVIEW } from '@/lib/site';
import type { PilotId } from '@/lib/pilots';

type StaffRole = 'surveyor' | 'reviewer' | 'maintenance' | 'admin';
type Staff = { display_name:string; role:StaffRole; institution_id:string };
type StaffAccessEntry = {id:string; occurred_at:string; display_name:string; method:string; resource:string; permission:string};
const changeEvent='townshipgo:staff-session-changed';

async function staffRequest(area:PilotId,method='GET',credential?:string):Promise<Staff|null> {
    const response=await fetch(dataPath('/api/staff/session',area),{method,cache:'no-store',
        credentials:'same-origin',headers:credential?{Authorization:`Bearer ${credential}`}:undefined});
    const result=await response.json();
    if(!response.ok) throw new Error(result.error || 'Staff sign-in is unavailable.');
    return result.staff??null;
}

export function useReviewerKey(area:PilotId='elmina') {
    const [key,setKey]=useState(''), [role,setRole]=useState<StaffRole|null>(null);
    useEffect(()=>{
        if(IS_PAGES_PREVIEW) return;
        let generation=0;
        const refresh=()=>{
            const request=++generation;
            void staffRequest(area).then(staff=>{
                if(request===generation){setRole(staff?.role??null);setKey(staff?'session':'');}
            }).catch(()=>{if(request===generation){setRole(null);setKey('');}});
        };
        try { sessionStorage.removeItem('townshipgo:reviewer-key'); } catch { /* Storage can be disabled. */ }
        refresh();
        const channel=typeof BroadcastChannel==='function'?new BroadcastChannel(changeEvent):null;
        channel?.addEventListener('message',refresh);
        window.addEventListener(changeEvent,refresh);
        return ()=>{generation++;channel?.close();window.removeEventListener(changeEvent,refresh);};
    },[area]);
    // 'session' only signals availability to existing API helpers. The browser
    // sends the actual credential in its HttpOnly cookie.
    return [key,setKey,key?role:null] as const;
}

export default function ReviewerAccess({area='elmina',reviewerKey,onKey}:{
    area?:PilotId;reviewerKey:string;onKey:(value:string)=>void;
}) {
    const [input,setInput]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
    const [activity,setActivity]=useState<StaffAccessEntry[]|null>(null);
    async function inspectAccess() {
        setBusy(true);setError('');
        try {
            const response=await fetch(dataPath('/api/staff/activity',area),{cache:'no-store'});
            const data=await response.json();
            if(!response.ok) throw new Error(data.error || 'Could not load staff access.');
            setActivity(data.entries);
        } catch(e) {setError(e instanceof Error?e.message:'Could not load staff access.');}
        finally {setBusy(false);}
    }
    const [staff,setStaff]=useState<Staff|null>(null);
    useEffect(()=>{
        if(!reviewerKey) return;
        let generation=0;
        const refresh=()=>{
            const request=++generation;
            void staffRequest(area).then(value=>{if(request===generation)setStaff(value);})
                .catch(()=>{if(request===generation)setStaff(null);});
        };
        refresh();
        const channel=typeof BroadcastChannel==='function'?new BroadcastChannel(changeEvent):null;
        channel?.addEventListener('message',refresh);
        return ()=>{generation++;channel?.close();};
    },[reviewerKey,area]);
    async function change(signIn:boolean) {
        setBusy(true);setError('');
        try {
            const actor=await staffRequest(area,signIn?'POST':'DELETE',signIn?input.trim():undefined);
            setInput('');setActivity(null);setStaff(actor);onKey(actor?'session':'');window.dispatchEvent(new Event(changeEvent));
            if(typeof BroadcastChannel==='function') {
                const channel=new BroadcastChannel(changeEvent);channel.postMessage('refresh');channel.close();
            }
        } catch(e) { setError(e instanceof Error?e.message:'Could not update staff access.'); }
        finally { setBusy(false); }
    }
    return <section aria-label="Staff access" className="rounded-xl border border-slate-300 bg-white p-3">
        {reviewerKey?<div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{staff?`${staff.display_name} · ${staff.role}`:'Staff workspace open'}</p>
            <button type="button" disabled={busy} className="min-h-11 underline" onClick={()=>void change(false)}>Sign out</button>
        </div>:<form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();void change(true);}}>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold">Individual staff credential
                <input required type="password" autoComplete="current-password" maxLength={128} className="min-h-11 rounded-lg border border-slate-400 px-3"
                    value={input} onChange={e=>setInput(e.target.value)}/>
            </label>
            <button className="min-h-11 rounded-lg bg-slate-800 px-4 font-semibold text-white" disabled={busy} type="submit">{busy?'Signing in…':'Sign in'}</button>
        </form>}
        {staff?.role==='admin' && reviewerKey && <div className="mt-2">
            <button type="button" className="min-h-11 underline" disabled={busy} onClick={()=>void inspectAccess()}>View recent staff access</button>
            {activity && <details open><summary>Last {activity.length} authorised requests for this pilot</summary>
                <ul className="max-h-64 overflow-auto text-sm">{activity.map(entry=><li className="py-1" key={entry.id}>
                    {new Date(entry.occurred_at).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'})} MYT · {entry.display_name} · {entry.method} {entry.resource}
                </li>)}</ul></details>}
        </div>}
        {error&&<p className="mt-2 text-sm text-red-800" role="alert">{error}</p>}
    </section>;
}
