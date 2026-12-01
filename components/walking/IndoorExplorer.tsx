'use client';
import {useMemo,useRef,useState} from 'react';
import {Building2,MapPin,DoorOpen,Layers,Search,ArrowRight,ChevronLeft,ChevronRight,Route,Info,Volume2,CheckCircle2,AlertTriangle,Navigation} from 'lucide-react';
import type {DiscoveryCatalogue,IndoorBuilding,IndoorPoint} from '@/lib/discovery-data';
import {floorLabel,mapLevels,placeFloorLabel} from '@/lib/discovery-data';
import type {PlanningSnapshot} from '@/lib/planning-dispatch';
import type {PlanningInput,WalkingAsset} from '@/lib/walking';
import {usePlannerResult} from '@/lib/use-planner';
import type {IndoorResult,IndoorRequest} from '@/lib/indoor-routing';
import {metres} from '@/lib/walking-geometry';
import type {ResidentLanguage} from '@/lib/resident-language';
import IndoorFloorMap from './IndoorFloorMap';
import IndoorAnchorCode from './IndoorAnchorCode';
import PlaceRecommendation from './PlaceRecommendation';
import {compactWalkingSummary} from './WalkingProfile';
import {QuestRouteSketch} from './Sidequest';

export interface IndoorSelection {building?:string;point?:string;start?:string;unmapped?:WalkingAsset;autoPlan?:boolean;}
type Base=Omit<PlanningInput,'destination'|'entrance_id'>;

function applyDirectory(building:IndoorBuilding|undefined,snapshot:PlanningSnapshot|null):IndoorBuilding|undefined{
    if(!building||!snapshot)return building;
    const assets=new Map(snapshot.walking.assets.map(a=>[a.id,a]));
    const points=building.points.map(p=>{
        const a=p.asset_id&&assets.get(p.asset_id);if(!a)return p;
        const levels=mapLevels(a.properties.discovery_levels);
        const floor=levels.length===1?levels[0]:p.floor;
        return {...p,floor,floor_label:typeof a.properties.discovery_floor_label==='string'?a.properties.discovery_floor_label:p.floor_label,
            unit:typeof a.properties.discovery_unit==='string'?a.properties.discovery_unit:p.unit,...(floor!==p.floor?{anchor:undefined,location_known:false}:{}),
            ...(typeof a.properties.discovery_hours==='string'?{hours:a.properties.discovery_hours}:{})};
    });
    const floors=[...new Set([...building.floors.map(f=>f.level),...points.flatMap(p=>p.floor===null?[]:[p.floor])])].sort((a,b)=>a-b).map(level=>{
        const existing=building.floors.find(f=>f.level===level);
        return {level,label:points.find(p=>p.floor===level&&p.floor_label)?.floor_label??existing?.label??floorLabel(level),places:points.filter(p=>p.kind==='place'&&p.floor===level).length,features:existing?.features??0};
    });
    return {...building,points,floors};
}
function suggestedFloor(b:IndoorBuilding|undefined,p?:IndoorPoint){return p?.floor??b?.floors.find(f=>f.level===0)?.level??b?.floors[0]?.level??null;}
function pointTitle(p:IndoorPoint){return p.name+(p.floor!==null?' · '+(p.floor_label??floorLabel(p.floor)):' · floor unknown');}

