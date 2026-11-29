import { dispatchPlan,type PlanningCommand,type PlanningSnapshot } from './planning-dispatch.ts';

export function createPlannerClient(snapshot:PlanningSnapshot,workerURL:string){
    let worker:Worker|null=null,id=0;const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;command:PlanningCommand}>();
    try { if(typeof Worker!=='undefined'){worker=new Worker(workerURL,{type:'module'});worker.postMessage({type:'initialise',snapshot});
        worker.onmessage=event=>{const request=pending.get(event.data.id);if(!request)return;pending.delete(event.data.id);if(event.data.error)request.reject(new Error(event.data.error));else request.resolve(event.data.result);};
        worker.onerror=()=>{worker?.terminate();worker=null;for(const request of pending.values()){try{request.resolve(dispatchPlan(snapshot,request.command));}catch{request.reject(new Error('Walking search unavailable.'));}}pending.clear();};
    }}catch{worker?.terminate();worker=null;}
    return {run:<T,>(command:PlanningCommand):Promise<T>=>worker?new Promise((resolve,reject)=>{const requestId=++id;pending.set(requestId,{resolve:value=>resolve(value as T),reject,command});worker!.postMessage({id:requestId,type:'run',command});}):Promise.resolve().then(()=>dispatchPlan(snapshot,command) as T),
        close:()=>{worker?.terminate();for(const request of pending.values())request.reject(new Error('Search replaced.'));pending.clear();}};
}
