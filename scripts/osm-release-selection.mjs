// Runtime builds select a validated immutable release per pilot. The pinned
// original fixtures remain available for the historical regression tests.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPagesPilot} from './pilot-export.mjs';
import {PILOTS} from '../lib/pilots.ts';

export const root=fileURLToPath(new URL('../',import.meta.url));
export const releaseManifest='data/osm-releases/active.json';
export async function readActiveReleases(base=root){
    let value;
    try{value=JSON.parse(await readFile(resolve(base,releaseManifest),'utf8'));}
    catch(e){if(e.code==='ENOENT')return {version:1,areas:{}};throw e;}
    assert.equal(value.version,1,'Unsupported active OSM release version.');
    assert.ok(value.areas&&typeof value.areas==='object'&&!Array.isArray(value.areas));
    for(const [area,info] of Object.entries(value.areas)){
        assert.ok(Object.hasOwn(PILOTS,area)&&area!=='elmina'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-f0-9]{12}$/.test(info?.release)&&
            /^[a-f0-9]{64}$/.test(info.dataset_id)&&Number.isFinite(Date.parse(info.data_at)),'Invalid active source release reference.');
    }
    return value;
}
export function releaseFiles(area,manifest,base=root){
    const active=manifest.areas[area];if(!active)return null;
    const folder=resolve(base,'data/osm-releases',active.release,area);
    return {...active,folder,source:resolve(folder,'source',area==='kuala-lumpur'?'city-osm.json.gz':area+'-osm.json.gz'),bundle:resolve(folder,'bundle.json')};
}
export async function loadCurrentPilot(area,{base=root,manifest,includeExpansion=true}={}){
    const selected=releaseFiles(area,manifest??await readActiveReleases(base),base);
    const path=selected?.bundle??resolve(base,'data',area,'bundle.json');
    const bundle=await loadPagesPilot(path,area,{includeExpansion});
    if(selected){
        assert.ok(bundle&&bundle.context.osm_release?.authoritative,'Active map release is missing or not authoritative.');
        assert.equal(bundle.context.dataset_id,selected.dataset_id,'Active OSM graph revision mismatch.');
        assert.equal(Date.parse(bundle.graph.source.snapshot_at),Date.parse(selected.data_at),'Active OSM date mismatch.');
    }
    return bundle;
}
