import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_QUEST,normaliseQuest,questNeeds,questFilter,shuffleEligible,learnQuest,emptyQuestTaste,planSidequest} from '../lib/sidequest.ts';
import {applyDiscoveryData,floorLabel,mapLevels,questPlaceAllowed} from '../lib/discovery-data.ts';
import {planIndoorJourney} from '../lib/indoor-routing.ts';
import {applyIndoorSurvey} from '../lib/indoor-survey.ts';
import {validRecommendation,validVenueFacts} from '../lib/discovery-contributions.ts';
import {planJourney} from '../lib/journeys.ts';
import {planErrands,readErrands,errandRequestFromRoute} from '../lib/errand-planner.ts';
import {createWalkPack,emptyLibrary,readLibrary,writeLibrary} from '../lib/walk-library.ts';
import {nodes,edges,asset,data,input,record,AT} from './helpers/journey-fixture.mjs';

// Synthetic test fixtures only; nothing is published in a source catalogue.
const venue=(id,properties={},kind='food')=>({...asset(id,'destination',1,.8),name:'Test venue '+id,category:kind,properties:{discovery_category:'restaurant',opening_hours:'24/7',...properties}});
function questFixture(){
    const assets=[venue(100,{discovery_cuisine:'malay;indian',discovery_diet_vegetarian:'yes',discovery_price_min:5,discovery_price_max:10,discovery_review_count:3,discovery_rating:4.5}),
        venue(110,{discovery_cuisine:'malay',discovery_price_min:10,discovery_price_max:15,discovery_review_count:2,discovery_rating:5}),
        venue(120,{discovery_cuisine:'indian',opening_hours:'Mo 00:00-01:00'}),
        {...venue(130),name:'Test Nightclub',properties:{discovery_category:'nightclub'}},
        venue(140,{discovery_cuisine:'malay',discovery_price_min:5,discovery_price_max:8,discovery_review_count:3,discovery_rating:4}),
        venue(150,{discovery_cuisine:'malay',discovery_indoor_required:true,discovery_building:'building'}),
        venue(160,{},'park')];
    const entrances=assets.map(a=>({...asset(Number(a.id)+1,'entrance',1,.8,a.id),properties:{step_free:true,path_connection:true,opening_hours:'24/7'}}));
    const walking={...data(false),area_id:'pasar-seni',dataset_id:'test',assets:[...assets,...entrances]};
    return {nodes,edges,walking,hazards:[]};
}
test('Sidequest normalises input and enforces known cuisine, diet, price, minimum rating and public destination filters',()=>{
    const f=normaliseQuest({activity:'food',minutes:999,spending:'10',minimumRating:4,cuisine:' MALAY ',diet:'vegetarian'});
    assert.equal(f.minutes,15);assert.equal(f.cuisine,'malay');
    const s=questFixture();
    assert.deepEqual(s.walking.assets.filter(a=>questFilter(a,f)).map(a=>a.id),['100']);
    assert.ok(!questPlaceAllowed(s.walking.assets.find(a=>a.id==='130')));
    assert.ok(!questPlaceAllowed({...venue(170),name:'Test coffee bar'}));
    const n=questNeeds(input({step_free:true,require_rests:true,verified_only:true}).needs,{...DEFAULT_QUEST,minutes:10,prefer:'shelter'});
    assert.equal(n.step_free,true);assert.equal(n.require_rests,true);assert.equal(n.verified_only,true);assert.deepEqual(n.comfort,['shelter']);
});
test('Sidequest shuffle is deterministic for a seed, weighted and without repeats; learning is opt-in and bounded',()=>{
    const pool=Array.from({length:20},(_,i)=>({id:String(i),score:i+1}));
    const first=shuffleEligible(pool,42,['1','2']);
    assert.deepEqual(first,shuffleEligible(pool,42,['1','2']));
    assert.notDeepEqual(first,shuffleEligible(pool,17,['1','2']));
    assert.equal(first.length,new Set(first.map(p=>p.id)).size);assert.ok(!first.some(p=>['1','2'].includes(p.id)));
    const before=emptyQuestTaste(),a=venue(100,{discovery_cuisine:'malay'});
    assert.equal(learnQuest(before,a,true),before);
    let t={...before,enabled:true};for(let i=0;i<20;i++)t=learnQuest(t,a,true);
    assert.equal(t.weights['cuisine:malay'],4);assert.deepEqual(t.liked,['100']);
    t=learnQuest(t,a,false);assert.deepEqual(t.liked,[]);assert.deepEqual(t.dismissed,['100']);
});
test('every offered Sidequest has a feasible mapped walk, no closed/private/indoor guesses; no-repeat and strict needs',()=>{
    const s=questFixture(),base={...input({step_free:false,budget_min:15}),profile:'everyday'};
    const request={filters:{...DEFAULT_QUEST,activity:'food',minutes:10,openOnly:true},seed:42};
    const q=planSidequest(s,base,request);
    assert.ok(q.options.length>=2,q.reason);
    assert.ok(q.options.every(o=>o.route.total_min<=10&&o.hours==='open'&&!['120','130','150'].includes(o.id)));
    const next=planSidequest(s,base,{...request,seed:7,seen:q.options.map(o=>o.id),examined:q.examined});
    assert.ok(next.options.every(o=>!q.options.some(x=>x.id===o.id)));
    assert.equal(planSidequest(s,{...base,needs:{...base.needs,verified_only:true}},request).options.length,0);
    const short=planSidequest(s,base,{...request,filters:{...request.filters,maxDistanceM:250}});
    assert.ok(short.options.every(o=>o.route.length_m<=250));
    const price=planSidequest(s,base,{...request,filters:{...request.filters,minimumRating:4,spending:'10'}});
    assert.deepEqual(new Set(price.options.map(o=>o.id)),new Set(['100','140']));
});
test('a single-stop return outing includes visit and return time and survives saved-pack validation',()=>{
    const s=questFixture(),base={...input({step_free:false,budget_min:15}),profile:'everyday'};
    const q=planSidequest(s,base,{seed:42,filters:{...DEFAULT_QUEST,activity:'food',minutes:15,returnToStart:true,dwell:5}});
    assert.ok(q.options.length,q.reason);
    for(const option of q.options){
        assert.equal(option.route.errand_stops.length,1);assert.equal(option.route.errand_stops[0].dwell_min,5);
        assert.deepEqual(option.route.coordinates.at(-1),base.origin);assert.ok(option.route.total_min>=5&&option.route.total_min<=15);
        assert.equal(readErrands(JSON.stringify(errandRequestFromRoute(option.route))).stops.length,1);
        const p=createWalkPack(option.route,base.profile,base.needs,base.origin,edges,s.walking,AT);
        let text='';const storage={setItem:(_,v)=>{text=v;},getItem:()=>text};
        writeLibrary({...emptyLibrary(),packs:[p]},storage);
        assert.equal(readLibrary(storage).library.packs.length,1);
    }
    const long={...s,edges:edges.map(e=>({...e,length_m:e.length_m*3}))};
    assert.equal(planSidequest(long,base,{seed:1,filters:{...DEFAULT_QUEST,activity:'food',minutes:15,returnToStart:true,dwell:0,maxDistanceM:250}}).options.length,0);
    assert.equal(planJourney(nodes,edges,s.walking,{...base,destination:s.walking.assets[0],max_distance_m:10}).recommended,null);
    const blocked=planErrands(nodes,edges,s.walking,base,{stops:[{place_id:'150',dwell_min:0}],return_to_start:true,compare_order:false});
    assert.equal(blocked.recommended,null);
    assert.equal(planJourney(nodes,edges,s.walking,{...base,destination:s.walking.assets.find(a=>a.id==='150')}).recommended,null);
});

