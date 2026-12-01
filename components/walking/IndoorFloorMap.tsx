'use client';
import {useMemo,useState} from 'react';
import {Plus,Minus,Layers3,Map as MapIcon} from 'lucide-react';
import type {IndoorBuilding,IndoorFeature,IndoorPoint} from '@/lib/discovery-data';
import type {FloorStep} from '@/lib/indoor-routing';
import {floorLabel} from '@/lib/discovery-data';
import type {PathEdge} from '@/lib/routing';

function colours(kind:IndoorFeature['kind']){
    if(kind==='unit')return {fill:'#e8ddcc',stroke:'#a48a69'};
    if(kind==='room')return {fill:'#e0e9e8',stroke:'#8eaaa9'};
    if(kind==='stairs'||kind==='escalator'||kind==='ramp')return {fill:'#f4e1bc',stroke:'#b78336'};
    if(kind==='lift')return {fill:'#dfe8f5',stroke:'#53769c'};
    return {fill:'#dfece5',stroke:'#719b83'};
}
const pointSymbol=(k:IndoorPoint['kind'])=>({place:'•',entry:'E',checkpoint:'○',lift:'L',door:'D',toilet:'WC',seat:'S',water:'W'}[k]);
export default function IndoorFloorMap({building,floor,points,selected,start,edges,steps,onSelect}:{building:IndoorBuilding;floor:number|null;points:IndoorPoint[];selected:string;start?:string;edges:PathEdge[];steps?:FloorStep[];onSelect:(point:IndoorPoint)=>void}){
    const [zoom,setZoom]=useState(1),[stacked,setStacked]=useState(false);
    const [s,w,n,e]=building.bounds,spanX=Math.max(.00001,e-w),spanY=Math.max(.00001,n-s),scale=Math.min(310/spanX,218/spanY);
    const allLevels=building.floors.map(f=>f.level),offset=Math.max(0,Math.min(allLevels.length-10,allLevels.indexOf(floor??0)-4)),levels=allLevels.slice(offset,offset+10),stackFloors=stacked&&levels.length>1?levels:[floor];
    const currentFloor=typeof floor==='number'?floor:levels[0]??0;
    const cx=(w+e)/2,cy=(s+n)/2;
    const project=([lng,lat]:[number,number],isStack=false,index=0)=>[180+(lng-cx)*scale*(isStack?.87:1)+(isStack?(lat-cy)*scale*.3:0),isStack?126-(lat-cy)*scale*.43+(stackFloors.length-1)*8-index*16:130-(lat-cy)*scale] as const;
    const line=(coords:[number,number][],isStack=false,index=0)=>coords.map(p=>project(p,isStack,index).join(',')).join(' ');
    const path=(rings:[number,number][][],isStack=false,index=0)=>rings.map(r=>'M'+r.map(p=>project(p,isStack,index).join(',')).join(' L')+' Z').join(' ');
    const edgeMap=useMemo(()=>new Map(edges.map(e=>[e.id,e])),[edges]);
    function shape(f:IndoorFeature,index:number,stack:boolean){
        const g=f.geometry,c=colours(f.kind);
        if(g.type==='Polygon')return <path key={f.id} d={path(g.coordinates,stack,index)} fill={c.fill} stroke={c.stroke} strokeWidth="1" fillRule="evenodd" opacity={f.restricted?.35:.8}/>;
        if(g.type==='MultiPolygon')return <g key={f.id}>{g.coordinates.map((r,i)=><path key={i} d={path(r,stack,index)} fill={c.fill} stroke={c.stroke} strokeWidth="1" fillRule="evenodd"/>)}</g>;
        if(g.type==='LineString')return <polyline key={f.id} points={line(g.coordinates,stack,index)} stroke={c.stroke} fill="none" strokeWidth={f.kind==='corridor'?2.3:2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={f.restricted?'3 4':f.kind==='corridor'?'2 2':undefined}/>;
        const [x,y]=project(g.coordinates,stack,index);return <circle key={f.id} cx={x} cy={y} r="2.3" fill={c.stroke}/>;
    }
    return <div className="tg-indoor-map-wrap">
        <div className="tg-indoor-map-top"><span>{stacked?'Schematic level stack':floor===null?'Floor not recorded':'Floor '+(building.floors.find(f=>f.level===floor)?.label??floorLabel(floor))}</span><div className="tg-indoor-map-tools">
            <button type="button" aria-label="2D floor view" aria-pressed={!stacked} onClick={()=>setStacked(false)}><MapIcon size={17} aria-hidden/>2D</button>
            <button type="button" aria-label="Stacked floors" aria-pressed={stacked} disabled={building.floors.length<2} onClick={()=>setStacked(true)}><Layers3 size={17} aria-hidden/>3D</button></div></div>
        <svg viewBox={`${180-180/zoom} ${130-130/zoom} ${360/zoom} ${260/zoom}`} className="tg-indoor-map" role="img" aria-label={stacked?'Schematic comparison of mapped floors':'Mapped features on the selected floor'}>
            <defs><pattern id="tg-floor-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0L0 0 0 20" stroke="#deded5" strokeWidth=".55" fill="none"/></pattern></defs>
            <rect width="360" height="260" fill="#f2f2e9"/><rect width="360" height="260" fill="url(#tg-floor-grid)"/>
            {stackFloors.map((level,i)=>{
                const z=stacked&&stackFloors.length>1,active=!z||level===currentFloor,features=building.features.filter(f=>level===null?!f.floors.length:f.floors.includes(level));
                const dots=points.filter(p=>p.floor===level);
                const routes=steps?.filter(s=>s.from_floor===level||s.to_floor===level)??[];
                return <g key={String(level)} opacity={active?1:.65}>
                    {building.footprint.map((r,j)=><path key={j} d={path(r,z,i)} fill={z?'#fffdf7':'#fffefa'} fillOpacity={z?.82:.96} stroke="#8e9c90" strokeWidth="1.4" strokeDasharray="4 3" fillRule="evenodd"/>)}
                    {features.map(f=>shape(f,i,z))}
                    {building.links.filter(l=>l.from_floor===level||l.to_floor===level).map(l=>{const e=edgeMap.get(l.edge_id);return e?<polyline key={l.edge_id} points={line(e.geometry,z,i)} fill="none" stroke={l.kind==='corridor'?'#35806b':'#b27b35'} strokeWidth="2.7" strokeDasharray={l.kind==='corridor'?undefined:'3 2'} strokeLinecap="round"/>:null;})}
                    {routes.map((step,j)=>{const coords=step.coordinates.map(([lat,lng])=>[lng,lat] as [number,number]);return coords.length>1?<g key={j}><polyline points={line(coords,z,i)} fill="none" stroke="white" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/><polyline points={line(coords,z,i)} fill="none" stroke="#8b2b45" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={step.from_floor===step.to_floor?undefined:'5 3'}/></g>:null;})}
                    {z&&<text x="14" y={126+(stackFloors.length-1)*8-i*16} fontSize="9" fontWeight="700" fill="#435c50">{building.floors.find(f=>f.level===level)?.label??floorLabel(level??0)}</text>}
                    {dots.filter(p=>active||p.id===selected).map((p,index)=>{
                        const [x,y]=project([p.coordinates[1],p.coordinates[0]],z,i),chosen=p.id===selected||p.id===start,lab=chosen||index<6&&p.kind==='place';
                        return <g key={p.id} className="tg-floor-dot" onClick={()=>onSelect(p)}>{chosen&&<circle cx={x} cy={y} r="10" fill="#f6dee4" stroke="#8b2b45" strokeWidth="1.5"/>}<circle cx={x} cy={y} r={chosen?6.8:p.kind==='place'?4.4:5.8} fill={p.id===start?'#27674e':p.id===selected?'#8b2b45':p.kind==='place'?'#b27939':'#4c816e'} stroke="white" strokeWidth="1.4"/>{p.kind!=='place'&&<text x={x} y={y+2.7} fontSize={p.kind==='toilet'?5.8:8} fontWeight="800" textAnchor="middle" fill="white">{pointSymbol(p.kind)}</text>}
                            {lab&&!z&&<text x={x+7} y={y-7} fontSize={chosen?10:8.2} fontWeight={chosen?'750':'600'} fill="#293d34" stroke="white" strokeWidth="2.6" paintOrder="stroke">{p.name.length>28?p.name.slice(0,27)+'…':p.name}</text>}
                        </g>;
                    })}
                </g>;
            })}
        </svg>
        <div className="tg-indoor-zoom"><button type="button" aria-label="Zoom in floor map" disabled={zoom>=3} onClick={()=>setZoom(z=>Math.min(3,z*1.4))}><Plus size={18} aria-hidden/></button><button type="button" aria-label="Zoom out floor map" disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z/1.4))}><Minus size={18} aria-hidden/></button><button type="button" onClick={()=>setZoom(1)}>Fit</button></div>
        <div className="tg-indoor-map-key"><span><i data-kind="place"/> Shops & places</span><span><i data-kind="path"/> Mapped paths</span><span><i data-kind="route"/> Selected route</span></div>
        <p className="tg-small">The dashed outline is the building footprint, not a complete floor plan. {stacked?'Floor spacing is illustrative, not measured.'+(allLevels.length>10?' Showing '+levels.length+' of '+allLevels.length+' levels around your selection.':''):'Tap a point or select it below.'}</p>
    </div>;
}
