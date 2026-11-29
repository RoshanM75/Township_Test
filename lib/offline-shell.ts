export async function enableOfflineShell(scope:string){
    if(!('serviceWorker' in navigator)||!('caches' in window)||!window.isSecureContext)return false;
    try{
        const registration=await navigator.serviceWorker.register(new URL('walk-offline-worker.js',scope),{scope,updateViaCache:'none'});
        const worker=registration.installing||registration.waiting||registration.active;
        if(!worker)return false;
        if(worker.state!=='activated')await new Promise<void>((resolve,reject)=>{
            const timer=setTimeout(()=>{worker.removeEventListener('statechange',change);reject(Error('Offline setup timed out'));},30000);
            const change=()=>{if(worker.state==='activated'||worker.state==='redundant'){clearTimeout(timer);worker.removeEventListener('statechange',change);if(worker.state==='activated')resolve();else reject(Error('Offline setup failed'));}};
            worker.addEventListener('statechange',change);change();
        });
        return !!(await caches.match(new URL('offline-neighbourhoods.html',scope).href))&&!!(await caches.match(new URL('offline-walks.html',scope).href));
    }catch{return false;}
}
