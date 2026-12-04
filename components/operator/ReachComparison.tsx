'use client';

import { useEffect, useRef } from 'react';
import type { PathEdge } from '@/lib/routing';

type Lines = PathEdge['geometry'][];

/** Matched-scale diagrams of the actual traversable edge fragments. Canvas keeps
 * a dense walking network to a single element per panel for low-power devices. */
export default function ReachComparison({before,after,origin,beforeCount,afterCount}:{before:Lines;after:Lines;origin:[number,number];beforeCount:number;afterCount:number}) {
    const previous = useRef<HTMLCanvasElement>(null);
    const proposed = useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        const [lat,lng]=origin, scaleX=Math.cos(lat*Math.PI/180)*111320, scaleY=110574;
        const points=[...before,...after];
        let west=0,east=0,north=0,south=0;
        for (const line of points) for(const [x,y] of line) {
            const dx=(x-lng)*scaleX,dy=(y-lat)*scaleY;
            west=Math.min(west,dx);east=Math.max(east,dx);north=Math.max(north,dy);south=Math.min(south,dy);
        }
        const width=560,height=320,scale=Math.min((width-48)/Math.max(15,east-west),(height-60)/Math.max(15,north-south));
        const x=(lon:number)=>width/2+((lon-lng)*scaleX-(east+west)/2)*scale;
        const y=(latitude:number)=>height/2-((latitude-lat)*scaleY-(north+south)/2)*scale;
        function draw(canvas:HTMLCanvasElement|null,lines:Lines,color:string) {
            const ctx=canvas?.getContext('2d');
            if(!ctx)return;
            ctx.fillStyle='#f2f5f1';ctx.fillRect(0,0,width,height);
            ctx.strokeStyle='#d8dfd8';ctx.lineWidth=1;
            for(let k=0;k<width;k+=40){ctx.beginPath();ctx.moveTo(k,0);ctx.lineTo(k,height);ctx.stroke();}
            for(let k=0;k<height;k+=40){ctx.beginPath();ctx.moveTo(0,k);ctx.lineTo(width,k);ctx.stroke();}
            ctx.strokeStyle=color;ctx.lineWidth=3;ctx.lineCap='round';ctx.lineJoin='round';
            ctx.beginPath();
            for(const line of lines)line.forEach(([lon,latitude],i)=>{if(i)ctx.lineTo(x(lon),y(latitude));else ctx.moveTo(x(lon),y(latitude));});
            ctx.stroke();
            ctx.fillStyle='#081a1b';ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x(lng),y(lat),6,0,2*Math.PI);ctx.fill();ctx.stroke();
            const metres=[1,5,10,25,50,100,250,500,1000].filter(v=>v*scale<90).at(-1)??1;
            ctx.lineWidth=2;ctx.strokeStyle='#142728';ctx.beginPath();ctx.moveTo(14,height-14);ctx.lineTo(14+metres*scale,height-14);ctx.stroke();
            ctx.font='16px system-ui';ctx.fillStyle='#142728';ctx.fillText(metres+' m',14,height-20);ctx.fillText('N ↑',width-44,22);
        }
        draw(previous.current,before,'#4d6070');draw(proposed.current,after,'#006653');
    },[before,after,origin]);
    return <figure className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{[
            {label:'Current map',count:beforeCount,ref:previous},{label:'With proposed work',count:afterCount,ref:proposed},
        ].map(v=><div key={v.label} className="overflow-hidden rounded-lg border border-slate-300">
            <p className="px-3 py-2 font-bold text-sm">{v.label} · {v.count} reachable</p>
            <canvas ref={v.ref} width={560} height={320} className="w-full" role="img" aria-label={v.label+', walking network with '+v.count+' destinations within budget'}/>
        </div>)}</div>
        <figcaption className="text-xs text-slate-600">Lines show reachable walking segments at the same scale. The dot marks the starting point. Map data © OpenStreetMap contributors, ODbL.</figcaption>
    </figure>;
}
