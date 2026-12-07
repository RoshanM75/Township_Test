import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { optimizeRepairs } from '../lib/repair-optimizer.ts';
import { repairCandidates, infrastructureCandidates, connectionScenario } from '../lib/maintenance-impact.ts';
import { loadPagesPilot } from '../scripts/pilot-export.mjs';
import { withMappedDetails } from '../lib/pilot-walking-details.ts';
import { dispatchPlan } from '../lib/planning-dispatch.ts';

const at='2026-11-25T04:00:00Z';
const node=(id,x,y=0)=>({id,lat:3+y*.0005,lng:101+x*.0005});
const edge=(id,a,b,changes={})=>({id,from_node:a.id,to_node:b.id,geometry:[[a.lng,a.lat],[b.lng,b.lat]],length_m:60,
    is_crossing:false,has_steps:false,pedestrian_access:true,clear_width_m:2,surface_rating:1,kind:'footway',name:'Segment '+id,
    has_kerb_ramp:null,slope_pct:0,crossing_type:null,crossing_width_m:null,ped_green_s:null,cycle_s:null,lit_ratio:null,
    lighting_source:null,shade_midday:null,shade_morning:null,shade_afternoon:null,shade_source:null,...changes});
const place=(id,e,category='healthcare')=>{
    const [lng,lat]=e.geometry.at(-1);
    const p={id,name:id,parent_id:null,external_id:null,kind:'destination',category,lng,lat,source:'survey',
        source_ref:'Synthetic topology fixture',properties:{opening_hours:'24/7'},edge_id:null,edge_fraction:null,
        connection_distance_m:null,anchor_lat:null,anchor_lng:null};
    return [p,{...p,id:id+'-entrance',parent_id:id,kind:'entrance',edge_id:e.id,edge_fraction:1,connection_distance_m:0,anchor_lat:lat,anchor_lng:lng,
        properties:{available:true,step_free:true,opening_hours:'24/7'}}];
};
const chain=()=>{
    const nodes=[node(1,0),node(2,1),node(3,2),node(4,3),node(5,4)];
    const edges=nodes.slice(1).map((n,i)=>edge(i+1,nodes[i],n,i===1||i===2?{has_steps:true}:{}));
    const assets=place('Clinic',edges.at(-1));
    return {nodes,edges,walking:{assets,verifications:[],as_of:at},hazards:[]};
};
const defaults=(snapshot)=>({projects:repairCandidates(snapshot.edges,snapshot.walking,[]).map(s=>({scenario:s,cost:45})),
    budget:90, origins:[{id:'one',label:'West gate',coordinates:[3,101]}],profiles:['wheelchair'],
    departure_at:at,minutes:10,priority:'essentials',essentialTypes:['healthcare'],essentialIds:[],controlledCrossings:false});

test('joint exact evaluation opens a clinic only when both consecutive barriers change; simulations cannot mutate source evidence',()=>{
    const snapshot=chain(),original=JSON.stringify(snapshot),request=defaults(snapshot);
    const report=dispatchPlan(snapshot,{type:'optimize',request});
    assert.equal(report.method,'exact');assert.equal(report.evaluated,4);
    assert.equal(report.winner.cost,90);assert.equal(report.winner.unspent,0);
    assert.deepEqual(report.winner.projectIds,['steps:2','steps:3']);
    const [g]=report.winner.groups;
    assert.equal(g.before,0);assert.equal(g.after,1);assert.deepEqual(g.essentials.map(p=>p.id),['Clinic']);
    assert.ok(g.afterLines.length>g.beforeLines.length);
    assert.ok(g.uncheckedAfter>0);
    for(const other of report.alternatives)assert.equal(other.groups[0].essentials.length,0);
    assert.equal(JSON.stringify(snapshot),original);
});