function indoorFixture(){
    const n=[{id:1,lat:3,lng:101},{id:2,lat:3,lng:101.0001},{id:3,lat:3,lng:101.0002},{id:4,lat:3,lng:101.0003},{id:5,lat:3,lng:101.0004}];
    const e=n.slice(0,-1).map((a,i)=>({...edges[0],id:i+1,osm_way_id:1000+i,from_node:a.id,to_node:n[i+1].id,length_m:12,
        geometry:[[a.lng,a.lat],[n[i+1].lng,n[i+1].lat]],covered:true,name:'Fixture corridor',has_steps:i===2}));
    const link=(index,from,to,kind='corridor')=>({edge_id:e[index].id,from_floor:from,to_floor:to,kind,source_ref:'https://www.openstreetmap.org/way/'+e[index].osm_way_id});
    const makePoint=(id,index,floor,eid,fraction)=>({id,kind:'checkpoint',name:id,floor,coordinates:[n[index].lat,n[index].lng],source_ref:'https://www.openstreetmap.org/way/'+(1000+eid-1),anchor:{edge_id:eid,fraction}});
    const place={...makePoint('door',4,1,4,1),kind:'place',asset_id:'100',door_ref:'https://www.openstreetmap.org/node/100'};
    const b={id:'building',name:'Fixture building',centre:[3,101.0002],bounds:[2.9998,101.00008,3.0002,101.0005],
        footprint:[[[[101.0001,2.9998],[101.0005,2.9998],[101.0005,3.0002],[101.0001,3.0002],[101.0001,2.9998]]]],
        source_ref:'https://www.openstreetmap.org/way/1',floors:[{level:0,label:'G',places:0,features:0},{level:1,label:'L1',places:1,features:0}],
        links:[link(1,0,0),link(2,0,1,'stairs'),link(3,1,1)],joins:[{node_id:2,floor:0}],interior_edges:[2,3,4],
        points:[makePoint('entry',1,0,2,0),place],features:[]};
    const dest={...venue(100,{discovery_building:'building',discovery_indoor_required:true,discovery_anchor:'door'}),lat:3,lng:101.0004,edge_id:null,edge_fraction:null};
    const walking={area_id:'pasar-seni',dataset_id:'test',assets:[dest],verifications:[],as_of:AT};
    const c={version:1,area:'pasar-seni',dataset_id:'test',places:{100:{source_ref:dest.source_ref,building_id:'building',levels:[1],indoor_required:true,anchor_id:'door'}},buildings:[b],counts:{},attribution:'Fixture only'};
    return {snapshot:{nodes:n,edges:e,walking,hazards:[]},b,c,base:{...input({step_free:false,budget_min:10}),profile:'everyday'}};
}
test('indoor routing crosses only real floor connectors, preserves outdoor start and rejects stairs for step-free needs',()=>{
    const {snapshot,b,base}=indoorFixture(),request={building:b,start:'outside',target:'door',dataset_id:'test'};
    const r=planIndoorJourney(snapshot,base,request);
    assert.ok(r.route,r.reason);assert.deepEqual(r.route.coordinates[0],base.origin);
    assert.ok(r.steps.some(s=>s.from_floor===null&&s.to_floor===null));
    assert.ok(r.steps.some(s=>s.from_floor===0&&s.to_floor===1&&s.connector==='stairs'));
    assert.equal(planIndoorJourney(snapshot,{...base,needs:{...base.needs,step_free:true}},request).route,null);
    assert.equal(planIndoorJourney(snapshot,base,{...request,building:{...b,links:b.links.filter(l=>l.kind!=='stairs')}}).route,null);
    assert.equal(planIndoorJourney(snapshot,base,{...request,building:{...b,joins:[]}}).route,null);
    assert.equal(planIndoorJourney(snapshot,base,{...request,dataset_id:'old'}).route,null);
    const wrong={...b,points:b.points.map(p=>p.id==='door'?{...p,floor:0}:p)};
    assert.equal(planIndoorJourney(snapshot,base,{...request,building:wrong}).route,null);
    const stopped={...snapshot,walking:{...snapshot.walking,verifications:[record('path',3,{path_open:false})]}};
    assert.equal(planIndoorJourney(stopped,base,request).route,null);
});
test('lift routes require current operational evidence; directory corrections never create a new route',()=>{
    const {snapshot,b,base,c}=indoorFixture();
    const b2={...b,links:b.links.map(l=>l.kind==='stairs'?{...l,kind:'lift'}:l)};
    const s={...snapshot,edges:snapshot.edges.map(e=>e.id===3?{...e,has_steps:false}:e)};
    const request={building:b2,start:'entry',target:'door',dataset_id:'test'};
    assert.equal(planIndoorJourney(s,base,request).route,null);
    s.walking={...s.walking,verifications:[record('path',3,{path_open:true,level_connection_checked:true})]};
    assert.ok(planIndoorJourney(s,base,request).route);
    const patched=applyDiscoveryData(snapshot.walking,c,[{asset_id:'100',facts:{floor_level:2,unit:'2-1'}}]);
    assert.equal(patched.assets[0].properties.discovery_anchor,undefined);
    assert.equal(planIndoorJourney({...snapshot,walking:patched},base,{...request,building:b}).route,null);
    assert.deepEqual(mapLevels('B1'),[]);assert.deepEqual(mapLevels('-1;0;2-3'),[-1,0,2,3]);assert.equal(floorLabel(-1),'B1');
});
test('licensed supplementary indoor maps validate bounds, floor and graph anchors before a staged import',()=>{
    const {snapshot,c,b}=indoorFixture();
    const source={name:'Fixture only',url:'https://example.org/public-directory',license:'CC-BY-4.0',observed_at:'2026-11-17',rights_confirmed:true};
    const point={id:'door',kind:'place',name:'Fixture surveyed door',floor:1,unit:'1-04',coordinates:[3,101.0004],asset_id:'100',anchor:{edge_id:4,fraction:1},connection_checked:true,door_id:'door-04'};
    const survey={version:1,area:c.area,dataset_id:c.dataset_id,source,buildings:[{building_id:b.id,floor_labels:{1:'Level 1'},points:[point]}]};
    const result=applyIndoorSurvey(c,snapshot.edges,survey);
    assert.equal(result.buildings[0].points.find(p=>p.id==='door').unit,'1-04');
    assert.equal(result.counts.exact_doors,1);assert.equal(result.buildings[0].floors.find(f=>f.level===1).label,'Level 1');
    assert.throws(()=>applyIndoorSurvey(c,snapshot.edges,{...survey,dataset_id:'old'}),/different map/);
    assert.throws(()=>applyIndoorSurvey(c,snapshot.edges,{...survey,source:{...source,rights_confirmed:false}}),/licence/);
    for(const bad of [{...point,connection_checked:false},{...point,floor:0},{...point,coordinates:[3,101.00045]},{...point,coordinates:[101.0004,3]}]){
        assert.throws(()=>applyIndoorSurvey(c,snapshot.edges,{...survey,buildings:[{building_id:b.id,points:[bad]}]}));
    }
    const directory=applyIndoorSurvey(c,snapshot.edges,{...survey,buildings:[{building_id:b.id,points:[{...point,anchor:undefined}]}]});
    assert.equal(directory.counts.exact_doors,0);assert.equal(directory.places['100'].anchor_id,undefined);
});
test('only structured public contribution fields and valid rated tags are accepted',()=>{
    assert.deepEqual(validRecommendation({rating:4,tags:['food','food','family']}),{rating:4,tags:['food','family']});
    assert.throws(()=>validRecommendation({rating:5,tags:['private text']}));
    assert.throws(()=>validRecommendation({rating:5.5,tags:[]}));
    assert.deepEqual(validVenueFacts({floor_level:0,unit:'G-01',opening_hours:'Mo-Fr 09:00-18:00',price_min_rm:8,price_max_rm:15}),{unit:'G-01',opening_hours:'Mo-Fr 09:00-18:00',floor_level:0,price_min_rm:8,price_max_rm:15});
    for(const bad of [{price_min_rm:10,price_max_rm:5},{exact_gps:[3,101]},{floor_level:1000},{opening_hours:'always maybe'}])assert.throws(()=>validVenueFacts(bad));
});
