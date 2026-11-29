/* Only explicit same-origin public pack downloads and the standalone viewer
 * shell are stored. API responses, private pages, location and third-party
 * tiles are never intercepted or automatically cached. */
importScripts('offline-cache-manifest.js');
const scope = new URL(self.registration.scope);
const shell = self.TOWNSHIP_OFFLINE_SHELL;
const shellPrefix=`townshipgo-offline-shell:${scope.href}:`;
const shellCache=shellPrefix+shell.revision;
const packsCache=`townshipgo-neighbourhoods-v1:${scope.href}`;
const catalogueCache=`townshipgo-neighbourhood-catalogue-v1:${scope.href}`;
const viewer=new URL('offline-walks.html',scope).href;
const areas=new URL('offline-neighbourhoods.html',scope).href;
const catalogue=new URL('offline-data/catalogue.json',scope).href;
const shellURLs=new Set(shell.files.map(file=>new URL(file,scope).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
    const cache=await caches.open(shellCache);
    // The shell only becomes active when its complete version is available.
    try{await cache.addAll([...shellURLs].map(url=>new Request(url,{cache:'reload'})));}
    catch(error){await caches.delete(shellCache);throw error;}
    await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
    for(const name of await caches.keys())if(name.startsWith(shellPrefix)&&name!==shellCache)await caches.delete(name);
    await self.clients.claim();
})()));
async function offlineRedirect(){
    const cache=await caches.open(packsCache);
    return Response.redirect((await cache.keys()).length?areas:viewer,302);
}
self.addEventListener('fetch',event=>{
    if(event.request.method!=='GET')return;
    const url=new URL(event.request.url);
    if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
    const clean=url.href.split('?')[0];
    const scopePath=scope.pathname.replace(/\/$/,'');
    if(event.request.mode==='navigate'&&[scopePath,`${scope.pathname}resident`].includes(url.pathname.replace(/\/$/,''))){
        event.respondWith(fetch(event.request).catch(offlineRedirect));return;
    }
    if(shellURLs.has(clean)){
        // Shell assets are kept together to avoid module-version mismatches.
        event.respondWith((async()=>{
            const cache=await caches.open(shellCache);return (await cache.match(clean))||fetch(event.request);
        })());return;
    }
    if(clean===catalogue){
        event.respondWith((async()=>{
            const cache=await caches.open(catalogueCache);
            try{const response=await fetch(event.request);if(response.ok)await cache.put(catalogue,response.clone());return response;}
            catch{return (await cache.match(catalogue))||new Response('Offline map catalogue unavailable.',{status:503});}
        })());return;
    }
    // Explicit pack retrieval uses Cache Storage directly; a regular network
    // request is not cached until the UI validates its size, hash and identity.
});