test('unknown costs stay unpriced, exact decimal budgets and an empty feasible set are supported',()=>{
    const snapshot=chain(),request=defaults(snapshot);
    request.projects[0].cost=null;request.projects[1].cost=45.01;request.budget=45;
    const skipped=optimizeRepairs(snapshot,request);
    assert.equal(skipped.unknown.length,1);assert.equal(skipped.overBudget.length,1);
    assert.equal(skipped.evaluated,1);assert.equal(skipped.winner.cost,0);assert.equal(skipped.winner.pointsPerThousand,null);
    request.projects[0].cost=0.1;request.projects[1].cost=.2;request.budget=.3;
    const cents=optimizeRepairs(snapshot,request);
    assert.equal(cents.winner.cost,.3);assert.equal(cents.winner.unspent,0);
    assert.throws(()=>optimizeRepairs(snapshot,{...request,budget:-1}));
    assert.throws(()=>optimizeRepairs(snapshot,{...request,budget:.001}));
});

test('overlapping alternatives share one destination, and constrained profiles retain separate before and after counts',()=>{
    const s=chain();s.nodes.push(node(6,2,1));s.edges.push(edge(5,s.nodes[1],s.nodes[5],{has_steps:true}),edge(6,s.nodes[5],s.nodes[3]));
    const req=defaults(s);req.profiles=['everyday','wheelchair'];req.budget=200;
    const result=optimizeRepairs(s,req);
    assert.equal(result.distinctGains,1);
    assert.equal(result.winner.groups[0].before,1);assert.equal(result.winner.groups[0].after,1);
    assert.equal(result.winner.groups[1].before,0);assert.equal(result.winner.groups[1].after,1);
    assert.ok(result.winner.groups.every(g=>g.gained.length<=1));
    const shorterAlternative={...req,projects:req.projects.filter(p=>p.scenario.id==='steps:5')};
    assert.equal(optimizeRepairs(s,shorterAlternative).winner.groups[1].after,1);
});

test('directed disconnected topology, restricted crossings, inaccessible toilets, and expired evidence remain explicit',()=>{
    const s=chain();
    s.edges[1]={...s.edges[1],has_steps:false,is_crossing:true,crossing_type:'uncontrolled',has_kerb_ramp:true};
    s.edges[2]={...s.edges[2],has_steps:false};
    s.walking.assets.push({...s.walking.assets[1],id:'toilet',parent_id:null,kind:'toilet',properties:{opening_hours:'24/7'}});
    s.walking.verifications.push({id:'old',target_type:'crossing',target_id:'2',status:'verified',observed_at:'2026-01-01T00:00:00Z',
        created_at:'2026-01-01T00:00:00Z',valid_until:'2026-01-31T00:00:00Z',attributes:{path_open:true},reviewer:'Synthetic survey',method:'site_visit',source_ref:'fixture',notes:''});
    const req=defaults(s);req.controlledCrossings=true;req.essentialTypes=['toilet'];
    const r=optimizeRepairs(s,req);
    assert.equal(r.winner.groups[0].after,2);assert.equal(r.winner.groups[0].essentialAfter,0);
    assert.ok(r.winner.groups[0].uncheckedAfter>0);
    s.edges.pop();
    assert.deepEqual(optimizeRepairs(s,defaults(s)).winner.groups[0].gained,[]);
});

test('bounded search remains deterministic across reordered input, and includes joint long packages',()=>{
    const s=chain();
    const req=defaults(s);
    req.projects.push(...infrastructureCandidates(s.edges,'roof_cover').map(scenario=>({scenario,cost:1})));
    req.projects.push(...infrastructureCandidates(s.edges,'rest_seat').map(scenario=>({scenario,cost:1})));
    req.budget=200;
    const a=optimizeRepairs(s,req), b=optimizeRepairs(s,{...req,projects:[...req.projects].reverse()});
    assert.equal(a.method,'bounded');assert.ok(a.evaluated<=72);assert.deepEqual(a.winner,b.winner);
    assert.ok(a.winner.groups[0].afterMetrics.roof_m>0);
    assert.ok(a.winner.groups[0].afterMetrics.rest_places>0);
    assert.equal(a.distinctGains,1);
});

test('fair ranking can favor the origin with fewer existing places at the same project cost',()=>{
    const s=chain(),rightNodes=s.nodes.map(n=>({...n,id:n.id+10,lat:n.lat+.02}));
    s.edges[2]={...s.edges[2],has_steps:false};
    const rightEdges=s.edges.map((e,i)=>edge(e.id+10,rightNodes[i],rightNodes[i+1],{has_steps:e.has_steps}));
    s.nodes.push(...rightNodes);s.edges.push(...rightEdges);
    s.walking.assets.push(...place('Second clinic',rightEdges.at(-1)));
    for(let i=0;i<12;i++)s.walking.assets.push(...place('Existing clinic '+i,s.edges[0]));
    const req=defaults(s);req.budget=45;req.origins.push({id:'two',label:'North gate',coordinates:[3.02,101]});
    const r=optimizeRepairs(s,req);
    assert.deepEqual(r.winner.projectIds,['steps:12']);
    assert.equal(r.winner.groups[0].before,12);assert.equal(r.winner.groups[1].essentialAfter,1);
});

