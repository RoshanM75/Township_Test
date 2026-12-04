import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {gunzipSync,gzipSync,inflateSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {clipOSMPbf,STUDY_REGIONS} from '../scripts/osm-pbf-clip.mjs';
import {encodeClipParts,combineClipParts} from '../scripts/osm-clip-parts.mjs';
import {validateRegionalClip,selectRegion,buildRegionRelease,compareRegion} from '../scripts/regional-osm-release.mjs';
import {loadCurrentPilot,readActiveReleases,releaseFiles,releaseManifest} from '../scripts/osm-release-selection.mjs';
import {createTestPbf} from './helpers/osm-pbf-fixture.mjs';
import {pilotFixture} from './helpers/pilot-fixture.mjs';
import {planJourney} from '../lib/journeys.ts';
import {DEFAULT_NEEDS} from '../lib/walking.ts';
import {loadWalkingWorld} from '../scripts/walking-world-source.mjs';
import {mappedWayfinding} from '../scripts/pilot-osm-details.mjs';
const central=STUDY_REGIONS.find(a=>a.id==='pasar-seni');
const DATE='2026-12-01T20:21:00.000Z',URL='https://example.org/synthetic-test-only.pbf';
const mockReader=bytes=>({size:bytes.length,read:(o,n)=>bytes.subarray(o,o+n),inflate:(b,n)=>inflateSync(b,{maxOutputLength:n})});
const point=(id,lat,lon,tags={})=>({type:'node',id,lat,lon,tags});
const way=(id,nodes,tags)=>({type:'way',id,nodes:nodes.map(n=>n.id),geometry:nodes.map(({lat,lon})=>({lat,lon})),tags});
function fixture(){
    const {osm,bundle}=pilotFixture();
    for(const e of osm.elements.filter(e=>e.type==='relation'))e.tags.type='public_transport';
    // A polygon with an additional member outside the clip confirms
    // complete member-way and missing-node recovery from original IDs.
    const a=point(990000001001,3.1618,101.71),b=point(990000001002,3.164,101.71),
        c=point(990000001003,3.164,101.711),d=point(990000001004,3.1618,101.711),
        out=point(990000001008,3.1645,101.712,{name:'Outside clip',amenity:'cafe'}),
        w1=way(990001001,[a,b],{}),w2=way(990001002,[b,c],{}),w3=way(990001003,[c,d,a],{});
    const poly={type:'relation',id:990001004,tags:{type:'multipolygon',building:'retail',name:'Synthetic polygon'},members:[w1,w2,w3].map(w=>({type:'way',ref:w.id,role:'outer'}))};
    const important=point(990000001010,3.1425,101.694,{barrier:'kerb',kerb:'lowered','contact:phone':'not retained',tactile_paving:'yes'});
    const unrelated=way(990001009,[out,point(990000001009,3.165,101.712)],{highway:'footway'});
    return {bundle,elements:[...osm.elements,a,b,c,d,out,important,w1,w2,w3,poly,unrelated]};
}
test('OSM PBF clipping preserves delta-coded IDs, complete ways, relation roles, public tags and source header',async()=>{
    const {elements}=fixture();
    for(const dense of [true,false])for(const compressed of [true,false]){
        const bytes=createTestPbf(elements,{dense,compressed,timestamp:DATE});
        const clipped=await clipOSMPbf(mockReader(bytes),[central],{sourceName:'fixture.osm.pbf',sourceSha256:'a'.repeat(64),clipId:'fixture'});
        assert.equal(clipped.osm3s.timestamp_osm_base,DATE);
        const counts=validateRegionalClip(clipped);assert.ok(counts.ways>=6&&counts.relations>=2);
        assert.equal(clipped.townshipgo_clip.header.sequence,12345);
        const outsideMember=clipped.elements.find(e=>e.id===990001002);
        assert.equal(outsideMember.nodes.length,2);assert.equal(outsideMember.geometry[1].lat,3.164);
        assert.ok(!clipped.elements.some(e=>e.id===990001009),'Do not add unrelated outside footpaths');
        const polygon=clipped.elements.find(e=>e.type==='relation'&&e.id===990001004);
        assert.equal(polygon.members.length,3);assert.ok(polygon.members.every(m=>m.role==='outer'&&m.geometry.length>=2));
        const kerb=clipped.elements.find(e=>e.id===990000001010);
        assert.equal(kerb.tags.tactile_paving,'yes');assert.equal(kerb.tags['contact:phone'],undefined);
        assert.equal(clipped.townshipgo_clip.counts.incomplete_ways,0);
        assert.equal(clipped.townshipgo_clip.counts.omitted_relations,0);
    }
});
test('clip chunks enforce actual byte size and must all be present from the same source',async()=>{
    const raw=await clipOSMPbf(mockReader(createTestPbf(fixture().elements)),[central],{clipId:'test-part-source'});
    const parts=await encodeClipParts(raw,s=>gzipSync(s),750);
    assert.ok(parts.length>1);assert.ok(parts.every(p=>p.data.length<=750));
    const json=parts.map(p=>JSON.parse(gunzipSync(p.data)));
    const joined=combineClipParts([...json].reverse());
    assert.deepEqual(joined.elements,JSON.parse(JSON.stringify(raw.elements)));
    assert.throws(()=>combineClipParts(json.slice(0,-1)),/ALL parts/);
    assert.throws(()=>combineClipParts([json[0],...json.slice(0,-1)]),/duplicated/);
    const damaged=structuredClone(json);damaged[0].townshipgo_clip.source_name='another file';
    assert.throws(()=>combineClipParts(damaged),/Mismatched/);
});
test('reject invalid PBF, missing dates, partial extent and inconsistent original geometry',async()=>{
    const f=fixture(),bytes=createTestPbf(f.elements,{timestamp:null});
    await assert.rejects(()=>clipOSMPbf(mockReader(Buffer.from('not an OSM file')),[central]),/header length|end/);
    await assert.rejects(()=>clipOSMPbf(mockReader(bytes),[central]),/no replication time/);
    await assert.rejects(()=>clipOSMPbf(mockReader(createTestPbf(f.elements,{headerBounds:[3.14,101.69,3.15,101.70]})),[central]),/bounds do not cover/);
    await assert.rejects(()=>clipOSMPbf(mockReader(createTestPbf(f.elements,{required:['HistoricalInformation']})),[central]),/historical/);
    await assert.rejects(()=>clipOSMPbf(mockReader(createTestPbf(f.elements)),[central],{sourceDate:'2026-12-02'}),/disagrees/);
    const clipped=await clipOSMPbf(mockReader(bytes),[central],{sourceDate:'2026-12-01'});
    assert.throws(()=>selectRegion(clipped,'um-campus',URL),/does not declare complete coverage/);
    const w=clipped.elements.find(e=>e.type==='way'&&e.tags.highway==='footway');
    w.geometry[0]={...w.geometry[0],lat:w.geometry[0].lat+.0001};
    // Source node is not always separately tagged; create a direct conflicting node.
    clipped.elements.push({type:'node',id:w.nodes[0],lat:w.geometry[0].lat+.0002,lon:w.geometry[0].lon,tags:{}});clipped.townshipgo_clip.counts.nodes++;
    assert.throws(()=>validateRegionalClip(clipped),/Conflicting coordinates|Duplicate/);
});
test('fresh PBF source produces an independent working graph and selects only a valid release',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'township-osm-release-'));
    try{
        const f=fixture(),raw=await clipOSMPbf(mockReader(createTestPbf(f.elements)),[central]);
        validateRegionalClip(raw);
        const selected=selectRegion(raw,'pasar-seni',URL),release='2026-12-01-012345abcdef',folder=resolve(dir,'data/osm-releases',release,'pasar-seni');
        const result=await buildRegionRelease('pasar-seni',selected,f.bundle,folder),b=result.bundle;
        assert.equal(b.context.osm_release.authoritative,true);
        assert.equal(b.graph.source.snapshot_at,DATE);
        assert.deepEqual(b.walking.verifications,[]);assert.deepEqual(b.hazards.hazards,[]);
        assert.ok(b.graph.nodes.every(n=>n.id>100_000_000_000_000));
        assert.ok(b.graph.edges.every(e=>e.pedestrian_access&&e.kind!=='street'));
        const report=compareRegion(f.bundle,result);assert.equal(report.current.paths,b.graph.edges.length);
        const place=b.walking.assets.find(a=>a.name==='Test Central Market'&&a.kind==='destination');
        const request={origin:b.context.origin.coordinates,destination:place,profile:'everyday',needs:{...DEFAULT_NEEDS,budget_min:20},departure_at:DATE};
        const resultRoute=planJourney(b.graph.nodes,b.graph.edges,b.walking,request,[],null,['direct']);
        assert.ok(resultRoute.routes.direct,resultRoute.reasons.join('; '));
        await writeFile(resolve(dir,releaseManifest),JSON.stringify({version:1,areas:{'pasar-seni':{release,dataset_id:b.context.dataset_id,data_at:DATE}}}));
        const manifest=await readActiveReleases(dir);
        assert.equal(releaseFiles('pasar-seni',manifest,dir).folder,folder);
        assert.equal((await loadCurrentPilot('pasar-seni',{base:dir})).context.dataset_id,b.context.dataset_id);
        const world=await loadWalkingWorld('pasar-seni',undefined,releaseFiles('pasar-seni',manifest,dir));
        assert.equal(world.dataDate,'2026-12-01');
        assert.equal(world.elements.size,selected.elements.length,'An authoritative release must not silently resurrect old OSM IDs or old map overlays.');
        assert.ok(world.features.some(f=>f.properties.osmRef==='relation/990001004'),'Original multipolygon geometry survives the new map pipeline.');
        const sourceFile=result.files.raw;
        const content=await readFile(sourceFile);await writeFile(sourceFile,gzipSync(JSON.stringify({...selected,elements:[]})));
        await assert.rejects(()=>loadWalkingWorld('pasar-seni',undefined,releaseFiles('pasar-seni',manifest,dir)),/does not match its registered release/);
        await writeFile(sourceFile,content);
        const mismatched=structuredClone(manifest);mismatched.areas['pasar-seni'].dataset_id='f'.repeat(64);
        await assert.rejects(()=>loadCurrentPilot('pasar-seni',{base:dir,manifest:mismatched}),/revision mismatch/);
        await assert.rejects(()=>loadCurrentPilot('pasar-seni',{base:dir,manifest:{version:1,areas:{'pasar-seni':{release:'2026-12-01-000000000000',dataset_id:'a'.repeat(64),data_at:DATE}}}}),/missing/);
    }finally{await rm(dir,{recursive:true,force:true});}
});
test('new source import never routes a carriageway or explicitly blocked gate; actual tagged nodes split a way',async()=>{
    const folder=await mkdtemp(join(tmpdir(),'township-pbf-graph-'));
    try{
        const a=point(990010001,3.1425,101.694),door=point(990010002,3.1425,101.6943,{entrance:'yes'}),
            b=point(990010003,3.1425,101.6946),gate=point(990010004,3.1425,101.6949,{barrier:'gate',locked:'yes'}),
            c=point(990010005,3.1425,101.6952),d=point(990010006,3.1425,101.6955);
        const raw={elements:[a,door,b,gate,c,d,way(990010010,[a,door,b,gate,c,d],{highway:'footway'}),way(990010011,[a,d],{highway:'residential',sidewalk:'both'})]};
        await mkdir(folder,{recursive:true});const src=join(folder,'osm.json'),dst=join(folder,'graph.json');await writeFile(src,JSON.stringify(raw));
        execFileSync(process.execPath,['scripts/osm-to-graph.mjs','--city','--in',src,'--out-json',dst]);
        const graph=JSON.parse(await readFile(dst,'utf8'));
        assert.equal(graph.edges.length,3);assert.ok(graph.nodes.some(n=>n.id===door.id));assert.ok(!graph.nodes.some(n=>n.id===gate.id));
        assert.ok(graph.edges.every(e=>e.osm_way_id===990010010));
    }finally{await rm(folder,{recursive:true,force:true});}
});

