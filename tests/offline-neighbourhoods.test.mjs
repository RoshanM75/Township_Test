import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildNeighbourhoodPack,packDefinitions } from '../scripts/neighbourhood-packs.mjs';
import { loadPagesPilot } from '../scripts/pilot-export.mjs';
import { loadWalkingWorld,representativeShade } from '../scripts/walking-world-source.mjs';
import { buildLandmarkModels } from '../scripts/landmark-models.mjs';
import { sharedShadeDataset } from '../scripts/pedestrian-model.mjs';
import { buildSurveyWorklist, pathSurveyFields, facilitySurveyFields } from '../scripts/survey-worklists.mjs';
import { isNeighbourhoodEntry,validateNeighbourhoodPack,offlineDeviceHazards,insidePack,neighbourhoodDestinations } from '../lib/neighbourhood-pack.ts';
import { dispatchPlan } from '../lib/planning-dispatch.ts';
import { DEFAULT_NEEDS } from '../lib/walking.ts';
import { themePaintValue,themeColour,themeLight } from '../lib/map-themes.ts';
import { observationFields } from '../lib/verification-fields.ts';
const AT='2026-11-28T04:00:00Z';
const file=(name)=>fileURLToPath(new URL(`../${name}`,import.meta.url));
function manifest(pack){const bytes=Buffer.from(JSON.stringify(pack));const sha256=createHash('sha256').update(bytes).digest('hex');return {...pack.info,bytes:bytes.length,sha256,file:`${pack.info.id}-${sha256.slice(0,16)}.json`};}
async function makeArea(area){const bundle=await loadPagesPilot(file(`data/${area}/bundle.json`),area),source=await loadWalkingWorld(area);
    const world={version:1,area,ways:source.world.ways,sources:[{id:'osm',name:'OpenStreetMap contributors',license:'ODbL',url:'https://www.openstreetmap.org/copyright',records:source.elements.size}],geometry:source.world.counts,
        shade:{buildings:source.solar.buildings,crowns:source.solar.crowns},shadeDatasetId:bundle.graph.source.dataset_id,shadeByEdge:representativeShade(bundle.graph.edges,source.solar,source.world.ways,source.dataDate)};
    return {bundle,source,world,basemap:{features:source.features},gaps:{features:source.world.gaps}};
}
const journeys=new Map();
async function realArea(area){if(!journeys.has(area))journeys.set(area,makeArea(area));return journeys.get(area);}
function plan(pack,destination,extra={}){const start=pack.starts[0];return dispatchPlan(pack.snapshot,{type:'journey',modes:['direct'],input:{origin:start.coordinates,start_asset_id:start.asset_id,destination,profile:'everyday',needs:{...DEFAULT_NEEDS,max_slope_pct:20,budget_min:60,...extra},departure_at:AT}});}

test('real Central KL neighbourhood clips preserve actual edge and asset identity and plan without data services',async()=>{
    const {bundle,source,world,basemap,gaps}=await realArea('pasar-seni');
    const definitions=packDefinitions('pasar-seni',bundle.context);assert.equal(definitions.length,7);
    const def=definitions.find(d=>d.id==='pasar-seni-core'),pack=buildNeighbourhoodPack(def,bundle,world,basemap,source.solar,gaps),entry=manifest(pack);
    assert.ok(isNeighbourhoodEntry(entry));assert.ok(validateNeighbourhoodPack(pack,entry));
    assert.ok(pack.snapshot.edges.length<bundle.graph.edges.length);assert.ok(pack.snapshot.edges.length>2500);
    const originals=new Set(bundle.graph.edges.map(e=>e.id));assert.ok(pack.snapshot.edges.every(e=>originals.has(e.id)&&e.geometry.every(([x,y])=>insidePack([y,x],entry.bounds))));
    assert.equal(pack.snapshot.walking.verifications.length,0);assert.equal(pack.snapshot.hazards.length,0);assert.equal(pack.snapshot.weather,undefined);
    const market=neighbourhoodDestinations(pack.snapshot.walking.assets).find(a=>a.name==='Central Market');assert.ok(market);
    const result=plan(pack,market);assert.equal(result.recommended,'direct');assert.ok(result.routes.direct.length_m>100);
    const strict=plan(pack,market,{verified_only:true});assert.equal(strict.recommended,null);
    assert.equal(validateNeighbourhoodPack({...pack,info:{...pack.info,dataset_id:'wrong-id'}},entry),false);
    assert.equal(validateNeighbourhoodPack({...pack,snapshot:{...pack.snapshot,hazards:[{id:1,edge_id:1,kind:'blocked',status:'open'}]}},entry),false);
    assert.equal(isNeighbourhoodEntry({...entry,file:'../api/graph'}),false);
    const first=pack.snapshot.edges[0];
    assert.equal(offlineDeviceHazards(pack,[{dataset:'other',kind:'blocked',edge_id:first.id}]).length,0);
    assert.equal(offlineDeviceHazards(pack,[{dataset:entry.dataset_id,kind:'blocked',edge_id:first.id,photo:'private',description:'private'}])[0].kind,'blocked');
});

