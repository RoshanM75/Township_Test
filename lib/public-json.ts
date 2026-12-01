/** Static source snapshots use explicit gzip files on GitHub Pages. The plain
 * JSON file remains the compatibility fallback; no remote tile service is needed. */
export async function fetchPublicJSON<T>(url:string,options:RequestInit={},compressed=false):Promise<T>{
    if(compressed&&typeof DecompressionStream!=='undefined'){
        try{
            const response=await fetch(url.replace(/(?=[?#]|$)/,'.gz'),options);
            if(response.ok&&response.body){
                const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
                return await new Response(stream).json() as T;
            }
        }catch(error){if(options.signal?.aborted)throw error;}
    }
    const response=await fetch(url,options);
    if(!response.ok)throw Error('Public map data is unavailable.');
    return await response.json() as T;
}