export default function IndoorExplorer({catalogue,snapshot,base,initial,originLabel,language,onPlanOutside,onReport,onClearInitial}:{catalogue:DiscoveryCatalogue|null;snapshot:PlanningSnapshot|null;base:Base;initial?:IndoorSelection;originLabel:string;language:ResidentLanguage;
    onPlanOutside:(asset:WalkingAsset,entrance?:string)=>void;onReport:(asset:WalkingAsset)=>void;onClearInitial?:()=>void}){
    const initialBuilding=catalogue?.buildings.find(b=>b.id===initial?.building);
    const initialPoint=initialBuilding?.points.find(p=>p.id===initial?.point);
    const [buildingId,setBuildingId]=useState(initial?.building??''),[floor,setFloor]=useState<number|null>(()=>suggestedFloor(initialBuilding,initialPoint)),
        [target,setTarget]=useState(initial?.point??''),[start,setStart]=useState(initial?.start??'outside'),[submitted,setSubmitted]=useState<IndoorRequest|null>(()=>initial?.autoPlan&&initialBuilding&&initialPoint?.anchor?{building:initialBuilding,start:initial.start??'outside',target:initialPoint.id,dataset_id:catalogue!.dataset_id}:null);
    const planBox=useRef<HTMLElement>(null);
    const [query,setQuery]=useState(''),[shopSearch,setShopSearch]=useState(''),[showAll,setShowAll]=useState(false),[showPoints,setShowPoints]=useState(false),[guide,setGuide]=useState<number|null>(null),[limit,setLimit]=useState(12);
    const building=useMemo(()=>applyDirectory(catalogue?.buildings.find(b=>b.id===buildingId),snapshot),[catalogue,buildingId,snapshot]);
    const chosen=building?.points.find(p=>p.id===target),startPoint=building?.points.find(p=>p.id===start);
    const places=useMemo(()=>{
        const needle=query.trim().toLowerCase();return [...catalogue?.buildings??[]].filter(b=>!needle||b.name.toLowerCase().includes(needle)||b.points.some(p=>p.kind==='place'&&p.name.toLowerCase().includes(needle))).sort((a,b)=>{
            if(needle){const ma=Number(a.name.toLowerCase().includes(needle)),mb=Number(b.name.toLowerCase().includes(needle));if(ma!==mb)return mb-ma;}
            return metres([a.centre[1],a.centre[0]],[base.origin[1],base.origin[0]])-metres([b.centre[1],b.centre[0]],[base.origin[1],base.origin[0]]);
        });
    },[catalogue,query,base.origin]);
    const loaded=!!catalogue&&catalogue.dataset_id===snapshot?.walking.dataset_id;
    const search=usePlannerResult<IndoorResult>(snapshot,submitted&&loaded?{type:'indoor',input:base,indoor:submitted}:null);
    const result=search.result,steps=result?.steps??[],activeStep=guide===null?undefined:steps[guide];
    const linked=building?.points.filter(p=>p.anchor&&p.floor!==null)??[];
    const parent=building?.asset_id?snapshot?.walking.assets.find(a=>a.id===building.asset_id):undefined;
    const asset=chosen?.asset_id?snapshot?.walking.assets.find(a=>a.id===chosen.asset_id):undefined;
    function selectBuilding(b:IndoorBuilding){
        setBuildingId(b.id);setFloor(suggestedFloor(b));setTarget('');setGuide(null);setSubmitted(null);setShopSearch('');setShowAll(false);setShowPoints(false);setLimit(12);
        setStart(b.joins.length?'outside':b.points.find(p=>p.kind==='entry'&&p.anchor)?.id??b.points.find(p=>p.anchor)?.id??'outside');onClearInitial?.();
    }
    function selectPoint(p:IndoorPoint){setTarget(p.id);setFloor(p.floor);setSubmitted(null);setGuide(null);}
    function changeFloor(value:number|null){setFloor(value);}
    function route(){if(!building||!chosen?.anchor)return;setGuide(null);setSubmitted({building,start,target:chosen.id,dataset_id:catalogue!.dataset_id});}
    function stepAt(index:number){
        const i=Math.min(steps.length-1,Math.max(0,index));setGuide(i);
        const step=steps[i];if(step?.from_floor!==null&&step?.from_floor!==undefined)setFloor(step.from_floor);
        else if(step?.to_floor!==null&&step?.to_floor!==undefined)setFloor(step.to_floor);
    }
    const transition=(s:NonNullable<typeof activeStep>)=>s.from_floor!==null&&s.to_floor!==null&&s.from_floor!==s.to_floor;
    const instruction=(s:NonNullable<typeof activeStep>)=>transition(s)?
        'Take the mapped '+(s.connector==='escalator'?'escalator':s.connector==='stairs'?'stairs':s.connector==='lift'?'lift':'ramp')+' from '+floorLabel(s.from_floor!)+' to '+floorLabel(s.to_floor!)+'.':
        s.kind==='rest'?'Take your planned rest at '+s.name+'.':s.from_floor!==null?'Follow the highlighted passage on '+floorLabel(s.from_floor)+' for about '+Math.round(s.distance_m)+' m.':'Continue along the mapped outdoor walking route for about '+Math.round(s.distance_m)+' m.';
    function speakInstruction(){if(!activeStep||!('speechSynthesis'in window))return;window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(instruction(activeStep));u.lang=language==='ms'?'ms-MY':'en-MY';u.rate=.9;window.speechSynthesis.speak(u);}
    if(initial?.unmapped&&!building&& !buildingId)return <div className="tg-stack">
        <div className="tg-indoor-hero"><Building2 size={29} aria-hidden/><h3>{initial.unmapped.name}</h3><p>{placeFloorLabel(catalogue?.places[initial.unmapped.id])}</p></div>
        <p className="tg-note tg-warnbox">A complete building outline or exact indoor connection is not recorded. The shop location cannot yet be routed to its door.</p>
        <button type="button" className="tg-btn" onClick={()=>onReport(initial.unmapped!)}>Request a place / entrance check</button>
        <button type="button" className="tg-btn" onClick={()=>onClearInitial?.()}>Browse other building maps</button>
    </div>;
    if(!catalogue)return <p className="tg-note" role="status">Building directory data is not available yet. Outdoor maps remain available.</p>;
    if(!building)return <div className="tg-stack">
        <div className="tg-indoor-hero"><span className="tg-indoor-hero-icon"><Building2 size={28} aria-hidden/></span><div><span className="tg-kicker">INSIDE BUILDINGS</span><h3>Find the right floor.</h3><p>Explore mapped shops, entrances, corridors and levels. Route coverage varies by building.</p></div></div>
        <div className="tg-indoor-counts"><div><strong>{catalogue.counts.buildings}</strong><small>Building maps</small></div><div><strong>{catalogue.counts.floor_places}</strong><small>Recorded shop / place floors</small></div><div><strong>{catalogue.counts.transitions}</strong><small>Mapped floor connections</small></div></div>
        <label className="tg-quest-label">Building or shop<span className="tg-icon-input"><Search size={18} aria-hidden/><input type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(12);}} placeholder="e.g. KL Sentral, Central Market"/></span></label>
        {places.length===0&&<p className="tg-note">No mapped building matches this search.</p>}
        <ul className="tg-indoor-buildings">{places.slice(0,limit).map(b=><li key={b.id}><button type="button" className="tg-indoor-building-card" onClick={()=>selectBuilding(b)}>
            <span className="tg-indoor-tile-icon"><Building2 size={22} aria-hidden/></span><span><strong>{b.name}</strong><small>{b.floors.length?b.floors.length+' recorded levels':'Floor details missing'} · {b.points.filter(p=>p.kind==='place').length} places</small><span className="tg-indoor-badge" data-ready={!!b.links.length}>{b.links.length?'Mapped passage sections':'Directory only'}</span></span><ChevronRight size={18} aria-hidden/></button></li>)}</ul>
        {limit<places.length&&<button type="button" className="tg-btn" onClick={()=>setLimit(n=>n+12)}>More buildings</button>}
        <p className="tg-small">{catalogue.attribution}</p>
    </div>;
    const searchNeedle=shopSearch.toLowerCase().trim();
    const directory=building.points.filter(p=>(showPoints||p.kind==='place')&&(showAll||p.floor===floor)&&(!searchNeedle||[p.name,p.unit,p.floor_label].some(v=>v?.toLowerCase().includes(searchNeedle))));
    const label=building.floors.find(f=>f.level===floor)?.label??(floor===null?'Unknown':floorLabel(floor));
    const requestedStartWasQr=!!initial?.start&&initial.start===start;
    const outsideLabel=building.joins.length?'From '+originLabel:'Outside-to-inside connection not mapped';
    return <div className="tg-indoor tg-stack">
        <button type="button" className="tg-text-action tg-indoor-back" onClick={()=>{setBuildingId('');setSubmitted(null);setGuide(null);setQuery('');setLimit(12);onClearInitial?.();}}><ChevronLeft size={18} aria-hidden/> All buildings</button>
        <div className="tg-indoor-title"><div><span className="tg-kicker"><Building2 size={14} aria-hidden/> BUILDING DIRECTORY</span><h3>{building.name}</h3><p>{building.links.length?building.links.length+' mapped passage segments · coverage is partial':'Mapped places and floor references · routes inside need mapping'}</p></div><span className="tg-indoor-badge" data-ready={!!building.links.length}>{building.links.length?'Partial navigation':'Directory only'}</span></div>
        {requestedStartWasQr&&<p role="status" className="tg-note"><MapPin size={17} className="inline mr-1" aria-hidden/>{startPoint?<>Location link selected {startPoint.name}. Confirm this is where you are before starting.</>:'This location link is no longer mapped. Choose a public entrance or passage below.'}</p>}
        <div className="tg-indoor-floor-strip" role="group" aria-label="Choose floor">
            {building.floors.map(f=><button type="button" key={f.level} aria-pressed={f.level===floor} onClick={()=>changeFloor(f.level)} title={f.places+' mapped destinations'}>{f.label}<small>{f.places||'–'}</small></button>)}
            {(building.points.some(p=>p.floor===null)||!building.floors.length)&&<button type="button" aria-pressed={floor===null} onClick={()=>changeFloor(null)}>?</button>}
        </div>
        {linked.length>0&&<button type="button" className="tg-btn" onClick={()=>{planBox.current?.scrollIntoView({block:'start'});planBox.current?.querySelector('select')?.focus({preventScroll:true});}}><Navigation size={18} aria-hidden/> Plan inside this building <ChevronRight size={18} aria-hidden/></button>}
        <IndoorFloorMap key={building.id} building={building} floor={floor} points={building.points.filter(p=>p.location_known!==false)} selected={target} start={start} edges={snapshot?.edges??[]} steps={result?.route?steps:undefined} onSelect={selectPoint}/>
        {chosen&&<article className="tg-indoor-selection">
            <div className="tg-quest-heading"><span className="tg-kicker"><MapPin size={15} aria-hidden/> SELECTED PLACE</span><button type="button" className="tg-text-action" onClick={()=>{setTarget('');setSubmitted(null);setGuide(null);}}>Clear</button></div>
            <h3>{chosen.name}</h3><div className="tg-quest-chips"><span>{chosen.floor_label??(chosen.floor===null?'Floor unknown':floorLabel(chosen.floor))}</span>{chosen.unit&&<span>Unit {chosen.unit}</span>}<span>{chosen.anchor?'Mapped connection':'Door connection unconfirmed'}</span></div>
            {!chosen.anchor&&<p className="tg-small">This is a mapped location. No route to the actual shop door is loaded. Check the floor signage when you arrive.</p>}
            {chosen.anchor?<button type="button" className="tg-btn tg-btn-primary" onClick={()=>{planBox.current?.scrollIntoView({block:'start'});planBox.current?.querySelector('select')?.focus({preventScroll:true});}}><Navigation size={19} aria-hidden/> Plan to this point</button>:parent&&<button type="button" className="tg-btn" onClick={()=>onPlanOutside(parent)}><DoorOpen size={18} aria-hidden/> Route to building only</button>}
            {asset?.properties.discovery_updated&&<p className="tg-small">Directory update: {String(asset.properties.discovery_updated).slice(0,10)}. Not a current access check.</p>}
            {chosen.anchor&&<button className="tg-btn" type="button" onClick={()=>{setStart(chosen.id);setSubmitted(null);setGuide(null);}}>I’m here · use this start</button>}
            {chosen.anchor&&<IndoorAnchorCode area={catalogue.area} building={building} point={chosen}/>}
            {chosen.source_ref&&<a className="tg-small tg-text-action" target="_blank" rel="noreferrer" href={chosen.source_ref}>Mapped source ↗</a>}
        </article>}
        <section className="tg-indoor-directory">
            <div className="tg-quest-heading"><h3>{showAll?'All floors':label==='Unknown'?'Floor unknown':'On '+label}</h3><button type="button" className="tg-text-action" onClick={()=>{setShowAll(v=>!v);setLimit(12);}}>{showAll?'This floor':'All floors'}</button></div>
            <label className="tg-quest-label"><span className="sr-only">Find a shop or indoor point</span><span className="tg-icon-input"><Search size={18} aria-hidden/><input type="search" value={shopSearch} onChange={e=>{setShopSearch(e.target.value);setShowAll(true);setLimit(12);}} placeholder="Shop name or unit"/></span></label>
            <label className="tg-quest-switch"><input type="checkbox" checked={showPoints} onChange={e=>{setShowPoints(e.target.checked);setLimit(12);}}/><span>Show entrances and mapped passages</span></label>
            <ul className="tg-indoor-points">{directory.slice(0,limit).map(p=><li key={p.id}><button type="button" aria-pressed={p.id===target} onClick={()=>selectPoint(p)}><span className="tg-indoor-tile-icon">{p.kind==='entry'?<DoorOpen size={18} aria-hidden/>:p.kind==='checkpoint'?<Route size={18} aria-hidden/>:<MapPin size={18} aria-hidden/>}</span><span><strong>{p.name}</strong><small>{p.floor_label??(p.floor===null?'Unknown floor':floorLabel(p.floor))}{p.unit?' · Unit '+p.unit:''} · {p.anchor?'Mapped connection':'Location only'}</small></span><ChevronRight size={17} aria-hidden/></button></li>)}</ul>
            {!directory.length&&<p className="tg-small">No matching places on this floor. {linked.length?'Show entrances and mapped passages to plan a route.':'Further directory and floor-plan data is needed.'}</p>}
            {directory.length>limit&&<button type="button" className="tg-btn" onClick={()=>setLimit(n=>n+12)}>Show more places</button>}
        </section>
        <section ref={planBox} className="tg-indoor-route-box">
            <div className="tg-quest-heading"><h3><Navigation size={19} aria-hidden/> Plan inside</h3>{building.links.length>0&&<span className="tg-indoor-badge" data-ready={true}>{building.joins.length?'Outdoor joins mapped':'Manual indoor start'}</span>}</div>
            <div className="tg-quest-two"><label className="tg-quest-label">Starting point<select className="tg-input" value={start} onChange={e=>{setStart(e.target.value);setSubmitted(null);setGuide(null);const p=building.points.find(p=>p.id===e.target.value);if(p)setFloor(p.floor);}}><option value="outside" disabled={!building.joins.length}>{outsideLabel}</option>{linked.map(p=><option key={p.id} value={p.id}>{pointTitle(p)}</option>)}</select></label>
                <label className="tg-quest-label">Go to<select className="tg-input" value={chosen?.id??''} onChange={e=>{const p=building.points.find(p=>p.id===e.target.value);if(p)selectPoint(p);else{setTarget('');setSubmitted(null);}}}><option value="">Choose a mapped point</option>{chosen&&!chosen.anchor&&<option value={chosen.id} disabled>{chosen.name} · not connected</option>}{linked.filter(p=>p.id!==start).map(p=><option key={p.id} value={p.id}>{pointTitle(p)}</option>)}</select></label></div>
            <p className="tg-small">{compactWalkingSummary({profile:base.profile,needs:base.needs},language)} · {base.needs.budget_min} min budget. GPS cannot confirm which floor you are on.</p>
            <button className="tg-btn tg-btn-primary" type="button" onClick={route} disabled={!loaded||!chosen?.anchor||chosen.id===start||start==='outside'&&!building.joins.length||search.pending}><Route size={19} aria-hidden/>{search.pending?'Checking mapped connections…':'Find floor-by-floor route'}</button>
            {search.error&&<p role="alert">{search.error}</p>}
            {result&&!result.route&&<p className="tg-note tg-warnbox" role="status">{result.reason} Your required walking conditions remain unchanged.</p>}
            {result?.route&&<div className="tg-stack">
                <div className="tg-indoor-result-head"><div><strong>{Math.ceil(result.route.total_min)} min</strong><small>{Math.round(result.route.length_m)} m · {steps.filter(s=>s.from_floor!==s.to_floor&&s.from_floor!==null&&s.to_floor!==null).length} floor changes</small></div><span className="tg-indoor-badge" data-ready={result.route.suitability==='green'}>{result.route.suitability==='green'?'Checks match':'Access needs review'}</span></div>
                {result.outside&&<><p className="tg-label">Full mapped walk, including outdoor approach</p><QuestRouteSketch route={result.route}/></>}
                <p className="tg-small">Arrival: {result.target?.name}. Follow local signs and verify lifts, access and current path condition. Floor-aware guidance is manual, not live indoor positioning.</p>
                {guide===null?<button className="tg-btn tg-btn-primary" type="button" onClick={()=>stepAt(0)}><Navigation size={18} aria-hidden/> Review walking steps</button>:activeStep?<div className="tg-indoor-guide" aria-live="polite">
                    <span className="tg-kicker">STEP {guide+1} OF {steps.length}</span><strong>{transition(activeStep)?floorLabel(activeStep.from_floor!)+' → '+floorLabel(activeStep.to_floor!):activeStep.from_floor!==null?floorLabel(activeStep.from_floor):'Outdoor walk'}</strong>
                    <p>{instruction(activeStep)}</p><div className="tg-quest-actions"><button className="tg-btn" type="button" disabled={guide===0} onClick={()=>stepAt(guide-1)}><ChevronLeft size={18} aria-hidden/> Back</button><button className="tg-btn" type="button" onClick={speakInstruction}><Volume2 size={18} aria-hidden/> Read</button><button className="tg-btn tg-btn-primary" type="button" onClick={()=>guide===steps.length-1?setGuide(steps.length):stepAt(guide+1)}>Next <ChevronRight size={18} aria-hidden/></button></div>
                </div>:<p className="tg-note"><CheckCircle2 size={17} className="inline mr-1" aria-hidden/>End of the mapped guidance. Confirm you have reached the correct entrance or passage. <button type="button" className="tg-text-action" onClick={()=>stepAt(0)}>Review again</button></p>}
                <details className="tg-details"><summary><Layers size={17} aria-hidden/> All route sections</summary><ol className="tg-indoor-steps">{steps.map((s,i)=><li key={i}><button type="button" onClick={()=>stepAt(i)}><span>{i+1}</span><span>{transition(s)?<strong>{floorLabel(s.from_floor!)} → {floorLabel(s.to_floor!)}</strong>:null}{instruction(s)}</span><ArrowRight size={16} aria-hidden/></button></li>)}</ol></details>
            </div>}
            {parent&&<><button className="tg-btn" type="button" onClick={()=>onPlanOutside(parent)}><DoorOpen size={18} aria-hidden/> {chosen&&!chosen.anchor?'Route to building only':'Review route to building entrance'}</button><p className="tg-small">The outdoor planner may end at an approximate approach. It does not claim arrival inside a shop.</p></>}
            {!building.links.length&&<p className="tg-note"><Info size={17} className="inline mr-1" aria-hidden/>Floor and unit information is available, but a connected indoor route has not yet been mapped.</p>}
            {asset&&<button type="button" className="tg-text-action" onClick={()=>onReport(asset)}><AlertTriangle size={17} aria-hidden/> Report a place or entrance issue</button>}
            {asset&&asset.kind==='destination'&&<PlaceRecommendation key={asset.id} area={catalogue.area} dataset={catalogue.dataset_id} asset={asset}/>}
        </section>
        <p className="tg-small">{building.source_date?'Source date: '+building.source_date+' · ':''}{catalogue.attribution}</p>
    </div>;
}
