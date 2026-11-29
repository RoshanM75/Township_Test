import { isNeighbourhoodEntry,validateNeighbourhoodPack,type NeighbourhoodCatalogue,type NeighbourhoodEntry,type NeighbourhoodPack } from './neighbourhood-pack.ts';

// A separate, explicit public-data cache. Do not cache API responses, reports,
// personal profiles or third-party basemap tiles.
export const neighbourhoodCacheName=(scope:string)=>`townshipgo-neighbourhoods-v1:${scope}`;
export interface SavedNeighbourhood { entry:NeighbourhoodEntry; downloaded_at:string }
const metadataHeader='X-TownshipGo-Pack';
const packURL=(scope:string,entry:NeighbourhoodEntry)=>new URL(`offline-data/${entry.file}`,scope).href;
const cacheFor=(scope:string)=>caches.open(neighbourhoodCacheName(scope));

async function decodePack(response:Response,entry:NeighbourhoodEntry){
    if(!response.ok)throw Error('The map file could not be downloaded.');
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength!==entry.bytes)throw Error('Map size changed. Refresh the catalogue and try again.');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    if(digest!==entry.sha256)throw Error('Map download was incomplete. Your old version has been kept.');
    const pack=JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if(!validateNeighbourhoodPack(pack,entry))throw Error('This map is not a matching public walking snapshot.');
    return {bytes,pack};
}
function readMetadata(response:Response|undefined):SavedNeighbourhood|null{
    try{const value=JSON.parse(decodeURIComponent(response?.headers.get(metadataHeader)??''));
        return isNeighbourhoodEntry(value.entry)&&typeof value.downloaded_at==='string'&&Number.isFinite(Date.parse(value.downloaded_at))?value:null;
    }catch{return null;}
}
export async function savedNeighbourhoods(scope:string){
    if(!('caches' in globalThis))return [];
    const cache=await cacheFor(scope),result:SavedNeighbourhood[]=[];
    for(const request of await cache.keys()){
        const meta=readMetadata(await cache.match(request));
        if(meta&&request.url===packURL(scope,meta.entry))result.push(meta);
    }
    return result.sort((a,b)=>b.downloaded_at.localeCompare(a.downloaded_at));
}
export async function loadNeighbourhoodCatalogue(scope:string):Promise<NeighbourhoodCatalogue>{
    const response=await fetch(new URL('offline-data/catalogue.json',scope),{cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Map catalogue unavailable.');
    const data=await response.json() as NeighbourhoodCatalogue;
    if(data.version!==1||!Array.isArray(data.entries)||!data.entries.every(isNeighbourhoodEntry))throw Error('Map catalogue is invalid.');
    return data;
}
export async function downloadNeighbourhood(scope:string,entry:NeighbourhoodEntry):Promise<NeighbourhoodPack>{
    if(!isNeighbourhoodEntry(entry))throw Error('Invalid map selection.');
    const response=await fetch(packURL(scope,entry),{cache:'no-store',signal:AbortSignal.timeout(120000)});
    const {bytes,pack}=await decodePack(response,entry),cache=await cacheFor(scope);
    const downloaded_at=new Date().toISOString();
    // Store the actual checked bytes before deleting a superseded version.
    // If quota or the network fails the previous download is still available.
    await cache.put(packURL(scope,entry),new Response(bytes,{headers:{'Content-Type':'application/json',[metadataHeader]:encodeURIComponent(JSON.stringify({entry,downloaded_at}))}}));
    for(const old of await cache.keys()){
        if(old.url===packURL(scope,entry))continue;
        const meta=readMetadata(await cache.match(old));
        if(meta?.entry.id===entry.id)await cache.delete(old);
    }
    return pack;
}
export async function openNeighbourhood(scope:string,entry:NeighbourhoodEntry){
    if(!isNeighbourhoodEntry(entry))throw Error('Invalid map selection.');
    const cache=await cacheFor(scope),response=await cache.match(packURL(scope,entry));
    if(!response)throw Error('This download was removed by the browser. Download the map again while connected.');
    return (await decodePack(response,entry)).pack;
}
export async function removeNeighbourhood(scope:string,entry:NeighbourhoodEntry){
    if(!isNeighbourhoodEntry(entry))return;
    const cache=await cacheFor(scope);await cache.delete(packURL(scope,entry));
}
