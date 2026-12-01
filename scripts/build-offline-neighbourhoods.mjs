import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loadPagesPilot } from './pilot-export.mjs';
import { createPreviewSnapshot } from './preview-snapshot.mjs';
import { buildSurveyWorklist } from './survey-worklists.mjs';
import { buildNeighbourhoodPack,packDefinitions } from './neighbourhood-packs.mjs';
import { validateNeighbourhoodPack } from '../lib/neighbourhood-pack.ts';
import {applyDiscoveryData} from '../lib/discovery-data.ts';

const root=new URL('../',import.meta.url),pub=new URL('public/',root),out=new URL('offline-data/',pub);
await mkdir(out,{recursive:true});await mkdir(new URL('.local/',root),{recursive:true});
const read=async url=>JSON.parse(await readFile(url,'utf8'));
const entries=[];
const exampleOnly=process.argv.includes('--example-only');
for(const area of (exampleOnly?['elmina']:['kuala-lumpur','pasar-seni','um-campus','elmina'])){
    let bundle;
    if(area==='elmina'){
        const graphPath=fileURLToPath(new URL('.local/offline-graph.json',root));
        execFileSync(process.execPath,['scripts/osm-to-graph.mjs','--in','precinct.json','--out-json',graphPath],{cwd:fileURLToPath(root),stdio:'inherit'});
        const raw=await read(new URL('precinct.json',root));
        bundle=createPreviewSnapshot(await read(new URL('.local/offline-graph.json',root)),raw,raw.osm3s?.timestamp_osm_base??'2026-10-18T18:50:06Z');
    }else bundle=await loadPagesPilot(fileURLToPath(new URL(`data/${area}/bundle.json`,root)),area);
    if(!bundle)continue;
    const [world,basemap,shade,gaps,discovery]=await Promise.all([`${area}-world.json`,`${area}.geojson`,`${area}-shade.json`,`${area}-survey-gaps.geojson`,`${area}-discovery.json`].map(name=>read(new URL(`map-area/${name}`,pub))));
    // Preserve the indoor destination guard in the downloaded outdoor
    // planner, even though the full indoor explorer needs the connected app.
    bundle={...bundle,walking:applyDiscoveryData(bundle.walking,discovery)};
    const worklist=buildSurveyWorklist(bundle,world);
    await writeFile(new URL(`map-area/${area}-field-worklist.csv`,pub),worklist.csv);
    await writeFile(new URL(`map-area/${area}-field-worklist.json`,pub),JSON.stringify(worklist.summary));
    for(const def of packDefinitions(area,bundle.context)){
        const pack=buildNeighbourhoodPack(def,bundle,world,basemap,shade,gaps),bytes=Buffer.from(JSON.stringify(pack));
        const sha256=createHash('sha256').update(bytes).digest('hex'),file=`${pack.info.id}-${sha256.slice(0,16)}.json`;
        const entry={...pack.info,bytes:bytes.length,sha256,file};
        if(!validateNeighbourhoodPack(pack,entry))throw Error(`Invalid offline neighbourhood ${entry.id}`);
        await writeFile(new URL(file,out),bytes);entries.push(entry);
        console.log(`${entry.name}: ${entry.counts.paths} real segments, ${entry.counts.places} anchored places; ${(entry.bytes/1048576).toFixed(2)} MB offline.`);
    }
}
await writeFile(new URL('catalogue.json',out),JSON.stringify({version:1,entries}));
// Only remove stale generated public versions of packs, never device storage.
const keep=new Set(entries.map(e=>e.file));
for(const file of await readdir(out))if(/^[a-z0-9-]+-[0-9a-f]{16}\.json$/.test(file)&&!keep.has(file))await rm(new URL(file,out));
// Install a complete, small offline shell as one cache version. Imported SW
// manifest changes when any bundled dependency or shell file changes.
const files=['offline-walks.html','offline-neighbourhoods.html','offline-neighbourhoods.css',...(await readdir(new URL('offline-planner/',pub))).filter(f=>f.endsWith('.js')).sort().map(f=>`offline-planner/${f}`)];
const revision=createHash('sha256');for(const file of files){revision.update(file);revision.update(await readFile(new URL(file,pub)));}
await writeFile(new URL('offline-cache-manifest.js',pub),`self.TOWNSHIP_OFFLINE_SHELL = ${JSON.stringify({revision:revision.digest('hex').slice(0,16),files})};\n`);
