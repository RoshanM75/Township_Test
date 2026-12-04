// Clip transfers deliberately fit below the attachment tool's 32 MiB cap.
// All chunks share the exact source header and an ID; no partial import.
export const CLIP_TRANSFER_LIMIT=28*1024*1024;
export async function encodeClipParts(archive,compress,limit=CLIP_TRANSFER_LIMIT){
    const {elements,...metadata}=archive;
    const payload=(items,index,count)=>JSON.stringify({...metadata,townshipgo_clip:{...metadata.townshipgo_clip,part:index,parts:count,element_count:elements.length},elements:items});
    const groups=[elements];
    // Estimate and test actual compressed byte size rather than assuming a
    // particular compression ratio for different regions or tag sets.
    for(let i=0;i<groups.length;){
        const bytes=await compress(payload(groups[i],999999,999999));
        if(bytes.byteLength<=limit){i++;continue;}
        if(groups[i].length<=1)throw Error('A single compressed OSM record exceeds the transfer limit.');
        const half=Math.ceil(groups[i].length/2),a=groups[i];
        groups.splice(i,1,a.slice(0,half),a.slice(half));
    }
    const parts=[];
    for(let i=0;i<groups.length;i++){
        const data=await compress(payload(groups[i],i+1,groups.length));
        if(data.byteLength>limit)throw Error('The clipped file exceeds the upload limit.');
        const date=archive.osm3s.timestamp_osm_base.slice(0,10);
        parts.push({name:'townshipgo-osm-'+date+'-'+(i+1)+'-of-'+groups.length+'.osm.json.gz',data});
    }
    return parts;
}
export function combineClipParts(items){
    if(!items.length)throw Error('No clipped source files were selected.');
    const first=items[0],head=first.townshipgo_clip;
    if(first.version!==0.6||first.generator!=='TownshipGo OSM PBF clipper 1'||head?.version!==1||
        !head.clip_id||!Number.isSafeInteger(head.parts)||head.parts!==items.length||!Number.isSafeInteger(head.element_count)||
        !Number.isFinite(Date.parse(first.osm3s?.timestamp_osm_base)))throw Error('Select ALL parts of the same TownshipGo clip.');
    const signature=o=>{const {part,parts,element_count,...metadata}=o.townshipgo_clip;void part;return JSON.stringify([o.version,o.generator,o.osm3s,metadata,parts,element_count]);};
    const sig=signature(first),seenParts=new Set(),ids=new Set(),elements=[];
    for(const p of [...items].sort((a,b)=>a.townshipgo_clip?.part-b.townshipgo_clip?.part)){
        if(!p.townshipgo_clip||signature(p)!==sig||!Array.isArray(p.elements)||!Number.isSafeInteger(p.townshipgo_clip.part)||
            p.townshipgo_clip.part<1||p.townshipgo_clip.part>head.parts||seenParts.has(p.townshipgo_clip.part))throw Error('Mismatched or duplicated source part.');
        seenParts.add(p.townshipgo_clip.part);
        for(const e of p.elements){
            const k=e.type+'/'+e.id;
            if(!['node','way','relation'].includes(e.type)||!Number.isSafeInteger(e.id)||e.id<=0||ids.has(k))throw Error('Duplicate or invalid original OSM identity in clipped source.');
            ids.add(k);elements.push(e);
        }
    }
    if(elements.length!==head.element_count)throw Error('The uploaded parts are incomplete.');
    const {part,parts,element_count,...meta}=head;void part;void parts;void element_count;
    return {...first,townshipgo_clip:meta,elements};
}
