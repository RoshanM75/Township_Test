import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { planJourney } from '../lib/journeys.ts';
import { rankSurveyChecks, surveyScenarios, surveyExport } from '../lib/survey-priority.ts';
import { data, edges, nodes, AT, record } from './helpers/journey-fixture.mjs';

const start={id:'sample',label:'Synthetic start',coordinates:[3,101]};
const synthetic=data(false);
synthetic.dataset_id='synthetic-fixture-only';
function traceFixture(walking=synthetic){
    return surveyScenarios(start,walking.assets,AT).map(scenario=>({
        scenario,plan:planJourney(nodes,edges,walking,scenario.input,[],null,['direct']),
    }));
}

test('sample selection balances service categories and preserves mobility and required-rest constraints',()=>{
    const traces=traceFixture();
    assert.equal(new Set(traces.map(t=>t.scenario.service)).size,2);
    assert.equal(traces.length,4);
    assert.ok(traces.filter(t=>t.scenario.input.profile==='wheelchair').every(t=>t.scenario.input.needs.step_free));
    assert.ok(traces.filter(t=>t.scenario.input.profile==='cane_walker').every(t=>t.scenario.input.needs.require_rests&&t.scenario.input.needs.rest_interval_min===5));
    const remote={...synthetic.assets[0],id:'remote',lat:8};
    assert.deepEqual(surveyScenarios(start,[remote],AT),[]);
    assert.deepEqual(surveyScenarios(start,synthetic.assets,AT),surveyScenarios(start,[...synthetic.assets].reverse(),AT));
});

test('only field-specific gaps on the actual route or an explicit no-route diagnostic enter the ranking',()=>{
    const traces=traceFixture();
    const walking={...synthetic,verifications:[record('path',1,{slope_pct:1},{valid_until:AT}),
        record('path',1,{surface_rating:1},{status:'reported',valid_until:null})]};
    const result=rankSurveyChecks(edges,walking,traces);
    const path=result.pending.find(r=>r.id==='1');
    assert.ok(path);assert.ok(path.scenarios.length<=traces.length);
    assert.equal(path.fields.find(f=>f.key==='slope_pct').state,'expired');
    assert.equal(path.fields.find(f=>f.key==='surface_rating').state,'community-reported');
    assert.equal(result.coverage.stale,1);
    const confirmed=record('path',1,{slope_pct:1},{observed_at:AT});
    const newResult=rankSurveyChecks(edges,{...walking,verifications:[...walking.verifications,confirmed]},[...traces,traces[0]]);
    assert.equal(newResult.coverage.stale,0);
    assert.equal(newResult.coverage.site,result.coverage.site+1);
    assert.equal(newResult.coverage.fields,result.coverage.fields);
    assert.equal(newResult.outcomes.length,traces.length);
    assert.ok(!result.pending.some(r=>r.id==='999999'));
    const unrelated=rankSurveyChecks(edges,walking,[{...traces[0],plan:{routes:{},recommended:null,reasons:['No connection'],issue:{kind:'connection'}}}]);
    assert.equal(unrelated.pending.length,0);assert.equal(unrelated.outcomes[0].routeFound,false);
});

test('exports retain source geometry, evidence timestamps, priority and safe CSV cells',()=>{
    const result=rankSurveyChecks(edges,synthetic,traceFixture());
    result.pending[0]={...result.pending[0],label:' =untrusted, "name"'};
    const geo=JSON.parse(surveyExport('um-campus',result,'geojson'));
    assert.equal(geo.features.length,result.pending.length);
    assert.deepEqual(geo.features[0].geometry,result.pending[0].geometry);
    assert.equal(geo.features[0].properties.dataset,'synthetic-fixture-only');
    assert.ok(geo.features.every(f=>f.properties.observed_at===''&&f.properties.fields.every(field=>field.observed_at===null)));
    assert.match(surveyExport('um-campus',result,'csv'),/"' =untrusted, ""name"""/);
});

test('archived UM campus worklist uses real routes, separate failed searches and source-addressable checks',async()=>{
    const bundle=JSON.parse(await readFile(new URL('../data/um-campus/bundle.json',import.meta.url),'utf8'));
    const departure='2026-12-01T04:00:00.000Z';
    const origin={id:'area-start',label:bundle.context.origin.label,coordinates:bundle.context.origin.coordinates};
    const walking={...bundle.walking,as_of:departure};
    const scenarios=surveyScenarios(origin,walking.assets,departure);
    const traces=scenarios.map(scenario=>({scenario,plan:planJourney(bundle.graph.nodes,bundle.graph.edges,walking,scenario.input,[],null,['direct'])}));
    const work=rankSurveyChecks(bundle.graph.edges,walking,traces);
    assert.equal(work.outcomes.length,12);assert.equal(work.outcomes.filter(o=>o.routeFound).length,3);
    const clinic=work.outcomes.find(o=>o.service==='Healthcare'&&o.profile==='wheelchair');
    assert.match(clinic.destination,/Student Health Clinic/);assert.equal(clinic.routeFound,true);
    assert.equal(work.coverage.current,0);assert.ok(work.coverage.fields>100);
    assert.ok(work.pending.some(row=>row.scenarios.includes(clinic.id)&&row.geometry.type==='LineString'));
    assert.ok(work.pending.some(row=>row.diagnostics.length>0));
    assert.ok(work.pending[0].source.startsWith('https://www.openstreetmap.org/'));
    assert.deepEqual(walking.verifications,[]);
});