test('kerb endpoint facts do not assert a step-free crossing from only one recorded side',()=>{
    const a=point(990010100,3.1425,101.695,{barrier:'kerb',kerb:'lowered',tactile_paving:'yes'}),
        b=point(990010101,3.1425,101.6952,{barrier:'kerb',kerb:'raised',tactile_paving:'no'}),
        c=point(990010102,3.1425,101.6954,{});
    const w1=way(990010110,[a,b],{highway:'footway',footway:'crossing'}),w2=way(990010111,[a,c],{highway:'footway',footway:'crossing'});
    const raw={elements:[a,b,c,w1,w2]},bundle={area_id:'kuala-lumpur',graph:{edges:[
        {id:1,from_node:a.id,to_node:b.id,osm_way_id:w1.id,is_crossing:true},
        {id:2,from_node:a.id,to_node:c.id,osm_way_id:w2.id,is_crossing:true}
    ]},walking:{assets:[]}};
    const details=mappedWayfinding(bundle,raw);
    assert.equal(details.paths[1].has_kerb_ramp,false);assert.equal(details.paths[1].has_tactile,false);
    assert.equal(details.paths[2]?.has_kerb_ramp,undefined);
    b.tags.kerb='flush';b.tags.tactile_paving='yes';
    assert.equal(mappedWayfinding(bundle,raw).paths[1].has_kerb_ramp,true);
});

