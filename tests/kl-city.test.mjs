import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {loadPagesPilot,pagesPilotMetadata} from '../scripts/pilot-export.mjs';
import {loadWalkingWorld} from '../scripts/walking-world-source.mjs';
import {writeCityMapTiles} from '../scripts/city-map-tiles.mjs';
import {KL_CITY_BOUNDS,KL_CITY_RINGS,inKualaLumpur,cityContainsLine} from '../lib/kl-boundary.ts';
import {chooseCityMapTiles} from '../lib/city-map.ts';
import {cityWeatherCell,validCityWeatherCell} from '../lib/comfort.ts';
import {enrichWorldEdges} from '../lib/pedestrian-world.ts';
import {withMappedDetails} from '../lib/pilot-walking-details.ts';
import {dispatchPlan} from '../lib/planning-dispatch.ts';
import {windowCitySnapshot} from '../lib/city-routing.ts';
import {DEFAULT_NEEDS} from '../lib/walking.ts';
import {buildNeighbourhoodPack,packDefinitions} from '../scripts/neighbourhood-packs.mjs';
const file=name=>fileURLToPath(new URL('../'+name,import.meta.url));
const AT='2026-12-01T04:00:00Z';
let cached;
async function city(){
    if(!cached)cached=(async()=>{
        const bundle=await loadPagesPilot(file('data/kuala-lumpur/bundle.json'),'kuala-lumpur'),raw=await loadWalkingWorld('kuala-lumpur');
        const world={version:1,area:'kuala-lumpur',ways:raw.world.ways,geometry:raw.world.counts,shade:{buildings:raw.solar.buildings,crowns:raw.solar.crowns},heightCounts:{},gaps:{},sources:bundle.context.sources};
        const mapped=withMappedDetails(enrichWorldEdges(bundle.graph.edges,world,bundle.context.dataset_id),bundle.walking,bundle.context);
        return {bundle,raw,world,snapshot:{nodes:bundle.graph.nodes,...mapped,hazards:[],shade:raw.solar}};
    })();return cached;
}
function query(origin,place,budget=45){
    return {type:'journey',input:{origin,destination:place,profile:'everyday',needs:{...DEFAULT_NEEDS,max_slope_pct:20,budget_min:budget},departure_at:AT},modes:['direct']};
}
test('municipal boundary is the archived OSM polygon, with an independent city graph and stable previous pilot IDs',async()=>{
    const boundary=JSON.parse(await readFile(file('data/kuala-lumpur/source/boundary.geojson'),'utf8')).features[0];
    assert.equal(boundary.properties.osm_ref,'relation/2939672');assert.deepEqual(boundary.geometry.coordinates,KL_CITY_RINGS);
    assert.ok(inKualaLumpur([3.1425,101.6955]));assert.ok(inKualaLumpur([3.0533462,101.6802937]));
    assert.equal(inKualaLumpur([3.06,101.755]),false);assert.equal(inKualaLumpur([3.17,101.49]),false);
    assert.ok(cityContainsLine([[101.694,3.1425],[101.696,3.1425]]));assert.ok(!cityContainsLine([[101.695,3.1425],[101.49,3.17]]));
    assert.ok(KL_CITY_BOUNDS[2]-KL_CITY_BOUNDS[0]>.2);
    const {bundle}=await city();
    const graph=bundle.graph,known=new Map(graph.nodes.map(n=>[n.id,n]));
    assert.ok(graph.edges.length>=23000&&graph.nodes.length>=22000);
    assert.ok(graph.edges.reduce((sum,e)=>sum+e.length_m,0)>1_000_000);
    assert.ok(graph.edges.every(e=>e.pedestrian_access===true&&e.kind!=='street'&&known.has(e.from_node)&&known.has(e.to_node)&&
        !['residential','primary','motorway','tertiary','secondary','unclassified'].includes(e.source_highway)));
    for(const e of graph.edges){const a=known.get(e.from_node),z=known.get(e.to_node);assert.deepEqual(e.geometry[0],[a.lng,a.lat]);assert.deepEqual(e.geometry.at(-1),[z.lng,z.lat]);}
    for(const area of ['pasar-seni','um-campus']){
        const previous=await loadPagesPilot(file('data/'+area+'/bundle.json'),area);
        const ids=new Set([...previous.graph.edges.map(e=>e.id),...previous.graph.nodes.map(n=>n.id),...previous.walking.assets.map(a=>Number(a.id))]);
        assert.ok(graph.edges.every(e=>!ids.has(e.id)));assert.ok(graph.nodes.every(n=>!ids.has(n.id)));assert.ok(bundle.walking.assets.every(a=>!ids.has(Number(a.id))));
    }
    assert.equal(pagesPilotMetadata(true,true,bundle).default_area,'kuala-lumpur');
    assert.deepEqual(bundle.walking.verifications,[]);assert.deepEqual(bundle.hazards.hazards,[]);
});
test('city geometry has actual archived tree points, real building footprints and qualified shade only',async()=>{
    const {bundle,raw}=await city();const features=raw.features;
    assert.ok(features.filter(f=>f.properties.kind==='building').length>12000);
    assert.ok(features.filter(f=>f.properties.kind==='tree').length>28000);
    assert.ok(features.some(f=>f.properties.cityBoundary));
    assert.ok(raw.solar.objects.length>1800);
    assert.ok(raw.solar.crowns>=1);
    assert.ok(raw.solar.objects.every(o=>o.height_source!=='approximate'));
    assert.ok(bundle.context.sources.some(s=>s.id==='osm'&&s.data_at==='2026-03-28T15:20:45Z'));
    assert.ok(bundle.context.sources.some(s=>s.id==='osm-city-trees'&&s.records>28000));
    assert.ok(bundle.context.transit.stops.length>1700);
});
test('all 27 real neighbourhood samples use the existing planner and a conservative local search window',async()=>{
    const {bundle,snapshot}=await city();
    assert.equal(bundle.context.neighbourhoods.length,27);
    const ids=new Set(snapshot.edges.map(e=>e.id));let reduced=0;
    for(const n of bundle.context.neighbourhoods){
        assert.ok(n.start&&n.sample,n.name+' missing route sample');
        const place=snapshot.walking.assets.find(a=>a.id===n.sample.place_id);assert.ok(place,n.name+' missing mapped destination');
        const cmd=query(n.start.coordinates,place),window=windowCitySnapshot(snapshot,cmd);
        if(window.edges.length<snapshot.edges.length*.6)reduced++;
        const r=dispatchPlan(snapshot,cmd);assert.ok(r.routes.direct,n.name+': '+r.reasons.join('; '));
        assert.ok(r.routes.direct.length_m>=80&&r.routes.direct.total_min<=45,n.name);
        assert.ok(r.routes.direct.edge_ids.every(id=>ids.has(id)),n.name+' invented route edge');
    }
    assert.ok(reduced>=20,'Most local routes should not search the full graph');
});
test('a cross-neighbourhood journey traverses actual shared topology rather than stopping at tile boundaries',async()=>{
    const {bundle,snapshot}=await city();
    const start=bundle.context.neighbourhoods.find(x=>x.id==='titiwangsa').start.coordinates;
    const market=snapshot.walking.assets.find(a=>a.kind==='destination'&&a.name==='Central Market');assert.ok(market);
    const cmd=query(start,market,90),result=dispatchPlan(snapshot,cmd);
    assert.ok(result.routes.direct,result.reasons.join('; '));const route=result.routes.direct;
    assert.ok(route.length_m>2500&&route.length_m<7000);
    assert.ok(new Set(route.coordinates.map(([lat,lng])=>Math.floor(lat/.01)+':'+Math.floor(lng/.01))).size>=3);
    const strict=dispatchPlan(snapshot,{...cmd,input:{...cmd.input,needs:{...cmd.input.needs,verified_only:true}}});
    assert.equal(strict.recommended,null);
});
test('a city viewport selects only local tiles; originals cross tile borders without losing identity',async()=>{
    const folder=await mkdtemp(join(tmpdir(),'township-city-tiles-'));
    try{
        const feature={type:'Feature',geometry:{type:'LineString',coordinates:[[101.685,3.14],[101.717,3.16]]},properties:{kind:'path',name:'Synthetic test line'}};
        const overview={type:'Feature',geometry:{type:'LineString',coordinates:[[101.68,3.14],[101.718,3.16]]},properties:{kind:'street',road:'major'}};
        const dir=pathToFileURL(folder+'/'),m=await writeCityMapTiles([feature,overview],dir);
        assert.ok(m.tiles.length>2);assert.deepEqual(chooseCityMapTiles(m,KL_CITY_BOUNDS,10),[]);
        const tiles=chooseCityMapTiles(m,[3.141,101.69,3.145,101.699],17);assert.ok(tiles.length<m.tiles.length&&tiles.length>0);
        const source=JSON.parse(gunzipSync(await readFile(new URL('kuala-lumpur-tiles/'+tiles[0].file+'.gz',dir))));
        assert.ok(source.features.some(f=>f.id===1&&JSON.stringify(f.geometry)===JSON.stringify(feature.geometry)));
        const cap=chooseCityMapTiles({...m,max_detail_tiles:1},KL_CITY_BOUNDS,17);assert.deepEqual(cap,[]);
    }finally{await rm(folder,{recursive:true,force:true});}
});
test('city downloadable maps remain local packs and retain stable edges',async()=>{
    const {bundle,raw,world}=await city();const defs=packDefinitions('kuala-lumpur',bundle.context);
    assert.equal(defs.length,27);assert.ok(defs.every(d=>d.id.startsWith('kl-city-')));
    const def=defs.find(d=>d.id==='kl-city-kepong');
    const pack=buildNeighbourhoodPack(def,bundle,world,{features:raw.features},raw.solar,{features:raw.world.gaps});
    assert.ok(pack.info.routing);assert.ok(pack.snapshot.edges.length<2000);assert.equal(pack.info.area,'kuala-lumpur');
    assert.equal(pack.snapshot.walking.verifications.length,0);assert.equal(pack.snapshot.hazards.length,0);
});
test('city forecasts use coarse cells rather than precise walking positions',()=>{
    const a=[3.2140294,101.634842],b=[3.0533462,101.6802937],cell=cityWeatherCell(a);
    assert.ok(validCityWeatherCell(cell));assert.notDeepEqual(cell,a);
    assert.notDeepEqual(cell,cityWeatherCell(b));assert.equal(validCityWeatherCell(a),false);
});