test('connecting separate graph components is evaluated using actual directed endpoints and the selected time',()=>{
    const s=chain();s.edges.splice(1,2);
    const p=connectionScenario(s.nodes[1],s.nodes[3]);
    const req={...defaults(s),projects:[{scenario:p,cost:20}],budget:20};
    assert.equal(optimizeRepairs(s,req).winner.groups[0].after,1);
    s.walking.assets[1].properties.opening_hours='closed';
    assert.equal(optimizeRepairs(s,req).winner.groups[0].after,0);
});

test('replay the archived Bangsar wheelchair scenario through the package engine, without invented engineering prices',async()=>{
    const bundle=await loadPagesPilot(fileURLToPath(new URL('../data/pasar-seni/bundle.json',import.meta.url)),'pasar-seni');
    const {edges,walking}=withMappedDetails(bundle.graph.edges,bundle.walking,bundle.context);
    const s={nodes:bundle.graph.nodes,edges,walking,hazards:[]};
    const project=repairCandidates(edges,walking,[]).find(v=>v.target_id==='7332149513152');
    const origin=bundle.context.neighbourhoods.find(n=>n.id==='bangsar').start.coordinates;
    const input={...defaults(s),origins:[{id:'bangsar',label:'Bangsar start',coordinates:origin}],projects:[{scenario:project,cost:null}]};
    const actual=optimizeRepairs(s,input);assert.equal(actual.winner.groups[0].before,11);assert.equal(actual.unknown.length,1);
    // Test-only budget units exercise the optimization; these are never offered as project estimates.
    const changed=optimizeRepairs(s,{...input,projects:[{scenario:project,cost:1}],budget:1});
    assert.equal(changed.winner.groups[0].after,14);assert.equal(changed.distinctGains,3);assert.equal(walking.verifications.length,0);
});

test('a repaired lift and surface only lift their own checked blockages inside the projection',()=>{
    const s=chain();s.edges[1]={...s.edges[1],has_steps:false,surface_rating:3};s.edges[2]={...s.edges[2],has_steps:false};
    s.walking.assets[1].properties.lift_available=false;
    const reports=[
        {id:'601',hazard_report_id:'39',asset_id:'Clinic-entrance',edge_id:4,kind:'lift_out',checked_at:at},
        {id:'602',hazard_report_id:'40',edge_id:2,kind:'broken_surface',checked_at:at}];
    s.hazards=[{id:39,edge_id:4,asset_id:'Clinic-entrance',kind:'lift_out',status:'verified'},
        {id:40,edge_id:2,kind:'broken_surface',status:'verified'}];
    const req={...defaults(s),projects:repairCandidates(s.edges,s.walking,reports).map(scenario=>({scenario,cost:2}))};
    const result=optimizeRepairs(s,req);
    assert.equal(result.winner.groups[0].after,1);
    assert.deepEqual(result.winner.projectIds,['case:601','case:602']);
    assert.equal(s.walking.assets[1].properties.lift_available,false);
    assert.equal(s.edges[1].surface_rating,3);
    s.hazards.push({id:67,edge_id:2,kind:'broken_surface',status:'open'});
    assert.equal(optimizeRepairs(s,req).winner.groups[0].after,0);
});

test('reverse endpoint selection has the same identity; a parallel copy of an existing straight link cannot inflate reach',()=>{
    const s=chain();
    const a=connectionScenario(s.nodes[0],s.nodes[1]),b=connectionScenario(s.nodes[1],s.nodes[0]);
    assert.deepEqual(a,b);
    const r=optimizeRepairs(s,{...defaults(s),projects:[{scenario:a,cost:10}]});
    assert.equal(r.invalid.length,1);assert.deepEqual(r.winner.projectIds,[]);
});