test('UM download keeps real campus places, route graph and the shared shade model',async()=>{
    const {bundle,source,world,basemap,gaps}=await realArea('um-campus');const def=packDefinitions('um-campus',bundle.context)[0];const pack=buildNeighbourhoodPack(def,bundle,world,basemap,source.solar,gaps);
    assert.ok(validateNeighbourhoodPack(pack,manifest(pack)));assert.ok(pack.snapshot.edges.length>2000);assert.deepEqual(pack.snapshot.shade,source.solar);
    const library=neighbourhoodDestinations(pack.snapshot.walking.assets).find(a=>a.kind==='destination'&&/main library/i.test(a.name));assert.ok(library);
    const result=plan(pack,library);assert.ok(result.routes.direct,result.reasons.join(' '));
    assert.ok(result.routes.direct.coordinates.every(p=>insidePack(p,def.bounds)));
});

test('landmark models use mapped references and do not add invented solar occluders',async()=>{
    const {source}=await realArea('pasar-seni');const features=source.features;const landmarks=features.filter(f=>f.properties.kind==='landmark-model');
    assert.deepEqual([...new Set(landmarks.map(f=>f.properties.landmarkId))].sort(),['kl-tower','merdeka-118','petronas']);
    assert.ok(landmarks.every(f=>f.properties.visualOnly&&f.properties.sourceRef&&f.properties.height>f.properties.base));
    assert.equal(Math.max(...landmarks.filter(f=>f.properties.landmarkId==='merdeka-118').map(f=>f.properties.height)),678.9);
    assert.equal(Math.max(...landmarks.filter(f=>f.properties.landmarkId==='kl-tower').map(f=>f.properties.height)),421);
    assert.deepEqual(sharedShadeDataset(features.filter(f=>f.properties.kind!=='landmark-model'),source.solar.centre,source.world.ways),source.solar);
    assert.deepEqual(buildLandmarkModels('elmina',[],[]),[]);
});

test('decorative themes transform only literal palette colours and keep original style independent',()=>{
    const original=['match',['get','kind'],'building','#d4c9bd','#fffefa'];
    const dark=themePaintValue(original,'dark');assert.notDeepEqual(dark,original);assert.equal(dark[2],'building');assert.equal(original[3],'#d4c9bd');
    assert.deepEqual(themePaintValue(original,'classic'),original);assert.notEqual(themeColour('#f2eee4','enhanced'),'#f2eee4');
    assert.notEqual(themeLight('enhanced').intensity,themeLight('classic').intensity);
});

test('field worklist uses real target IDs, applicable review fields and blank observation cells',async()=>{
    const {bundle,world}=await realArea('pasar-seni');const {rows,summary,csv}=buildSurveyWorklist(bundle,world);
    const mapped=rows.filter(r=>r.target_status==='existing mapped target'),references=rows.filter(r=>r.target_status.startsWith('reference only'));
    assert.equal(summary.target_count,mapped.length);assert.equal(summary.reference_count,references.length);assert.equal(rows.length,mapped.length+references.length);
    const assetIds=new Set(bundle.walking.assets.map(a=>String(a.id)));
    assert.ok(mapped.filter(r=>r.target_type==='entrance'||r.target_type==='facility').every(r=>assetIds.has(r.target_id)));
    assert.ok(references.length>0&&references.every(r=>r.target_id.startsWith('gtfs:')&&!assetIds.has(r.target_id)));
    assert.ok(rows.length>10000);assert.ok(summary.field_counts.tactile_continuous>0);assert.ok(summary.field_counts.crossfall_pct>0);
    assert.ok(rows.every(r=>r.observed_at===''&&r.review_result===''&&r.dataset_id===bundle.graph.source.dataset_id));
    const crossing=rows.find(r=>r.target_type==='crossing');assert.ok(crossing.fields_to_check.includes('kerb_height_m'));assert.ok(crossing.fields_to_check.includes('audible_signal'));
    assert.ok(csv.includes('mapped_values_not_verified'));assert.ok(csv.includes('valid_until'));
    const stairs=pathSurveyFields({has_steps:true,is_crossing:false});assert.ok(stairs.includes('handrail')&&stairs.includes('step_count'));
    assert.ok(facilitySurveyFields({kind:'rest',properties:{}}).includes('wheelchair_space'));
    assert.ok(observationFields('path').some(f=>f.key==='roof_height_m'));
});
