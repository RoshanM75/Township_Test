// Produce one downloadable HTML file that works fully offline, including
// the same parser as the CLI. No need to upload a regional PBF to a service.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=f=>readFile(resolve(root,f),'utf8');
const upstream=await read('node_modules/pbf/dist/pbf.js');
const license=await read('node_modules/pbf/LICENSE');
const core=(await read('scripts/osm-pbf-clip.mjs')).replace("import Pbf from 'pbf';",'').replace(/^export /gm,'');
const parts=(await read('scripts/osm-clip-parts.mjs')).replace(/^export /gm,'');
const worker=`
self.onmessage=async({data})=>{
    const {file,regions,sourceDate}=data;
    async function inflate(bytes,expected){
        const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
        const output=new Uint8Array(expected);let pos=0;
        try{while(true){const {value,done}=await stream.read();if(done)break;if(pos+value.length>expected)throw Error('Invalid decompressed OSM block.');output.set(value,pos);pos+=value.length;}}
        finally{await stream.cancel().catch(()=>{});}
        if(pos!==expected)throw Error('Incomplete OSM block.');return output;
    }
    const compress=async text=>new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    try{
        const reader={size:file.size,read:async(offset,len)=>new Uint8Array(await file.slice(offset,offset+len).arrayBuffer()),inflate};
        const archive=await clipOSMPbf(reader,regions,{sourceName:file.name,sourceDate,clipId:crypto.randomUUID(),progress:p=>self.postMessage({kind:'progress',...p})});
        self.postMessage({kind:'progress',pass:'compress',percent:0});
        const results=await encodeClipParts(archive,compress);
        self.postMessage({kind:'done',metadata:archive.townshipgo_clip,date:archive.osm3s.timestamp_osm_base,results},results.map(r=>r.data.buffer));
    }catch(e){self.postMessage({kind:'error',message:e instanceof Error?e.message:String(e)});}
};
`;
const escapeScript=s=>s.replace(/<\/script/gi,'<\\/script');
const template=await read('scripts/osm-clipper-template.html');
const body=template.replace('/* WORKER_SOURCE */',escapeScript(JSON.stringify('/* Pbf 4.0.2 BSD-3-Clause\n'+license+' */\n'+upstream+';\n'+core+'\n'+parts+'\n'+worker)))
    .replace('/* STUDY_REGIONS */',escapeScript(JSON.stringify((await import('./osm-pbf-clip.mjs')).STUDY_REGIONS)));
await writeFile(resolve(root,'public/osm-clipper.html'),body);
console.log('Standalone offline OSM clipper ready: public/osm-clipper.html');
