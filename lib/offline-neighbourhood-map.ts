import type { NeighbourhoodPack,NeighbourhoodBounds } from './neighbourhood-pack.ts';
import { packFeatureBounds,boundsIntersect } from './neighbourhood-pack.ts';
import { infrastructureColour,labelColour,mapColors,pathColour,polygonColour,roadColour,type DetailFeature } from './map-detail.ts';
import { mapHalo,themeColour,type MapTheme } from './map-themes.ts';
import type { JourneyRoute } from './walking.ts';

type XY=[number,number];
const order=['landuse','green','pitch','water','plaza','parking','deck','contour','watercourse','street','rail','path','boundary','building','vegetation','infrastructure','tree','landmark-model','label'];
const scaleLat=110574;
/** Low-power detailed 2D view of the actual downloaded vector features. No
 * external map library, tiles, remote fonts or location access is necessary. */
export function createOfflineMap(canvas:HTMLCanvasElement,pack:NeighbourhoodPack,onScale:(text:string)=>void){
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('This browser cannot display an offline map.');
    const bounds=pack.info.bounds,mid:[number,number]=[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2];
    const scaleLng=111320*Math.cos(mid[0]*Math.PI/180);
    const metres=([lng,lat]:number[]):XY=>[(lng-mid[1])*scaleLng,(mid[0]-lat)*scaleLat];
    const unproject=([x,y]:XY):XY=>[mid[0]-y/scaleLat,mid[1]+x/scaleLng];
    type Prepared={feature:DetailFeature;bounds:NeighbourhoodBounds;paths:XY[][];polygon:boolean;point:boolean};
    const features:Prepared[]=pack.features.flatMap(f=>{
        const b=packFeatureBounds(f),g=f.geometry;if(!b||!g)return [];
        let paths:XY[][]=[];const polygon=g.type==='Polygon'||g.type==='MultiPolygon';
        if(g.type==='Point')paths=[[metres(g.coordinates)]];else if(g.type==='LineString')paths=[g.coordinates.map(metres)];
        else if(g.type==='MultiLineString'||g.type==='Polygon')paths=g.coordinates.map(path=>path.map(metres));
        else if(g.type==='MultiPolygon')paths=g.coordinates.flatMap(poly=>poly.map(path=>path.map(metres)));
        return paths.length?[{feature:f,bounds:b,paths,polygon,point:g.type==='Point'}]:[];
    }).sort((a,b)=>order.indexOf(a.feature.properties.kind)-order.indexOf(b.feature.properties.kind));
    let centre:XY=[0,0],zoom=1,frame=0,active=true,theme:MapTheme='classic',route:JourneyRoute|null=null,start:XY|null=null,end:XY|null=null;
    const extentX=(bounds[3]-bounds[1])*scaleLng/2,extentY=(bounds[2]-bounds[0])*scaleLat/2;
    const size=()=>[canvas.clientWidth,canvas.clientHeight] as const;
    const baseScale=()=>Math.max(.001,Math.min((canvas.clientWidth-24)/(2*extentX),(canvas.clientHeight-24)/(2*extentY)));
    const scale=()=>baseScale()*zoom;
    function clamp(){centre=[Math.max(-extentX,Math.min(extentX,centre[0])),Math.max(-extentY,Math.min(extentY,centre[1]))];}
    function screen([x,y]:XY):XY{const [w,h]=size(),s=scale();return [(x-centre[0])*s+w/2,(y-centre[1])*s+h/2];}
    function world([x,y]:XY):XY{const [w,h]=size(),s=scale();return [(x-w/2)/s+centre[0],(y-h/2)/s+centre[1]];}
    function trace(paths:XY[][],closed:boolean){ctx!.beginPath();for(const path of paths){for(const [i,p] of path.entries()){const [x,y]=screen(p);if(i)ctx!.lineTo(x,y);else ctx!.moveTo(x,y);}if(closed)ctx!.closePath();}}
    function stroke(paths:XY[][],colour:string,width:number,dash:number[]=[],alpha=1,closed=false){trace(paths,closed);ctx!.strokeStyle=colour;ctx!.lineWidth=width;ctx!.setLineDash(dash);ctx!.globalAlpha=alpha;ctx!.lineJoin='round';ctx!.lineCap='round';ctx!.stroke();ctx!.setLineDash([]);ctx!.globalAlpha=1;}
    function draw(){
        frame=0;if(!active)return;
        const [w,h]=size();if(!w||!h)return;
        const ratio=Math.min(2,devicePixelRatio||1),s=scale();if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);}
        ctx!.setTransform(ratio,0,0,ratio,0,0);ctx!.fillStyle=theme==='dark'?'#0f1c22':'#e4e2dc';ctx!.fillRect(0,0,w,h);
        const a=screen([-extentX,-extentY]),b=screen([extentX,extentY]);ctx!.save();ctx!.beginPath();ctx!.rect(a[0],a[1],b[0]-a[0],b[1]-a[1]);ctx!.clip();ctx!.fillStyle=themeColour(mapColors.ground,theme);ctx!.fillRect(0,0,w,h);
        const cornerA=unproject(world([-30,h+30])),cornerB=unproject(world([w+30,-30]));const viewport:NeighbourhoodBounds=[cornerA[0],cornerA[1],cornerB[0],cornerB[1]];
        const visible=features.filter(f=>boundsIntersect(f.bounds,viewport));
        for(const f of visible){const p=f.feature.properties;if(p.kind==='landmark-model'||p.kind==='label')continue;
            // Local pack scale is metres per screen pixel; minor features appear
            // progressively as the walker zooms in.
            if(f.polygon){
                if(p.kind==='infrastructure'&&s<.35||p.kind==='building'&&s<.065)continue;
                trace(f.paths,true);ctx!.fillStyle=themeColour(polygonColour(p),theme);ctx!.globalAlpha=p.modelKind==='roof'?.7:1;ctx!.fill('evenodd');ctx!.globalAlpha=1;
                if(p.kind==='building'&&s>.16)stroke(f.paths,themeColour(mapColors.buildingOutline,theme),.6,[],.8,true);
            }else if(f.point){
                if(p.kind==='tree'){if(s<.65)continue;const [x,y]=screen(f.paths[0][0]);ctx!.beginPath();ctx!.arc(x,y,2.5,0,Math.PI*2);ctx!.fillStyle=themeColour('#86a982',theme);ctx!.fill();continue;}
                if(s<.32||p.kind!=='infrastructure')continue;const [x,y]=screen(f.paths[0][0]);ctx!.beginPath();ctx!.arc(x,y,3,0,Math.PI*2);ctx!.fillStyle=themeColour(infrastructureColour(p),theme);ctx!.fill();
            }else if(p.kind==='street'){
                if(p.road!=='major'&&s<.08)continue;
                const width=Math.max(.8,Math.min(18,(p.road==='major'?11:6)*s*.75));stroke(f.paths,themeColour(mapColors.roadEdge,theme),width+1.1);stroke(f.paths,themeColour(roadColour(p),theme),width);
            }else if(p.kind==='path')stroke(f.paths,themeColour(pathColour(p),theme),Math.max(.8,Math.min(3,s*1.7)),p.restricted||p.structure==='tunnel'?[2,4]:p.covered?[]:[3,2],p.restricted?.55:.88);
            else if(p.kind==='rail')stroke(f.paths,themeColour(mapColors.rail,theme),1,[3,2],.8);
            else if(p.kind==='watercourse')stroke(f.paths,themeColour(mapColors.waterEdge,theme),Math.max(1,s*3));
            else if(p.kind==='contour'&&s>.1)stroke(f.paths,themeColour(mapColors.contour,theme),.7,[],.5);
            else if(p.kind==='infrastructure'&&s>.25)stroke(f.paths,themeColour(infrastructureColour(p),theme),2,[3,2],.85);
        }
        // Sparse priority labels, shared map vocabulary and collision avoidance.
        const labels=visible.filter(f=>f.point&&f.feature.properties.kind==='label'&&f.feature.properties.name).sort((a,b)=>(a.feature.properties.priority??9)-(b.feature.properties.priority??9));
        const used:Array<[number,number,number,number]>=[];
        for(const f of labels){const p=f.feature.properties,name=p.name!;if((p.priority??9)>3&&s<.14||(p.priority??9)>5&&s<.35)continue;const [x,y]=screen(f.paths[0][0]);ctx!.font=`${(p.priority??9)<4?650:500} ${(p.priority??9)<4?11:10}px system-ui`;const width=Math.min(130,ctx!.measureText(name).width),box:[number,number,number,number]=[x-width/2-3,y-9,x+width/2+3,y+9];if(x<10||y<10||x>w-10||y>h-10||used.some(b=>box[0]<=b[2]&&box[2]>=b[0]&&box[1]<=b[3]&&box[3]>=b[1]))continue;used.push(box);ctx!.lineWidth=3;ctx!.strokeStyle=mapHalo(theme);ctx!.fillStyle=themeColour(labelColour(p),theme);ctx!.textAlign='center';ctx!.textBaseline='middle';ctx!.strokeText(name,x,y,130);ctx!.fillText(name,x,y,130);}
        if(route?.coordinates.length){const path=route.coordinates.map(([lat,lng])=>metres([lng,lat]));stroke([path],theme==='dark'?'#0d1820':'#fffdf8',9);stroke([path],theme==='dark'?'#f4a5bb':'#8b283f',5);}
        for(const [p,c] of [[start,'#176759'],[end,'#8b283f']] as const)if(p){const [x,y]=screen(metres([p[1],p[0]]));ctx!.beginPath();ctx!.arc(x,y,6,0,Math.PI*2);ctx!.fillStyle=c;ctx!.fill();ctx!.strokeStyle='#fff';ctx!.lineWidth=2;ctx!.stroke();}
        ctx!.restore();
        const target=60/s;const step=10**Math.floor(Math.log10(target));const m=Math.max(step,Math.floor(target/step)*step);onScale(m>=1000?`${(m/1000).toFixed(1)} km`:`${Math.round(m)} m`);
    }
    const schedule=()=>{if(!frame&&active)frame=requestAnimationFrame(draw);};
    function zoomAt(factor:number,at:XY=[canvas.clientWidth/2,canvas.clientHeight/2]){const before=world(at);zoom=Math.max(.8,Math.min(40,zoom*factor));const after=world(at);centre=[centre[0]+before[0]-after[0],centre[1]+before[1]-after[1]];clamp();schedule();}
    let drag:{id:number;x:number;y:number}|null=null;
    const down=(e:PointerEvent)=>{if(e.button!==0||drag)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);};
    const move=(e:PointerEvent)=>{if(drag?.id!==e.pointerId)return;centre=[centre[0]-(e.clientX-drag.x)/scale(),centre[1]-(e.clientY-drag.y)/scale()];drag.x=e.clientX;drag.y=e.clientY;clamp();schedule();};
    const up=(e:PointerEvent)=>{if(drag?.id===e.pointerId)drag=null;};
    const wheel=(e:WheelEvent)=>{e.preventDefault();const rect=canvas.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*.0015),[e.clientX-rect.left,e.clientY-rect.top]);};
    const keys=(e:KeyboardEvent)=>{if(['+','=','-','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();if(e.key==='+'||e.key==='=')zoomAt(1.4);else if(e.key==='-')zoomAt(1/1.4);else{const d=70/scale();centre=[centre[0]+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),centre[1]+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0)];clamp();schedule();}}};
    canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('wheel',wheel,{passive:false});canvas.addEventListener('keydown',keys);const ro=new ResizeObserver(schedule);ro.observe(canvas);schedule();
    return {zoomIn:()=>zoomAt(1.5),zoomOut:()=>zoomAt(1/1.5),reset:()=>{centre=[0,0];zoom=1;schedule();},setTheme:(value:MapTheme)=>{theme=value;schedule();},setPoints:(a:XY|null,b:XY|null)=>{start=a;end=b;schedule();},
        setRoute:(r:JourneyRoute|null)=>{route=r;if(r?.coordinates.length){const xy=r.coordinates.map(([lat,lng])=>metres([lng,lat])),xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
            centre=[(minX+maxX)/2,(minY+maxY)/2];zoom=Math.max(1,Math.min(35,Math.min((canvas.clientWidth-70)/Math.max(50,maxX-minX),(canvas.clientHeight-70)/Math.max(50,maxY-minY))/baseScale()));clamp();}schedule();},
        dispose:()=>{active=false;cancelAnimationFrame(frame);ro.disconnect();canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up);canvas.removeEventListener('wheel',wheel);canvas.removeEventListener('keydown',keys);}};
}