test('built route details resolve namespaced crossing endpoints by actual way membership and require the same dataset',async()=>{
    const {mappedCrossingEndpoints}=await import('../scripts/pilot-osm-details.mjs');
    const {enrichWorldEdges}=await import('../lib/pedestrian-world.ts');
    const {withMappedDetails}=await import('../lib/pilot-walking-details.ts');
    const a=point(1,3.1425,101.694,{kerb:'lowered',tactile_paving:'yes'}),
        b=point(2,3.1425,101.6942,{kerb:'raised',tactile_paving:'no'}),
        nearby=point(3,3.1425,101.694201,{kerb:'flush',tactile_paving:'yes'}),
        w=way(4,[a,b],{highway:'footway',footway:'crossing'});
    const edge={id:100,osm_way_id:w.id,from_node:200000000000001,to_node:200000000000002,geometry:w.geometry.map(p=>[p.lon,p.lat]),is_crossing:true,has_kerb_ramp:null,has_tactile:null};
    const facts=mappedCrossingEndpoints([edge],new Map([a,b,nearby,w].map(e=>[e.id,e])));
    assert.deepEqual(facts[100].references,['https://www.openstreetmap.org/node/1','https://www.openstreetmap.org/node/2']);
    assert.equal(facts[100].has_kerb_ramp,false);
    const world={ways:{},crossingDatasetId:'current',crossingEndpoints:facts};
    assert.equal(enrichWorldEdges([edge],world,'old')[0].has_kerb_ramp,null);
    assert.equal(enrichWorldEdges([edge],{...world,datasetId:'different'},'current')[0].has_kerb_ramp,null);
    const mapped=enrichWorldEdges([edge],world,'current')[0];
    assert.equal(mapped.has_kerb_ramp,false);
    const info={dataset_id:'current',assets:[],verifications:[]};
    const context={dataset_id:'current',transit:{stops:[]},walking_details:{facilities:{},paths:{100:{has_kerb_ramp:true}}}};
    assert.equal(withMappedDetails([mapped],info,context).edges[0].has_kerb_ramp,false,'A generic hint cannot override an actual raised crossing endpoint.');
    const mismatched={...b,lat:b.lat+.002};
    const noEnd=mappedCrossingEndpoints([edge],new Map([a,mismatched,nearby,w].map(e=>[e.id,e])));
    assert.equal(noEnd[100]?.has_kerb_ramp,undefined,'Do not use an unrelated nearby or moved source node.');
});
