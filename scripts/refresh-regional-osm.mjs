// One offline command for the user-supplied regional PBF or transferable
// clip files. Stage first; explicitly activate validated release files.
import assert from 'node:assert/strict';
import {open,readFile,writeFile,mkdir,copyFile,stat,rename,rm} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import {parseArgs} from 'node:util';
import {randomUUID,createHash} from 'node:crypto';
import {gunzipSync,inflateSync} from 'node:zlib';
import {createReadStream} from 'node:fs';
import {clipOSMPbf,STUDY_REGIONS} from './osm-pbf-clip.mjs';
import {combineClipParts} from './osm-clip-parts.mjs';
import {validateRegionalClip,selectRegion,buildRegionRelease,compareRegion,sha256} from './regional-osm-release.mjs';
import {loadWalkingWorld} from './walking-world-source.mjs';
import {buildDiscoveryCatalogue} from './indoor-catalogue.mjs';
import {readActiveReleases,loadCurrentPilot,releaseFiles,root,releaseManifest} from './osm-release-selection.mjs';

const {values:v}=parseArgs({options:{
    pbf:{type:'string'},clip:{type:'string',multiple:true},areas:{type:'string'},'source-url':{type:'string'},'source-date':{type:'string'},'stage-dir':{type:'string'},
    apply:{type:'boolean',default:false},'accept-coverage-loss':{type:'boolean',default:false},help:{type:'boolean',short:'h'},
}});
if(v.help||(!v.pbf&&!v.clip?.length)){
    console.log('Usage: npm run data:osm:refresh -- --pbf /path/region.osm.pbf [--areas kuala-lumpur,pasar-seni,um-campus] [--source-url URL] [--apply]\nOr: npm run data:osm:refresh -- --clip part1.osm.json.gz [--clip part2.osm.json.gz] [--apply]\nDefault: stage a separate version in .local; no active map or database changes.');
    if(!v.help)process.exitCode=1;
}else{
    assert.ok(!!v.pbf!==!!v.clip?.length,'Choose either one PBF or every clip part.');
    const sourceURL=v['source-url']??'https://download.geofabrik.de/asia/malaysia-singapore-brunei.html';
    assert.ok(new URL(sourceURL).protocol==='https:'&&!new URL(sourceURL).username&&!new URL(sourceURL).password,'Provide the original public HTTPS source URL.');
    const requested=v.areas?.split(',').map(x=>x.trim());
    let raw,inputs;
    if(v.pbf){
        const file=resolve(v.pbf),metadata=await stat(file);assert.ok(metadata.isFile(),'Select a local PBF file.');
        const hash=createHash('sha256');for await(const c of createReadStream(file))hash.update(c);const digest=hash.digest('hex');
        const regions=requested?STUDY_REGIONS.filter(r=>requested.includes(r.id)):STUDY_REGIONS;
        assert.ok(regions.length&&(!requested||requested.length===regions.length),'Choose supported distinct walking areas.');
        const handle=await open(file,'r');
        try{
            let last='';
            raw=await clipOSMPbf({size:metadata.size,read:async(offset,n)=>{const b=Buffer.alloc(n);let got=0;while(got<n){const {bytesRead}=await handle.read(b,got,n-got,offset+got);if(!bytesRead)break;got+=bytesRead;}return new Uint8Array(b.subarray(0,got));},
                inflate:(bytes,n)=>inflateSync(bytes,{maxOutputLength:n})},
                regions,{sourceName:basename(file),sourceDate:v['source-date'],sourceSha256:digest,clipId:digest,
                    progress:p=>{const step=p.pass+' '+Math.floor(p.percent*10)*10+'%';if(step!==last){last=step;console.log(step);}}});
        }finally{await handle.close();}
        inputs={kind:'original-pbf',sha256:digest,name:basename(file),bytes:metadata.size};
    }else{
        const parts=[],digests=[];
        for(const path of v.clip){
            const b=await readFile(resolve(path));digests.push({name:basename(path),bytes:b.length,sha256:sha256(b)});
            parts.push(JSON.parse(path.endsWith('.gz')?gunzipSync(b):b));
        }
        raw=combineClipParts(parts);inputs={kind:'user-clipped-pbf',parts:digests};
    }
    const counts=validateRegionalClip(raw),meta=raw.townshipgo_clip,date=raw.osm3s.timestamp_osm_base;
    const areas=requested??meta.regions.map(r=>r.id);
    assert.ok(areas.length&&new Set(areas).size===areas.length&&areas.every(a=>STUDY_REGIONS.some(r=>r.id===a)),'Choose distinct supported pilot areas.');
    const release=date.slice(0,10)+'-'+sha256(JSON.stringify({elements:raw.elements,date,regions:meta.regions.map(r=>r.id),sourceURL})).slice(0,12);
    const stage=v['stage-dir']?resolve(v['stage-dir']):resolve(root,'.local/osm-refresh',release);
    const current=await readActiveReleases(root),next=structuredClone(current),reports=[],built=[];
    await mkdir(stage,{recursive:true});
    for(const area of areas){
        const previous=await loadCurrentPilot(area);
        if(current.areas[area]?.release===release){console.log(area+': this exact source release is already active.');continue;}
        assert.ok(previous,'The existing pilot is required for the comparison.');
        console.log('Rebuilding '+area+' from '+date);
        const selected=selectRegion(raw,area,sourceURL);
        const folder=resolve(stage,area),result=await buildRegionRelease(area,selected,previous,folder);
        const comparison=compareRegion(previous,result);
        const before=await loadWalkingWorld(area,undefined,releaseFiles(area,current,root));
        const oldDirectory=buildDiscoveryCatalogue({area,bundle:previous,elements:before.elements,features:before.features,dataDate:before.dataDate});
        comparison.previous_discovery=oldDirectory.counts;
        comparison.previous_map=before.features.reduce((s,f)=>(s[f.properties.kind]=(s[f.properties.kind]??0)+1,s),{});
        const shrank=(a,b)=>a>0&&b<a*.8;
        const loss=shrank(previous.graph.edges.length,result.bundle.graph.edges.length)||shrank(previous.context.coverage.destinations,result.bundle.context.coverage.destinations)||
            shrank(comparison.previous_map.building??0,comparison.map.building??0)||shrank(oldDirectory.counts.floor_places,result.catalogue.counts.floor_places)||
            shrank(oldDirectory.counts.transitions,result.catalogue.counts.transitions);

        const previousDates=[previous.graph.source.snapshot_at,...previous.context.sources.filter(s=>/^osm|^geofabrik|^prior-/i.test(s.id)).map(s=>s.data_at)].map(Date.parse).filter(Number.isFinite);
        const older=previousDates.some(d=>d>Date.parse(date));
        comparison.requires_coverage_review=!!loss;
        comparison.older_than_active=!!older;
        reports.push(comparison);built.push({area,folder,files:result.files});
        next.areas[area]={release,dataset_id:result.bundle.context.dataset_id,data_at:date};
    }
    const summary={version:1,release,source_url:sourceURL,source_name:meta.source_name,data_at:date,original_sha256:meta.source_sha256??null,
        source_counts:counts,omitted_relations:meta.counts.omitted_relations,input:inputs,areas:reports,
        active:false,note:'Mapped source only. Old databases and audits are retained; no private user data imported.'};
    const reportPath=resolve(stage,'refresh-report.json');await writeFile(reportPath,JSON.stringify(summary,null,2)+'\n');
    await writeFile(resolve(stage,'candidate-active.json'),JSON.stringify(next,null,2)+'\n');
    console.table(reports.map(r=>({area:r.area,old_paths:r.previous.paths,new_paths:r.current.paths,old_places:r.previous.destinations,new_places:r.current.destinations,indoor_points:r.discovery.floor_places,buildings:r.map.building??0,review:r.requires_coverage_review?'needed':'no'})));
    console.log('Staged release report: '+reportPath);
    if(v.apply&&built.length){
        assert.ok(!reports.some(r=>r.older_than_active),'This would replace a newer active source. Keep the newer release.');
        assert.ok(v['accept-coverage-loss']||!reports.some(r=>r.requires_coverage_review),'Large coverage loss (network, places, buildings or indoor data): review staging report before using --apply --accept-coverage-loss.');
        // Copy immutable release files first. The manifest is the sole
        // activation pointer and changes atomically after every file exists.
        // Do not delete any historical dataset or seed into a live database.
        const releaseDir=resolve(root,'data/osm-releases',release);
        await mkdir(releaseDir,{recursive:true});
        for(const {area,files} of built){
            const dest=resolve(releaseDir,area);
            await mkdir(resolve(dest,'source'),{recursive:true});
            for(const [key,src] of Object.entries(files)){
                const target=key==='bundle'?resolve(dest,'bundle.json.gz'):resolve(dest,'source',basename(src));
                let old;try{old=await readFile(target);}catch(e){if(e.code!=='ENOENT')throw e;}
                if(old){assert.equal(sha256(old),sha256(await readFile(src)),'Immutable release content differs; choose a different source release.');}
                else await copyFile(src,target);
            }
        }
        const published={...summary,active:true};
        await writeFile(resolve(releaseDir,'refresh-report.json'),JSON.stringify(published,null,2)+'\n');
        const manifestPath=resolve(root,releaseManifest),temporary=manifestPath+'.'+randomUUID()+'.tmp';
        try{
            // Fail if an independently activated release changed while
            // staging; do not silently replace another operator's update.
            assert.deepEqual(await readActiveReleases(root),current,'The active source changed during staging. Re-run the import.');
            await writeFile(temporary,JSON.stringify(next,null,2)+'\n');await rename(temporary,manifestPath);
        }finally{await rm(temporary,{force:true});}
        console.log('Activated source release '+release+'. Rebuild the app; use a distinct database to test this new revision.');
    }else console.log(built.length?'Staging finished. Nothing in the active map or database was replaced.':'All selected areas already use this exact release; no active data changed.');
}
