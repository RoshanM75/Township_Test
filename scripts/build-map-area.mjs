import { mkdir, writeFile,readFile } from 'node:fs/promises';
import { extracts,loadWalkingWorld,representativeShade } from './walking-world-source.mjs';
import { buildTerrain } from './map-terrain.mjs';
import {loadCurrentPilot,readActiveReleases,releaseFiles} from './osm-release-selection.mjs';
import {gzipSync} from 'node:zlib';
import {writeCityMapTiles} from './city-map-tiles.mjs';
import {buildDiscoveryCatalogue} from './indoor-catalogue.mjs';
import {applyIndoorSurvey} from '../lib/indoor-survey.ts';
import {mappedCrossingEndpoints} from './pilot-osm-details.mjs';

const output = new URL('../public/map-area/', import.meta.url);
await mkdir(output, { recursive: true });
const manifest=await readActiveReleases();
for (const area of Object.keys(extracts)) {
    const active=releaseFiles(area,manifest);
    const pilot=area==='elmina'?null:await loadCurrentPilot(area,{manifest});
    const {elements,features,world,imported,dataDate,solar}=await loadWalkingWorld(area,undefined,active);
    if(!elements.size)continue;
    const terrain = await buildTerrain(area, output);
    if (terrain) features.push(...terrain.contours);
    await writeFile(new URL(`${area}.geojson`, output), JSON.stringify({ type: 'FeatureCollection', features }));
    const counts = {};for(const feature of features)counts[feature.properties.kind]=(counts[feature.properties.kind]??0)+1;
    if(area==='kuala-lumpur')await writeCityMapTiles(features,output);
    console.log(`${area}: ${features.length} map features (${counts.building??0} buildings/parts, ${counts.path??0} paths, ${counts.label??0} place labels).`);
    await writeFile(new URL(`${area}-shade.json`, output), JSON.stringify(solar));
    const heightCounts = features.filter(f=>f.properties.kind==='building').reduce((counts,f)=>{const source=f.properties.heightSource;counts[source]=(counts[source]??0)+1;return counts;},{});
    const gaps=world.gaps.reduce((counts,f)=>{const kind=f.properties.kind;counts[kind]=(counts[kind]??0)+1;return counts;},{});
    const summary={version:1,area,geometry:world.counts,heightCounts,shade:{buildings:solar.buildings,crowns:solar.crowns},gaps,sources:[
        {id:'osm',name:'OpenStreetMap contributors',url:'https://www.openstreetmap.org/copyright',license:'ODbL-1.0',records:elements.size,data_at:dataDate,note:'Core capture date; supplemental archives have separate dates listed in the repository data provenance.'},...imported],...(area==='kuala-lumpur'?{mapCounts:counts}: {})};
    if(active){summary.sources=[...pilot.context.sources,...imported];summary.osmRelease=active.release;summary.datasetId=pilot.context.dataset_id;}
    else if(area==='kuala-lumpur'){const sources=JSON.parse(await readFile(new URL('../data/kuala-lumpur/source/sources.json',import.meta.url),'utf8'));summary.sources=[...summary.sources,...sources.filter(s=>s.id!=='osm')];}
    // Representative slots and the interactive shadow display use the same
    // qualified geometry. Fractions are lower bounds on modelled shade, not
    // evidence of full sun in the unmodelled remainder.
    let discovery=buildDiscoveryCatalogue({area,bundle:pilot,elements,features,dataDate});
    let indoorSurvey;
    try{indoorSurvey=JSON.parse(await readFile(new URL(`../data/${area}/source/indoor-survey.json`,import.meta.url),'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw error;}
    if(indoorSurvey){if(!active||indoorSurvey.dataset_id===discovery.dataset_id)discovery=applyIndoorSurvey(discovery,pilot?.graph.edges??[],indoorSurvey);else console.warn(area+': old indoor survey needs a review against the new graph; exact anchors were not reused.');}
    const discoveryJson=JSON.stringify(discovery);
    await writeFile(new URL(area+'-discovery.json',output),discoveryJson);
    await writeFile(new URL(area+'-discovery.json.gz',output),gzipSync(discoveryJson,{level:6}));
    console.log(area+' discovery:',JSON.stringify(discovery.counts));
    if(area==='kuala-lumpur'&&pilot?.context.city_coverage){
        await writeFile(new URL('kuala-lumpur-boundary.geojson',output),await readFile(new URL('../data/kuala-lumpur/source/boundary.geojson',import.meta.url)));
        const features=pilot.context.city_coverage.cells.map(c=>{const [s,w,n,e]=c.bounds;return {type:'Feature',properties:{id:c.id,mapped_segments:c.paths,in_largest_component:c.core_paths,evidence:'source coverage only; boundary cells overlap; not verified'},geometry:{type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}};});
        await writeFile(new URL('kuala-lumpur-coverage.geojson',output),JSON.stringify({type:'FeatureCollection',features}));
    }
    const shadeByEdge=pilot?representativeShade(pilot.graph.edges,solar,world.ways,dataDate):{};
    const crossingEndpoints=pilot?mappedCrossingEndpoints(pilot.graph.edges,elements):{};
    console.log(area+': '+Object.keys(crossingEndpoints).length+' crossing segments have endpoint-specific mapped details.');
    const edgeRefs=new Map(),assetRefs=new Map();
    for(const edge of pilot?.graph.edges??[]){const ref=`way/${edge.osm_way_id}`;if(!edgeRefs.has(ref))edgeRefs.set(ref,[]);edgeRefs.get(ref).push(edge.id);}
    for(const asset of pilot?.walking.assets??[]){const ref=asset.source_ref.replace(/^https:\/\/www\.openstreetmap\.org\//,'');if(!assetRefs.has(ref))assetRefs.set(ref,[]);assetRefs.get(ref).push(asset.id);}
    for(const f of world.gaps){const p=f.properties;p.edge_ids=(edgeRefs.get(p.ref)??[]).join(';');p.asset_ids=(assetRefs.get(p.ref)??[]).join(';');}
    const worldJson=JSON.stringify({...summary,ways:world.ways,...(pilot?{crossingEndpoints,crossingDatasetId:pilot.graph.source.dataset_id}:{}),...(pilot&&dataDate?{shadeByEdge,shadeDatasetId:pilot.graph.source.dataset_id,shadeModelDate:dataDate}:{})});
    await writeFile(new URL(`${area}-world.json`,output),worldJson);
    if(area==='kuala-lumpur'){await writeFile(new URL(`${area}-world.json.gz`,output),gzipSync(worldJson,{level:6}));await writeFile(new URL(`${area}-shade.json.gz`,output),gzipSync(JSON.stringify(solar),{level:6}));}
    await writeFile(new URL(`${area}-survey-gaps.geojson`,output),JSON.stringify({type:'FeatureCollection',features:world.gaps}));
    const csv=value=>'"'+String(value??'').replaceAll('"','""')+'"';
    await writeFile(new URL(`${area}-survey-gaps.csv`,output),['reference,kind,missing,edge_ids,asset_ids,source_archive,source_date',...world.gaps.map(f=>['ref','kind','missing','edge_ids','asset_ids','source_archive','source_date'].map(key=>csv(f.properties[key])).join(','))].join('\n')+'\n');
    console.log(`${area}: ${JSON.stringify(world.counts)}; ${solar.objects.length} source-qualified solar shapes, ${world.gaps.length} survey targets.`);
}
