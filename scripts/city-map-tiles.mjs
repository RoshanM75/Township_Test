import {mkdir,writeFile,rm} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {KL_CITY_BOUNDS} from '../lib/kl-boundary.ts';
import {packFeatureBounds,boundsIntersect} from '../lib/neighbourhood-pack.ts';

// Static spatial tiles rather than one multi-megabyte GeoJSON source on every
// pan/zoom. Keep complete source features; deduplicate on the client by ID.
const step=.0125;
const collection=features=>({type:'FeatureCollection',features});
export async function writeCityMapTiles(features,output){
    const directory=new URL('kuala-lumpur-tiles/',output);
    await rm(directory,{recursive:true,force:true});await mkdir(directory,{recursive:true});
    const revision=createHash('sha256').update(JSON.stringify(features)).digest('hex').slice(0,16);
    const tiles=new Map();
    for(const [i,original] of features.entries()){
        const feature={...original,id:i+1},bounds=packFeatureBounds(feature);
        if(!bounds||!boundsIntersect(bounds,KL_CITY_BOUNDS))continue;
        const [s,w,n,e]=bounds;
        for(let row=Math.max(Math.floor(KL_CITY_BOUNDS[0]/step),Math.floor(s/step));row<=Math.min(Math.floor(KL_CITY_BOUNDS[2]/step),Math.floor(n/step));row++){
            for(let col=Math.max(Math.floor(KL_CITY_BOUNDS[1]/step),Math.floor(w/step));col<=Math.min(Math.floor(KL_CITY_BOUNDS[3]/step),Math.floor(e/step));col++){
                const id=row+'-'+col;if(!tiles.has(id))tiles.set(id,{id,bounds:[row*step,col*step,(row+1)*step,(col+1)*step],features:[]});
                tiles.get(id).features.push(feature);
            }
        }
    }
    const write=async(name,items)=>{
        const json=JSON.stringify(collection(items)),compressed=gzipSync(json,{level:6});await writeFile(new URL(name,directory),json);await writeFile(new URL(name+'.gz',directory),compressed);
        return {bytes:Buffer.byteLength(json),transfer_bytes:compressed.length,features:items.length};
    };
    const overview=features.flatMap((f,i)=>{
        const p=f.properties;
        // At city scale retain actual water, greenery, major roads, transit,
        // the municipal boundary and important place labels; no fake blocks.
        if(['green','water','watercourse','rail','contour'].includes(p.kind)||p.cityBoundary||
            (p.kind==='street'&&p.road==='major')||(p.kind==='label'&&(p.priority??9)<=3))
            return [{...f,id:i+1}];
        return [];
    });
    const manifest={version:1,revision,bounds:KL_CITY_BOUNDS,detail_min_zoom:14,max_detail_tiles:24,overview:{file:'overview.json',...await write('overview.json',overview)},tiles:[]};
    for(const t of tiles.values()){
        const file=t.id+'.json',counts={paths:0,buildings:0,trees:0};for(const f of t.features){if(f.properties.kind==='path')counts.paths++;else if(f.properties.kind==='building')counts.buildings++;else if(f.properties.kind==='tree')counts.trees++;}
        manifest.tiles.push({id:t.id,bounds:t.bounds,file,counts,...await write(file,t.features)});
    }
    manifest.tiles.sort((a,b)=>a.id.localeCompare(b.id));
    await writeFile(new URL('manifest.json',directory),JSON.stringify(manifest));
    console.log('KL spatial maps:',manifest.tiles.length,'detail tiles;',Math.round(manifest.overview.transfer_bytes/1024),'KiB compressed city overview; largest detail tile',Math.round(Math.max(...manifest.tiles.map(t=>t.transfer_bytes))/1024),'KiB');
    return manifest;
}
