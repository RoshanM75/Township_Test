'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Sparkles,Utensils,Coffee,ShoppingBag,Trees,Landmark,Shuffle,ArrowUpRight,MapPin,Clock3,Footprints,Umbrella,SlidersHorizontal,Heart,ThumbsDown,UsersRound,ChevronRight,Info,LockKeyhole,AlertTriangle} from 'lucide-react';
import {DEFAULT_QUEST,QUEST_STORAGE,TASTE_STORAGE,emptyQuestTaste,learnQuest,normaliseQuest,questNeeds,readQuestTaste,type QuestOption,type QuestRequest,type QuestResult,type SidequestFilters} from '@/lib/sidequest';
import {QUEST_ACTIVITIES,QUEST_LABELS,QUEST_DIETS,questMatchesActivity,placeCuisines,type QuestActivity,type DiscoveryCatalogue} from '@/lib/discovery-data';
import type {PlanningSnapshot} from '@/lib/planning-dispatch';
import type {PlanningInput,JourneyRoute,WalkingAsset} from '@/lib/walking';
import type {WalkingSettings} from '@/lib/walking-profile';
import type {ResidentLanguage} from '@/lib/resident-language';
import {usePlannerResult} from '@/lib/use-planner';
import {metres} from '@/lib/walking-geometry';
import GroupWalk from './GroupWalk';
import {compactWalkingSummary} from './WalkingProfile';
import PlaceRecommendation from './PlaceRecommendation';
import {residentText,malaysiaTimeLabel} from '@/lib/resident-language';

