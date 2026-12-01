import { enableOfflineShell } from './offline-shell.ts';
import { savedNeighbourhoods, loadNeighbourhoodCatalogue, downloadNeighbourhood, openNeighbourhood, removeNeighbourhood, type SavedNeighbourhood } from './neighbourhood-storage.ts';
import { neighbourhoodDestinations, offlineDeviceHazards, type NeighbourhoodEntry, type NeighbourhoodPack } from './neighbourhood-pack.ts';
import { createOfflineMap } from './offline-neighbourhood-map.ts';
import { createPlannerClient } from './planner-client.ts';
import { newDeviceWalkingProfile,readDeviceWalkingProfile } from './walking-profile.ts';
import { readLibrary,writeLibrary,createWalkPack,withPersonalUpdates } from './walk-library.ts';
import { malaysiaInput,fromMalaysiaInput } from './comfort.ts';
import { PROFILES,type Mode } from './routing.ts';
import { WALK_BUDGETS,type JourneyPlan,type JourneyRoute,type WalkingNeeds,type WalkingAsset } from './walking.ts';
import { walkTimeline } from './walk-timeline.ts';
import { normaliseMapTheme } from './map-themes.ts';
import type { ResidentLanguage } from './resident-language.ts';

const scope=new URL('./',location.href).href;
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
function add<K extends keyof HTMLElementTagNameMap>(tag:K,text:string|undefined,parent:HTMLElement,cls?:string){const value=document.createElement(tag);if(text!==undefined)value.textContent=text;if(cls)value.className=cls;parent.append(value);return value;}
function button(label:string,parent:HTMLElement,action:()=>void,cls=''){const b=add('button',label,parent,cls);b.type='button';b.onclick=action;return b;}
function option(select:HTMLSelectElement,value:string,label:string){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);}
const formatSize=(bytes:number)=>`${(bytes/1048576).toFixed(1)} MB`;
const formatDate=(date:string|null)=>date?new Date(date).toLocaleDateString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):'date unavailable';
const status=el('connection'),message=el('message'),catalogueView=el('catalogue-view'),plannerView=el('planner-view'),availableList=el('available-list'),savedList=el('saved-list');
const filter=el<HTMLSelectElement>('area-filter'),from=el<HTMLSelectElement>('start-point'),destination=el<HTMLSelectElement>('destination'),search=el<HTMLInputElement>('place-search'),tripType=el<HTMLSelectElement>('trip-type'),budget=el<HTMLSelectElement>('budget'),departure=el<HTMLInputElement>('departure'),planButton=el<HTMLButtonElement>('plan'),results=el('results'),planStatus=el('plan-status');
let entries:NeighbourhoodEntry[]=[],saved:SavedNeighbourhood[]=[],catalogueAvailable=false,busy=false,refreshSequence=0,planSequence=0,pack:NeighbourhoodPack|null=null,places:WalkingAsset[]=[],map:ReturnType<typeof createOfflineMap>|null=null,planner:ReturnType<typeof createPlannerClient>|null=null,downloadState='';
function deviceSettings(){try{return readDeviceWalkingProfile(localStorage).settings;}catch{return newDeviceWalkingProfile().settings;}}
let profile=deviceSettings();
let language:ResidentLanguage='en';let theme=normaliseMapTheme(null);
try{const prefs=JSON.parse(localStorage.getItem('townshipgo:prefs')??'{}');language=prefs.language==='ms'?'ms':'en';theme=normaliseMapTheme(prefs.mapTheme);}catch{/* use defaults */}
el<HTMLSelectElement>('map-theme').value=theme;
const requested=new URLSearchParams(location.search).get('area');if(requested&&['kuala-lumpur','pasar-seni','um-campus','elmina'].includes(requested))filter.value=requested;
function inform(text:string){message.textContent=text;message.hidden=!text;}
function connectionStatus(){status.textContent=navigator.onLine?'Map downloads':'Offline mode';if(!busy)renderCatalogue();}
window.addEventListener('online',connectionStatus);window.addEventListener('offline',connectionStatus);connectionStatus();
async function refresh(){
    const sequence=++refreshSequence;
    const values=await Promise.allSettled([savedNeighbourhoods(scope),loadNeighbourhoodCatalogue(scope)]);
    if(sequence!==refreshSequence)return;
    saved=values[0].status==='fulfilled'?values[0].value:[];
    if(values[1].status==='fulfilled'){entries=values[1].value.entries;catalogueAvailable=true;}else catalogueAvailable=false;
    renderCatalogue();
    if(!navigator.onLine)status.textContent='Offline mode';
    else if(!catalogueAvailable)status.textContent='Catalogue unavailable';
}
function details(parent:HTMLElement,entry:NeighbourhoodEntry){const meta=add('div',undefined,parent,'meta');
    for(const label of [formatSize(entry.bytes),`${entry.counts.paths.toLocaleString()} paths`,`${entry.counts.places.toLocaleString()} mapped places`])add('span',label,meta);
    add('p',`${(entry.counts.network_m/1000).toFixed(1)} km of mapped paths · data ${formatDate(entry.network_date)}`,parent,'small');
    if(!entry.routing)add('p','Map browsing only; no suitable mapped start and destination list in this clip.',parent,'small');
    else if(entry.connected_to_core===false)add('p','Local coverage only. The connection to the core KL network needs more mapping.',parent,'small');
}
function renderCatalogue(){
    savedList.replaceChildren();availableList.replaceChildren();
    el('storage-info').textContent=saved.length?`${saved.length} download${saved.length===1?'':'s'} · ${formatSize(saved.reduce((n,s)=>n+s.entry.bytes,0))} map data (plus a small offline planner).`:'';
    if(!saved.length)add('p','No downloaded neighbourhoods yet.',savedList,'catalogue-empty');
    for(const item of saved){const entry=item.entry,card=add('article',undefined,savedList,'card');add('h3',entry.name,card);details(card,entry);
        add('p',`Downloaded ${formatDate(item.downloaded_at)} · public snapshot`,card,'small');
        const latest=entries.find(e=>e.id===entry.id),actions=add('div',undefined,card,'card-actions');
        button('Open downloaded map',actions,()=>void openSaved(item),'primary').disabled=busy;
        if(latest&&latest.sha256!==entry.sha256){button('Update',actions,()=>void acquire(latest)).disabled=busy;add('p','Updated map version available. The existing download remains until replacement succeeds.',card,'small');}
        button('Remove',actions,()=>void removeSaved(item),'quiet').disabled=busy;
    }
    if(!catalogueAvailable&&!entries.length)add('p','The catalogue is unavailable. Download maps while connected; any saved map above still works.',availableList,'catalogue-empty');
    const candidates=entries.filter(e=>filter.value==='all'||e.area===filter.value);
    for(const entry of candidates){const card=add('article',undefined,availableList,'card');add('h3',entry.name,card);details(card,entry);
        const existing=saved.find(v=>v.entry.id===entry.id&&v.entry.sha256===entry.sha256);
        if(existing)button('Open downloaded map',card,()=>void openSaved(existing),'primary').disabled=busy;
        else button(downloadState===entry.id?'Downloading…':`Download · ${formatSize(entry.bytes)}`,card,()=>void acquire(entry),'primary').disabled=busy||!navigator.onLine;
    }
    if(catalogueAvailable&&!candidates.length)add('p','No public map pack is available for this area yet.',availableList,'catalogue-empty');
}
async function acquire(entry:NeighbourhoodEntry){
    if(busy)return;busy=true;downloadState=entry.id;renderCatalogue();inform(`Preparing ${entry.name} for offline use…`);
    try{
        if(!await enableOfflineShell(scope))throw Error('Offline storage is not ready in this browser. Use a secure connection and allow site storage.');
        // The user initiated the download. Requesting durable storage is optional;
        // browsers may still reclaim downloads under storage pressure.
        try{await navigator.storage?.persist?.();}catch{/* best effort */}
        const value=await downloadNeighbourhood(scope,entry);await refresh();await showPack(value);inform(`${entry.name} is ready. You can reopen it without internet.`);
    }catch(error){inform(error instanceof Error?error.message:'The download could not be completed.');}
    finally{busy=false;downloadState='';renderCatalogue();}
}
async function openSaved(item:SavedNeighbourhood){if(busy)return;busy=true;renderCatalogue();inform('Opening saved map…');try{await showPack(await openNeighbourhood(scope,item.entry));inform('');}catch(error){inform(error instanceof Error?error.message:'Could not open this map.');}finally{busy=false;renderCatalogue();}}
async function removeSaved(item:SavedNeighbourhood){if(busy)return;busy=true;try{await removeNeighbourhood(scope,item.entry);await refresh();inform('Downloaded map removed. Saved walks and your profile are unchanged.');}catch{inform('Could not remove this map.');}finally{busy=false;renderCatalogue();}}
function resetResult(){planSequence++;planner?.close();planner=null;results.hidden=true;results.replaceChildren();map?.setRoute(null);planStatus.textContent='';planButton.disabled=!pack?.info.routing;}
function selectedStart(){return pack?.starts.find(s=>s.id===from.value);}
function selectedPlace(){return places.find(p=>p.id===destination.value);}
function updatePoints(){const start=selectedStart(),place=selectedPlace();map?.setPoints(start?.coordinates??null,tripType.value==='return'?null:place?[place.lat,place.lng]:null);}
function filterPlaces(){const previous=destination.value,q=search.value.trim().toLowerCase();const found=places.filter(a=>!q||`${a.name} ${a.category} ${a.kind}`.toLowerCase().includes(q));destination.replaceChildren();option(destination,'','Choose a mapped place');const shown=found.slice(0,200);for(const a of shown)option(destination,a.id,`${a.name} · ${a.kind==='destination'?a.category:a.kind}`);if(shown.some(a=>a.id===previous))destination.value=previous;el('place-count').textContent=`${found.length.toLocaleString()} matching places${found.length>shown.length?' · refine your search to see more':''}.`;updatePoints();}
function needText(needs:WalkingNeeds){return [needs.step_free?'Step-free required':'Steps may be included',`Maximum mapped slope ${needs.max_slope_pct}%`,needs.min_clear_width_m!==null?`Clear width ≥ ${needs.min_clear_width_m} m`:'',needs.avoid_uncontrolled_crossings?'Controlled crossings required':'',needs.avoid_uneven_surfaces?'Avoid uneven surfaces':'',needs.require_tactile_crossings?'Tactile crossings required':'',needs.require_audible_crossings?'Audible crossings required':'',needs.require_tactile_continuity?'Checked tactile continuity required':'',needs.verified_only?'Current verified evidence required':'',needs.require_rests?`Verified rest every ${needs.rest_interval_min} min`:''].filter(Boolean).join(' · ');}
async function showPack(value:NeighbourhoodPack){
    resetResult();map?.dispose();map=null;pack=value;profile=deviceSettings();places=neighbourhoodDestinations(value.snapshot.walking.assets);
    catalogueView.hidden=true;plannerView.hidden=false;el('pack-name').textContent=value.info.name;
    el('pack-date').textContent=`Snapshot ${formatDate(value.info.network_date)} · ${value.info.counts.paths.toLocaleString()} mapped path segments`;
    el('profile-short').textContent=`${PROFILES[profile.profile].label} · ${profile.needs.step_free?'step-free required':'saved walking preferences'}`;
    el('profile-summary').textContent=needText(profile.needs);from.replaceChildren();for(const s of value.starts)option(from,s.id,s.label);
    budget.replaceChildren();for(const min of WALK_BUDGETS)option(budget,String(min),`${min} min`);const chosen=String(profile.needs.budget_min);if(![...budget.options].some(o=>o.value===chosen))option(budget,chosen,`${chosen} min`);budget.value=chosen;
    departure.value=malaysiaInput(new Date().toISOString());tripType.value='journey';destination.required=true;el('destination-fields').hidden=false;search.value='';filterPlaces();
    el('offline-notice').textContent='The downloaded area is the planning boundary. Live weather, shared reports, current repairs and indoor floor navigation are not available. Use a mapped public building entrance for an outdoor approach.';
    el('source-list').replaceChildren();for(const s of value.sources){const item=add('p',undefined,el('source-list'),'small padded');add('strong',s.name,item);add('span',` · ${s.license}${s.data_at?' · '+s.data_at:''}`,item);try{const u=new URL(s.url);if(u.protocol==='https:'){const a=add('a','Source',item,'source-link');a.href=u.href;a.target='_blank';a.rel='noreferrer';}}catch{/* metadata can be incomplete */}}
    add('p',`${value.info.counts.qualified_heights} height-qualified building features · ${value.info.counts.canopy} modelled canopy shapes · ${value.info.counts.survey_targets} survey targets. These are not field checks.`,el('source-list'),'small');
    map=createOfflineMap(el<HTMLCanvasElement>('map'),value,text=>{el('map-scale').textContent=`Approx. view scale · ${text}`;});map.setTheme(theme);updatePoints();map.reset();
    planButton.disabled=!value.info.routing;if(!value.info.routing)planStatus.textContent='This pack has map details but no usable mapped start and place list.';
    window.scrollTo(0,0);el('pack-name').setAttribute('tabindex','-1');el('pack-name').focus({preventScroll:true});
}
const modes:Record<Mode,string>={direct:'Direct',coolest:'Shade-weighted',sheltered:'Roof-cover weighted',safest:'Access-weighted'};
function renderPlan(plan:JourneyPlan,input:{origin:[number,number];needs:WalkingNeeds},snapshot:NeighbourhoodPack['snapshot']){
    results.hidden=false;results.replaceChildren();add('h2','Your offline route options',results);
    if(!plan.recommended||!Object.keys(plan.routes).length){add('p','No matching route in this downloaded map.',results,'notice');for(const reason of plan.reasons)add('p',reason,results,'small');add('p','Your access and rest requirements have not been relaxed. Try another mapped place, a different start, a larger downloaded area, or current online conditions.',results,'small');return;}
    add('p','Estimated routes on the saved network. None is a current verified route.',results,'small');const choices=add('div',undefined,results,'route-cards'),body=add('div',undefined,results,'stack');const routeButtons=new Map<Mode,HTMLButtonElement>();
    function select(mode:Mode,route:JourneyRoute){
        for(const [id,b] of routeButtons)b.setAttribute('aria-pressed',String(id===mode));map?.setRoute(route);body.replaceChildren();
        add('h3',`${modes[mode]} · ${Math.ceil(route.total_min)} min · ${Math.round(route.length_m)} m`,body);
        add('p',`${Math.round(route.unsheltered_m??route.length_m)} m outside known roof cover · ${route.unchecked_segments} unchecked segments${route.sun_exposure?` · ${Math.round(route.sun_exposure.unknown_m)} m with unknown shade`:''}`,body,'small');
        const viewMap=button('View route on map',body,()=>{const canvas=el<HTMLCanvasElement>('map');canvas.scrollIntoView({block:'center'});canvas.focus({preventScroll:true});});viewMap.setAttribute('aria-label','View route on map');
        const actions=add('div',undefined,body,'route-actions');button('Save offline walk',actions,()=>{
            try{const library=readLibrary(localStorage);if(library.warning)throw Error(library.warning);
                const walk=createWalkPack(route,profile.profile,input.needs,input.origin,snapshot.edges,snapshot.walking,new Date().toISOString(),pack?.info.network_date??null);
                walk.title=`Offline · ${walk.title}`;writeLibrary({...library.library,packs:[...library.library.packs,walk]},localStorage);inform('Saved privately in your offline walk collection.');}
            catch(error){inform(error instanceof Error?error.message:'Walk could not be saved.');}
        },'primary');const link=add('a','Open saved walks',actions);link.href=new URL('offline-walks.html',scope).href;
        const timeline=add('details',undefined,body,'profile');add('summary','Step-by-step directions',timeline);const list=add('ol',undefined,timeline,'timeline');
        for(const step of walkTimeline(route,snapshot.edges,snapshot.walking.verifications,language)){const li=add('li',undefined,list);add('strong',step.title,li);add('p',step.detail,li);if('speechSynthesis' in window)button('Read aloud',li,()=>{const u=new SpeechSynthesisUtterance(`${step.title}. ${step.detail}`);u.lang=language==='ms'?'ms-MY':'en-MY';u.rate=.9;speechSynthesis.cancel();speechSynthesis.speak(u);});}
        add('p','Speech availability depends on the voices installed on this device. Directions do not tell you when it is safe to cross.',timeline,'small');
    }
    // Different cost profiles may find precisely the same journey. Present it
    // once rather than implying a shade or access improvement that isn't there.
    const order=[plan.recommended,...(['direct','coolest','sheltered','safest'] as Mode[]).filter(mode=>mode!==plan.recommended)];
    const groups=new Map<string,{mode:Mode;route:JourneyRoute;labels:string[]}>();
    for(const mode of order){const route=plan.routes[mode];if(!route)continue;const key=JSON.stringify([route.coordinates,route.entrance.id,route.rest_stops.map(s=>s.id),route.total_min]);const previous=groups.get(key);if(previous)previous.labels.push(modes[mode]);else groups.set(key,{mode,route,labels:[modes[mode]]});}
    for(const {mode,route,labels} of groups.values()){const b=button(modes[mode],choices,()=>select(mode,route),'route-choice');add('span',`${Math.ceil(route.total_min)} min · ${Math.round(route.length_m)} m${mode===plan.recommended?' · suggested':''}`,b);if(labels.length>1)add('span',`Same journey found for ${labels.join(', ')}.`,b);routeButtons.set(mode,b);}
    const selected=plan.routes[plan.recommended];if(selected)select(plan.recommended,selected);
}
el<HTMLFormElement>('trip-form').onsubmit=event=>{
    event.preventDefault();const current=pack,start=selectedStart(),place=selectedPlace(),at=fromMalaysiaInput(departure.value);
    if(!current||!start||(tripType.value==='journey'&&!place)||!at){planStatus.textContent='Choose a mapped start, destination and Malaysia departure time.';return;}
    resetResult();const sequence=++planSequence;planButton.disabled=true;planStatus.textContent='Comparing paths on this device…';
    const needs={...profile.needs,budget_min:Number(budget.value)},input={origin:start.coordinates,start_asset_id:start.asset_id,profile:profile.profile,needs,departure_at:at};
    let privateLibrary;try{privateLibrary=readLibrary(localStorage).library;}catch{privateLibrary={packs:[],history:[],updates:[]};}
    const updates=privateLibrary.updates.filter(u=>u.dataset_id===current.info.dataset_id&&u.area_id===current.info.area);
    let deviceRecords:unknown=[];try{deviceRecords=JSON.parse(localStorage.getItem(`townshipgo:hazards:v1:${current.info.area}`)??'[]');}catch{/* private data may be unavailable */}
    const snapshot={...current.snapshot,walking:withPersonalUpdates(current.snapshot.walking,updates,at),hazards:offlineDeviceHazards(current,deviceRecords),weather:undefined};
    if(snapshot.hazards.length||updates.length)el('offline-notice').textContent='Matching condition reports on this device are included as unverified observations. Live shared reports, weather and repairs remain unavailable.';
    planner=createPlannerClient(snapshot,new URL('planning-entry.js',import.meta.url).href);
    const command=tripType.value==='return'?{type:'return' as const,input}:{type:'journey' as const,input:{...input,destination:place!}};
    void planner.run<JourneyPlan>(command).then(plan=>{if(sequence!==planSequence)return;planStatus.textContent='';renderPlan(plan,input,snapshot);results.scrollIntoView({block:'start'});}).catch(()=>{if(sequence===planSequence)planStatus.textContent='Offline search could not finish. Try a closer place or smaller time budget.';}).finally(()=>{if(sequence===planSequence){planner?.close();planner=null;planButton.disabled=false;}});
};
for(const control of [from,destination,budget,departure])control.addEventListener('change',()=>{resetResult();updatePoints();});
search.addEventListener('input',()=>{resetResult();filterPlaces();});tripType.onchange=()=>{resetResult();el('destination-fields').hidden=tripType.value==='return';destination.required=tripType.value==='journey';updatePoints();};
filter.onchange=renderCatalogue;el<HTMLButtonElement>('refresh').onclick=()=>void refresh();
el<HTMLButtonElement>('back-to-maps').onclick=()=>{resetResult();map?.dispose();map=null;pack=null;plannerView.hidden=true;catalogueView.hidden=false;inform('');window.scrollTo(0,0);};
el<HTMLButtonElement>('zoom-in').onclick=()=>map?.zoomIn();el<HTMLButtonElement>('zoom-out').onclick=()=>map?.zoomOut();el<HTMLButtonElement>('reset-map').onclick=()=>map?.reset();
el<HTMLSelectElement>('map-theme').onchange=event=>{theme=normaliseMapTheme((event.target as HTMLSelectElement).value);map?.setTheme(theme);};
window.addEventListener('pagehide',()=>{planner?.close();map?.dispose();});
void refresh();
