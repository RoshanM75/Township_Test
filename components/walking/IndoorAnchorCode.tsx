'use client';
import {useMemo,useState} from 'react';
import {QrCode,Copy,Download,Check} from 'lucide-react';
import qrcode from '@/vendor/qrcode/qrcode.mjs';
import type {IndoorBuilding,IndoorPoint} from '@/lib/discovery-data';
import type {PilotId} from '@/lib/pilots';
import {sitePath} from '@/lib/site';

export function indoorAnchorURL(area:PilotId,buildingId:string,pointId:string,origin:string){
    const url=new URL(sitePath('/resident/'),origin);url.searchParams.set('area',area);url.searchParams.set('building',buildingId);url.searchParams.set('indoorStart',pointId);return url.toString();
}
export default function IndoorAnchorCode({area,building,point}:{area:PilotId;building:IndoorBuilding;point:IndoorPoint}){
    const [open,setOpen]=useState(false),[copied,setCopied]=useState(false);
    const url=indoorAnchorURL(area,building.id,point.id,window.location.origin);
    const svg=useMemo(()=>{
        if(!open)return null;
        const qr=qrcode(0,'M');qr.addData(url,'Byte');qr.make();const size=qr.getModuleCount()+8;let path='';
        for(let r=0;r<qr.getModuleCount();r++)for(let c=0;c<qr.getModuleCount();c++)if(qr.isDark(r,c))path+='M'+(c+4)+' '+(r+4)+'h1v1h-1z';
        return {size,path,text:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+size+' '+size+'" width="600" height="600"><rect width="100%" height="100%" fill="white"/><path fill="black" d="'+path+'"/></svg>'};
    },[open,url]);
    function download(){if(!svg)return;const href=URL.createObjectURL(new Blob([svg.text],{type:'image/svg+xml'})),a=document.createElement('a');a.href=href;a.download='townshipgo-location-anchor.svg';a.click();setTimeout(()=>URL.revokeObjectURL(href),5000);}
    return <div className="tg-indoor-code">
        <button type="button" className="tg-btn" onClick={()=>setOpen(v=>!v)}><QrCode size={18} aria-hidden/> {open?'Hide location QR':'Location QR / share link'}</button>
        {open&&svg&&<div className="tg-stack"><p className="tg-small">This link identifies a public mapped point only. Scanning it opens the building and asks the visitor to confirm their position. Install signs only with building permission.</p>
            <svg className="tg-location-qr" viewBox={'0 0 '+svg.size+' '+svg.size} aria-label={'Location code for '+point.name} role="img"><rect width={svg.size} height={svg.size} fill="white"/><path shapeRendering="crispEdges" fill="black" d={svg.path}/></svg>
            <input className="tg-input tg-qr-link" readOnly value={url} aria-label="Public location link" onFocus={e=>e.currentTarget.select()}/>
            <div className="tg-quest-actions"><button type="button" className="tg-btn" onClick={async()=>{try{await navigator.clipboard.writeText(url);setCopied(true);}catch{setCopied(false);}}}>{copied?<Check size={16}/>:<Copy size={16}/>} {copied?'Copied':'Copy link'}</button><button type="button" className="tg-btn" onClick={download}><Download size={17} aria-hidden/> Download QR</button></div>
        </div>}
    </div>;
}