type Base=Omit<PlanningInput,'destination'|'entrance_id'>;
const icons={food:Utensils,coffee:Coffee,shops:ShoppingBag,parks:Trees,culture:Landmark,surprise:Sparkles};
const activityName=(language:ResidentLanguage,a:QuestActivity)=>residentText(language,QUEST_LABELS[a] as Parameters<typeof residentText>[1]);
const spendingLabel={any:'Any budget',free:'Free activities','10':'Up to RM10','25':'Up to RM25','50':'Up to RM50'};
function loadFilters(){
    try{return normaliseQuest(JSON.parse(localStorage.getItem(QUEST_STORAGE)??'null'));}catch{return {...DEFAULT_QUEST};}
}
const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
// Keep the latest shuffle in memory only, so reopening Sidequest with the
// same parameters does not immediately suggest the place just displayed.
// No search locations or pick history is persisted when learning is off.
let recentSearch:{key:string;seen:string[]}|null=null;
export function clearSidequestSession(){recentSearch=null;}
export function QuestRouteSketch({route}:{route:JourneyRoute}){
    const p=route.coordinates;
    if(p.length<2)return null;
    const xs=p.map(v=>v[1]),ys=p.map(v=>v[0]),w=Math.min(...xs),e=Math.max(...xs),s=Math.min(...ys),n=Math.max(...ys);
    const scale=Math.min(175/Math.max(.00001,e-w),88/Math.max(.00001,n-s));
    const project=([y,x]:[number,number])=>[112+(x-(w+e)/2)*scale,60-(y-(s+n)/2)*scale] as const;
    const points=p.map(v=>project(v).join(',')).join(' '),a=project(p[0]),b=project(p.at(-1)!);
    return <svg className="tg-quest-sketch" viewBox="0 0 224 120" role="img" aria-label="Preview of the calculated walking path; not a street map">
        <defs><pattern id="tg-quest-grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0V22" fill="none" stroke="#d6e5dc" strokeWidth=".7"/></pattern></defs>
        <rect width="224" height="120" rx="12" fill="#eaf2eb"/><rect width="224" height="120" rx="12" fill="url(#tg-quest-grid)"/>
        <polyline points={points} fill="none" stroke="white" strokeWidth="8" strokeLinejoin="round" strokeLinecap="round"/><polyline points={points} fill="none" stroke="#8b2b45" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round"/>
        <circle cx={a[0]} cy={a[1]} r="5" fill="#27674e" stroke="white" strokeWidth="2"/><circle cx={b[0]} cy={b[1]} r="6" fill="#8b2b45" stroke="white" strokeWidth="2"/>
    </svg>;
}
export default function Sidequest({snapshot,base,catalogue,language,originLabel,warning,onChoose,onChangeStart,onReport}:{snapshot:PlanningSnapshot|null;base:Base;catalogue:DiscoveryCatalogue|null;language:ResidentLanguage;originLabel:string;warning?:boolean;
    onChoose:(option:QuestOption,settings:WalkingSettings,members?:WalkingSettings[])=>void;onChangeStart?:()=>void;onReport?:(asset:WalkingAsset)=>void}){
    const [filters,setFilters]=useState(loadFilters),[taste,setTaste]=useState(()=>{try{return readQuestTaste(localStorage);}catch{return emptyQuestTaste();}}),[group,setGroup]=useState<{settings:WalkingSettings;members:WalkingSettings[]}|null>(null),[groupOpen,setGroupOpen]=useState(false);
    const [submitted,setSubmitted]=useState<QuestRequest|null>(null),[cursor,setCursor]=useState(0),[comment,setComment]=useState('');
    const [batchMessage,setBatchMessage]=useState('');
    const scroll=useRef<HTMLDivElement>(null);
    useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0;},[submitted,cursor]);
    const settings=group?.settings??{profile:base.profile,needs:base.needs};
    const effective=useMemo(()=>({...filters,minutes:group?Math.min(filters.minutes,group.settings.needs.budget_min):filters.minutes}),[filters,group]);
    const needs=useMemo(()=>questNeeds(settings.needs,effective),[settings.needs,effective]);
    const nearby=useMemo(()=>snapshot?.walking.assets.filter(a=>metres([a.lng,a.lat],[base.origin[1],base.origin[0]])<=2500)??[],[snapshot,base.origin]);
    const cuisines=useMemo(()=>[...new Set(nearby.filter(a=>questMatchesActivity(a,'food')).flatMap(placeCuisines))].sort(),[nearby]);
    const nearestBuildings=useMemo(()=>catalogue?.buildings.filter(b=>metres([b.centre[1],b.centre[0]],[base.origin[1],base.origin[0]])<=7500)??[],[catalogue,base.origin]);
    const request=submitted?{type:'sidequest' as const,input:{...base,profile:settings.profile,needs},quest:submitted}:null;
    const search=usePlannerResult<QuestResult>(snapshot,request);
    const pool=search.result?.options??[],option=pool[cursor];
    const current=search.result;
    const searchKey=JSON.stringify([snapshot?.walking.area_id,snapshot?.walking.dataset_id,base.origin,base.start_asset_id,effective]);
    useEffect(()=>{
        if(!option||!submitted||search.pending)return;
        if(recentSearch?.key!==searchKey)recentSearch={key:searchKey,seen:[]};
        if(!recentSearch.seen.includes(option.id))recentSearch.seen=[...recentSearch.seen,option.id].slice(-8000);
    },[searchKey,submitted,option,search.pending]);
    function update<T extends keyof SidequestFilters>(key:T,value:SidequestFilters[T]){
        setFilters(old=>({...old,[key]:value,...(key==='activity'&&!['food','coffee'].includes(String(value))?{cuisine:'',diet:'any'}:{})}));setSubmitted(null);setCursor(0);setComment('');setBatchMessage('');
    }
    function searchFor(more=false,fresh=false){
        try{localStorage.setItem(QUEST_STORAGE,JSON.stringify(filters));}catch{/* preferences remain usable in this session */}
        setCursor(0);setComment('');setBatchMessage(more?'Checking another group of nearby candidates…':'');
        if(fresh||recentSearch?.key!==searchKey)recentSearch={key:searchKey,seen:[]};
        setSubmitted({filters:effective,taste,seed:seed(),buildings:nearestBuildings,seen:[...recentSearch.seen],
            ...(more&&current?{examined:current.examined}:{})});
    }
    function next(){
        setComment('');
        if(cursor+1<pool.length){setCursor(cursor+1);setBatchMessage('Another matching place.');}
        else if(current?.more)searchFor(true);
        else{setCursor(pool.length);setBatchMessage('You have seen all matches from this search.');}
    }
    function saveTaste(value:typeof taste){
        setTaste(value);try{if(value.enabled)localStorage.setItem(TASTE_STORAGE,JSON.stringify(value));else localStorage.removeItem(TASTE_STORAGE);}catch{/* no external storage */}
    }
    function reactTo(positive:boolean){
        if(!option)return;
        if(taste.enabled){saveTaste(learnQuest(taste,option.destination,positive));setComment(positive?'Saved to your private preferences.':'Preference noted. Shuffle for a different idea.');}
        else setComment('Learning is off. You can shuffle without saving preferences.');
    }
    const food=filters.activity==='food'||filters.activity==='coffee';
    return <div className="tg-sidequest"><div className="tg-quest-scroll tg-stack" ref={scroll}>
        {!submitted&&<div className="tg-quest-banner"><div><span className="tg-quest-eyebrow"><Sparkles size={15} aria-hidden/> LOCAL DISCOVERY</span><h3>Find a little adventure.</h3><p>Pick a mood, set your time, and discover somewhere you can actually walk to.</p></div><div className="tg-quest-banner-icon"><Shuffle size={34} strokeWidth={1.4} aria-hidden/></div></div>}
        <div className="tg-quest-from"><MapPin size={19} aria-hidden/><div><small>From your selected start</small><strong>{originLabel}</strong><small>{malaysiaTimeLabel(base.departure_at,language,true)} MYT</small></div>{onChangeStart?<button type="button" className="tg-text-action tg-quest-change-start" onClick={()=>{try{localStorage.setItem(QUEST_STORAGE,JSON.stringify(filters));}catch{/* session stays usable */}onChangeStart();}} aria-label="Change starting point">Change</button>:<span className="tg-quest-private"><LockKeyhole size={13} aria-hidden/> Private</span>}</div>
        {warning&&<p className="tg-note tg-warnbox">An active weather warning affects this area. Consider delaying your outing. A covered path does not guarantee storm protection.</p>}
        {!submitted?<div className="tg-stack">
            <section className="tg-quest-section"><h3>What’s your mood?</h3><div className="tg-quest-activities" role="group" aria-label="Sidequest activity">
                {QUEST_ACTIVITIES.map(activity=>{const Icon=icons[activity];return <button type="button" key={activity} aria-pressed={filters.activity===activity} onClick={()=>update('activity',activity)}><span><Icon size={22} aria-hidden/></span>{activityName(language,activity)}</button>;})}
            </div></section>
            <section className="tg-quest-section"><div className="tg-quest-heading"><h3>How much time?</h3><span>{filters.returnToStart||filters.second!=='none'?'Whole outing':'One-way walk'}</span></div>
                <div className="tg-quest-chips" role="group" aria-label="Sidequest walking budget">{[5,10,15,20,30,45,60,90].map(m=><button type="button" key={m} aria-pressed={filters.minutes===m} onClick={()=>update('minutes',m)} disabled={!!group&&m>group.settings.needs.budget_min}>{m} min</button>)}</div>
                <label className="tg-quest-label">Maximum walking distance <select className="tg-input" value={filters.maxDistanceM} onChange={e=>update('maxDistanceM',Number(e.target.value))}><option value={0}>Within my selected time</option>{[250,500,1000,2000,3000,5000].map(m=><option value={m} key={m}>{m<1000?m+' m':m/1000+' km'} total</option>)}</select></label>
                <label className="tg-quest-switch"><input type="checkbox" checked={filters.returnToStart} onChange={e=>update('returnToStart',e.target.checked)}/><span><strong>Bring me back</strong><small>Include the visit, return walk and required rests.</small></span></label>
                {(filters.returnToStart||filters.second!=='none')&&<label className="tg-quest-label">Time at first stop<select className="tg-input" value={filters.dwell} onChange={e=>update('dwell',Number(e.target.value))}>{[0,5,10,15,20,30].map(m=><option value={m} key={m}>{m} min</option>)}</select></label>}
            </section>
            {food&&<section className="tg-quest-section"><h3>Food preferences</h3><div className="tg-quest-two">
                <label className="tg-quest-label">Cuisine<select className="tg-input" value={filters.cuisine} onChange={e=>update('cuisine',e.target.value)}><option value="">Any cuisine</option>{[...new Set([...cuisines,...(filters.cuisine?[filters.cuisine]:[])])].map(c=><option key={c} value={c}>{c.replaceAll('_',' ')}</option>)}</select></label>
                <label className="tg-quest-label">Dietary preference<select className="tg-input" value={filters.diet} onChange={e=>update('diet',e.target.value as SidequestFilters['diet'])}><option value="any">Any</option>{QUEST_DIETS.map(d=><option key={d} value={d}>{d==='halal'?'Mapped halal':d}</option>)}</select></label>
            </div><p className="tg-small">Diet tags are mapped declarations, not a certification or allergy guarantee.</p></section>}
            <details className="tg-details tg-quest-filters"><summary><SlidersHorizontal size={18} aria-hidden/> More preferences <span className="tg-small">Optional</span></summary>
                <div className="tg-stack mt-2">
                    <div className="tg-quest-two"><label className="tg-quest-label">Spending<select className="tg-input" value={filters.spending} onChange={e=>update('spending',e.target.value as SidequestFilters['spending'])}>{Object.entries(spendingLabel).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
                    <label className="tg-quest-label">Where?<select className="tg-input" value={filters.setting} onChange={e=>update('setting',e.target.value as SidequestFilters['setting'])}><option value="any">Anywhere</option><option value="indoor">Mapped indoors</option><option value="outdoor">Mapped outdoors</option></select></label>
                    <label className="tg-quest-label">Route preference<select className="tg-input" value={filters.prefer} onChange={e=>update('prefer',e.target.value as SidequestFilters['prefer'])}><option value="balanced">Balanced</option><option value="shelter">More roof cover</option><option value="shade">More shade</option><option value="seating">Seating nearby</option></select></label>
                    <label className="tg-quest-label">Discover<select className="tg-input" value={filters.discovery} onChange={e=>update('discovery',e.target.value as SidequestFilters['discovery'])}><option value="mix">A good mix</option><option value="new">Less familiar to me</option><option value="local">Prefer local picks</option></select></label>
                    <label className="tg-quest-label">Community rating<select className="tg-input" value={filters.minimumRating} onChange={e=>update('minimumRating',Number(e.target.value) as SidequestFilters['minimumRating'])}><option value="0">Any / not rated</option><option value="3">3+ stars</option><option value="4">4+ stars</option></select></label>
                    <label className="tg-quest-label">Add another stop<select className="tg-input" value={filters.second} onChange={e=>update('second',e.target.value as SidequestFilters['second'])}><option value="none">One destination</option>{QUEST_ACTIVITIES.map(a=><option value={a} key={a}>{QUEST_LABELS[a]} (+5 min visit)</option>)}</select></label></div>
                    <label className="tg-quest-switch"><input type="checkbox" checked={filters.openOnly} onChange={e=>update('openOnly',e.target.checked)}/><span><strong>Recorded open at arrival</strong><small>Exclude unknown opening hours.</small></span></label>
                    <label className="tg-quest-switch"><input type="checkbox" checked={filters.includeBuildingApproaches} onChange={e=>update('includeBuildingApproaches',e.target.checked)}/><span><strong>Include building approaches</strong><small>Show an indoor place even if only its building can be reached. Exact door not guaranteed.</small></span></label>
                    <p className="tg-small">Price and rating filters require actual data. Unknown prices or fewer than three approved ratings will not meet those filters.</p>
                </div>
            </details>
            <div className="tg-quest-profile"><UsersRound size={21} aria-hidden/><div><strong>{group?group.members.length+1+' walking together':'Your walking profile'}</strong><p>{compactWalkingSummary(settings,language)}</p></div><button className="tg-text-action" type="button" onClick={()=>setGroupOpen(v=>!v)}>{groupOpen?'Close':group?'Edit':'Group'}</button></div>
            {groupOpen&&<GroupWalk base={{profile:base.profile,needs:{...base.needs,budget_min:filters.minutes}}} initial={group?.members} language={language} onApply={(members,settings)=>{setGroup({members,settings});setGroupOpen(false);setFilters(f=>({...f,minutes:Math.min(f.minutes,settings.needs.budget_min)}));}} onReset={()=>{setGroup(null);setGroupOpen(false);}}/>}
            <details className="tg-details"><summary><LockKeyhole size={16} aria-hidden/> Private learning</summary><div className="tg-stack mt-2"><label className="tg-quest-switch"><input type="checkbox" checked={taste.enabled} onChange={e=>saveTaste(e.target.checked?{...emptyQuestTaste(),enabled:true}:emptyQuestTaste())}/><span><strong>Learn from my likes and skips</strong><small>Optional simple preference model stored on this device. No location history or profile is sent.</small></span></label>{taste.enabled&&<button className="tg-btn" type="button" onClick={()=>saveTaste({...emptyQuestTaste(),enabled:true})}>Clear learned preferences</button>}</div></details>
        </div>:<>
            <div className="tg-quest-heading"><div className="tg-quest-chips"><span>{QUEST_LABELS[effective.activity]}</span><span>{effective.minutes} min{effective.returnToStart?' total':''}</span>{effective.cuisine&&<span>{effective.cuisine.replaceAll('_',' ')}</span>}{effective.maxDistanceM>0&&<span>{effective.maxDistanceM} m max</span>}</div><button type="button" className="tg-text-action" onClick={()=>{setSubmitted(null);setCursor(0);setComment('');setBatchMessage('');}}>Edit</button></div>
            {search.pending?<div className="tg-quest-searching" role="status"><span className="tg-loader" aria-hidden/><strong>{batchMessage||'Finding a matching walk…'}</strong><p>Checking actual paths, access requirements and arrival times.</p></div>:search.error?<div className="tg-note" role="alert"><p>{search.error}</p><button className="tg-btn" type="button" onClick={()=>searchFor()}>Try again</button></div>:option?<article className="tg-quest-pick" aria-live="polite" key={option.id}>
                <div className="tg-quest-pick-head"><span><Sparkles size={15} aria-hidden/> YOUR SIDEQUEST</span><small>Pick {cursor+1} of {pool.length}</small></div>
                <h3>{option.destination.name}</h3><p className="tg-small">{(placeCuisines(option.destination).join(' · ')||String(option.destination.properties.discovery_category??option.destination.category)).replaceAll('_',' ')}{option.destination.properties.discovery_building_name?' · '+option.destination.properties.discovery_building_name:''}</p>
                <div className="tg-quest-metrics"><div><Clock3 size={19} aria-hidden/><strong>{Math.ceil(option.route.total_min)} min</strong><small>{option.errands?'Whole outing':'Walk'}</small></div><div><Footprints size={19} aria-hidden/><strong>{Math.round(option.route.length_m)} m</strong><small>Mapped route</small></div><div><Umbrella size={19} aria-hidden/><strong>{Math.max(0,Math.round((1-option.route.unsheltered_m/Math.max(1,option.route.length_m))*100))}%</strong><small>Roof cover</small></div></div>
                <QuestRouteSketch route={option.route}/>
                <div className="tg-quest-chips"><span>{option.hours==='open'?'Recorded open at arrival':'Hours need checking'}</span><span>{option.route.suitability==='green'?'Required checks match':'Needs review'}</span>{option.destination.properties.discovery_price_max!==undefined?<span>RM{String(option.destination.properties.discovery_price_min)}–{String(option.destination.properties.discovery_price_max)}</span>:<span>Price not recorded</span>}{Number(option.destination.properties.discovery_review_count)>=3&&<span>{Number(option.destination.properties.discovery_rating).toFixed(1)} / 5 · {String(option.destination.properties.discovery_review_count)} reviews</span>}</div>
                {option.approach_only&&<p className="tg-note tg-warnbox">The mapped route ends at {option.route_destination.name}. The shop’s indoor connection is not mapped.</p>}
                {option.route.errand_stops&&<div className="tg-quest-stops">{option.route.errand_stops.map((s,i)=><p key={s.destination.id}>{i+1}. {s.destination.name} · {s.dwell_min} min visit</p>)}{option.errands?.return_to_start&&<p>↳ Return to your start</p>}</div>}
                <details className="tg-quest-why" open><summary><Info size={16} aria-hidden/> Why this pick?</summary><ul>{option.why.map(why=><li key={why}>{why}</li>)}</ul></details>
                {taste.enabled&&<div className="tg-quest-votes"><button type="button" className="tg-text-action" onClick={()=>reactTo(true)}><Heart size={17} aria-hidden/> Like this idea</button><button type="button" className="tg-text-action" onClick={()=>reactTo(false)}><ThumbsDown size={17} aria-hidden/> Not for me</button></div>}
                {comment&&<p role="status" className="tg-small">{comment}</p>}
                {snapshot?.walking.area_id&&<PlaceRecommendation area={snapshot.walking.area_id} dataset={snapshot.walking.dataset_id} asset={option.destination}/>}
                {onReport&&<button type="button" className="tg-text-action" onClick={()=>onReport(option.destination)}><AlertTriangle size={17} aria-hidden/> Report outdated place details</button>}
            </article>:<div className="tg-quest-empty" role="status"><Sparkles size={28} aria-hidden/><h3>{cursor>=pool.length&&pool.length?'All picks seen':'No matching Sidequest yet'}</h3><p>{current?.reason||batchMessage||'Try another activity or look for more mapped candidates.'}</p>
                {current?.more?<button className="tg-btn tg-btn-primary" type="button" onClick={()=>searchFor(true)}>Check more nearby places</button>:<button className="tg-btn" onClick={()=>searchFor(false,true)} type="button">Start a fresh shuffle</button>}<button className="tg-text-action" type="button" onClick={()=>setSubmitted(null)}>Edit preferences</button></div>}
            {current&&!search.pending&&<p className="tg-small">Checked {current.examined.length} candidate{current.examined.length===1?'':'s'} in this search. {current.matched} mapped places matched the activity and metadata filters in the local search area. {current.more?'More candidates may be available.':''} No required walking condition was relaxed.</p>}
        </>}
        </div>
        <div className="tg-quest-footer">{!submitted?<button type="button" className="tg-btn tg-btn-primary tg-quest-main" disabled={!snapshot||groupOpen} onClick={()=>searchFor()}><Sparkles size={21} aria-hidden/> Find my Sidequest <ChevronRight size={20} aria-hidden/></button>:
            option&&!search.pending&&!search.error?<div className="tg-quest-actions"><button className="tg-btn" type="button" onClick={next}><Shuffle size={20} aria-hidden/> Shuffle</button><button className="tg-btn tg-btn-primary tg-quest-main" type="button" onClick={()=>onChoose(option,{profile:settings.profile,needs},group?.members)}>Review route <ArrowUpRight size={19} aria-hidden/></button></div>:
                <button type="button" className="tg-btn" onClick={()=>{setSubmitted(null);setCursor(0);setBatchMessage('');}}>Back to preferences</button>}</div>
    </div>;
}
