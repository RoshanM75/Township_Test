// Offline, bounded reader for the public OpenStreetMap PBF (not vector map
// tiles). Wire format: OSM's fileformat.proto / osmformat.proto. Pbf 4.0.2
// is already used by MapLibre. No OSM account, upload or remote service.
import Pbf from 'pbf';

export const CLIP_VERSION=1;
export const STUDY_REGIONS=Object.freeze([
    {id:'kuala-lumpur',name:'Kuala Lumpur city',bounds:[3.0333979,101.615139,3.2445538,101.7584948]},
    {id:'pasar-seni',name:'Central Kuala Lumpur',bounds:[3.116,101.665,3.162,101.720]},
    {id:'um-campus',name:'Universiti Malaya',bounds:[3.109,101.634,3.136,101.671]},
]);
// Extent for complete ways/relations close to a planning boundary. The
// application separately applies its exact municipal polygon and pilot bounds.
const MARGIN=.001;
const MAX_BLOCK=32*1024*1024,MAX_HEADER=64*1024;
const ensure=(condition,message)=>{if(!condition)throw Error(message);};
const integer=(n)=>Number.isSafeInteger(n);
const idOK=n=>integer(n)&&n>0;
const coordOK=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
const parse=(bytes,fn,out)=>{const p=new Pbf(bytes);p.readFields(fn,out);ensure(p.pos===p.length,'Truncated protobuf field.');return out;};
const append=(a,p,signed=false)=>signed?p.readPackedSVarint(a):p.readPackedVarint(a);
const validRegions=regions=>regions.length>0&&regions.every(r=>typeof r.id==='string'&&Array.isArray(r.bounds)&&r.bounds.length===4&&r.bounds.every(Number.isFinite)&&r.bounds[0]<r.bounds[2]&&r.bounds[1]<r.bounds[3]);

function parseHeader(bytes){
    const raw=parse(bytes,(t,o,p)=>{
        if(t===1)o.bbox=parse(p.readBytes(),(k,b,q)=>{if(k>=1&&k<=4)b[k]=q.readSVarint()/1e9;},{});
        if(t===4)o.required.push(p.readString());
        if(t===5)o.optional.push(p.readString());
        if(t===16)o.writer=p.readString();
        if(t===32)o.timestamp=p.readVarint(true);
        if(t===33)o.sequence=p.readVarint(true);
    },{required:[],optional:[]});
    ensure(raw.required.includes('OsmSchema-V0.6'),'This is not an OSM 0.6 snapshot.');
    ensure(raw.required.every(f=>['OsmSchema-V0.6','DenseNodes'].includes(f)),'Unsupported or historical PBF format. Use a current Geofabrik OSM snapshot.');
    const at=raw.timestamp&&new Date(raw.timestamp*1000);
    ensure(!at||Number.isFinite(at.getTime()),'Invalid OSM replication timestamp.');
    const bbox=raw.bbox?[raw.bbox[4],raw.bbox[1],raw.bbox[3],raw.bbox[2]]:null;
    ensure(!bbox||bbox.length===4&&bbox.every(Number.isFinite)&&bbox[0]<=bbox[2]&&bbox[1]<=bbox[3],'Invalid PBF header bounds.');
    return {timestamp:at?at.toISOString():null,sequence:integer(raw.sequence)?raw.sequence:null,bbox,writer:raw.writer??null};
}

async function scan(reader,pass,fn,progress,headerSink){
    let offset=0,blocks=0,header=null;
    const exact=async len=>{ensure(integer(len)&&len>=0&&offset+len<=reader.size,'Unexpected end of OSM PBF.');const bytes=await reader.read(offset,len);ensure(bytes.length===len,'Incomplete file read.');offset+=len;return bytes;};
    while(offset<reader.size){
        const prefix=await exact(4);
        const length=new DataView(prefix.buffer,prefix.byteOffset,prefix.byteLength).getUint32(0);
        ensure(length>0&&length<=MAX_HEADER,'Invalid OSM PBF blob header length.');
        const h=parse(await exact(length),(t,o,p)=>{if(t===1)o.type=p.readString();if(t===3)o.size=p.readVarint();},{});
        ensure(integer(h.size)&&h.size>0&&h.size<=MAX_BLOCK,'Invalid OSM PBF block size.');
        const blob=await exact(h.size);
        if(!header)ensure(h.type==='OSMHeader','Missing OSM header (this may be a vector tile, not an OSM extract).');
        if(h.type==='OSMHeader'||h.type==='OSMData'){
            if(h.type==='OSMHeader')ensure(!header,'Repeated OSM header.');
            const pieces=parse(blob,(t,o,p)=>{if(t===1)o.raw=p.readBytes();if(t===2)o.size=p.readVarint();if(t===3)o.zlib=p.readBytes();if([4,5,6,7].includes(t))o.other=true;},{});
            ensure(!pieces.other&&!!pieces.raw!==!!pieces.zlib,'Unsupported or ambiguous PBF blob compression.');
            ensure(!pieces.zlib||integer(pieces.size)&&pieces.size>0&&pieces.size<=MAX_BLOCK,'Invalid decompressed PBF size.');
            const bytes=pieces.raw??await reader.inflate(pieces.zlib,pieces.size);
            ensure(bytes.length<=MAX_BLOCK&&(!pieces.size||bytes.length===pieces.size),'OSM PBF decompression size mismatch.');
            if(h.type==='OSMHeader'){header=parseHeader(bytes);headerSink?.(header);}
            else fn(bytes);
        }
        if((++blocks&15)===0)progress?.({pass,percent:offset/reader.size});
    }
    ensure(header,'No OSM header found.');
    progress?.({pass,percent:1});
}
// No contributor usernames, notes or private contact fields are needed to
// rebuild the pedestrian layer. The factual OSM geometry and original
// mapping IDs are retained, including way-node and relation membership.
function publicTag(key){
    return !/^(?:contact:|phone$|mobile$|fax$|email$|note(?::|$)|fixme(?::|$)|description:private|addr:flats$)/i.test(key);
}
function tagObject(keys,values,table){
    ensure(keys.length===values.length,'Invalid OSM tag index lengths.');
    const result=Object.create(null);
    for(let i=0;i<keys.length;i++){
        const k=table[keys[i]],v=table[values[i]];
        ensure(typeof k==='string'&&k.length>0&&typeof v==='string','Invalid OSM string-table index.');
        if(publicTag(k))result[k]=v;
    }
    return result;
}
function hasTags(t){return Object.keys(t).length>0;}
function deltas(a){
    let last=0;return a.map(d=>{last+=d;ensure(idOK(last),'Invalid original OSM reference.');return last;});
}
function block(bytes,mode,onNode,onWay,onRelation){
    const b=parse(bytes,(t,o,p)=>{
        if(t===1)o.table=parse(p.readBytes(),(k,s,q)=>{if(k===1)s.push(q.readString());},[]);
        if(t===2)o.groups.push(p.readBytes());
        if(t===17)o.gran=p.readVarint();
        if(t===19)o.latOffset=p.readVarint(true);
        if(t===20)o.lonOffset=p.readVarint(true);
    },{table:null,groups:[],gran:100,latOffset:0,lonOffset:0});
    ensure(b.table?.[0]===''&&integer(b.gran)&&b.gran>0&&integer(b.latOffset)&&integer(b.lonOffset),'Invalid OSM primitive block.');
    const position=(id,lat,lon)=>{
        const point={lat:(b.latOffset+b.gran*lat)/1e9,lon:(b.lonOffset+b.gran*lon)/1e9};
        ensure(idOK(id)&&coordOK(point.lat,point.lon),'Invalid OSM node identity or coordinate.');
        return point;
    };
    const simpleNode=bytes=>{
        const n=parse(bytes,(t,o,p)=>{
            if(t===1)o.id=p.readSVarint();
            if(t===2)append(o.keys,p);
            if(t===3)append(o.vals,p);
            if(t===8)o.lat=p.readSVarint();
            if(t===9)o.lon=p.readSVarint();
        },{keys:[],vals:[]});
        onNode(n.id,position(n.id,n.lat,n.lon),()=>tagObject(n.keys,n.vals,b.table));
    };
    const dense=bytes=>{
        const n=parse(bytes,(t,o,p)=>{
            if(t===1)append(o.ids,p,true);
            if(t===8)append(o.lats,p,true);
            if(t===9)append(o.lons,p,true);
            if(t===10)append(o.tags,p);
        },{ids:[],lats:[],lons:[],tags:[]});
        ensure(n.ids.length===n.lats.length&&n.ids.length===n.lons.length,'Invalid dense OSM coordinate array.');
        let id=0,lat=0,lon=0,k=0;
        for(let i=0;i<n.ids.length;i++){
            id+=n.ids[i];lat+=n.lats[i];lon+=n.lons[i];
            const start=k;
            if(n.tags.length){
                while(k<n.tags.length&&n.tags[k]!==0)k+=2;
                ensure(k<n.tags.length&&n.tags[k]===0,'Malformed dense OSM tag list.');
            }
            onNode(id,position(id,lat,lon),()=>{const keys=[],vals=[];for(let j=start;j<k;j+=2){keys.push(n.tags[j]);vals.push(n.tags[j+1]);}return tagObject(keys,vals,b.table);});
            if(n.tags.length)k++;
        }
        ensure(k===n.tags.length,'Extra dense OSM tag data.');
    };
    const readWay=bytes=>{
        const w=parse(bytes,(t,o,p)=>{
            if(t===1)o.id=p.readVarint();
            if(t===2)append(o.keys,p);
            if(t===3)append(o.vals,p);
            if(t===8)append(o.refs,p,true);
        },{keys:[],vals:[],refs:[]});
        ensure(idOK(w.id),'Invalid OSM way ID.');
        onWay(w.id,deltas(w.refs),()=>tagObject(w.keys,w.vals,b.table));
    };
    const readRelation=bytes=>{
        const r=parse(bytes,(t,o,p)=>{
            if(t===1)o.id=p.readVarint();
            if(t===2)append(o.keys,p);
            if(t===3)append(o.vals,p);
            if(t===8)append(o.roles,p);
            if(t===9)append(o.refs,p,true);
            if(t===10)append(o.types,p);
        },{keys:[],vals:[],refs:[],roles:[],types:[]});
        ensure(idOK(r.id)&&r.refs.length===r.roles.length&&r.refs.length===r.types.length,'Invalid OSM relation membership.');
        const tags=tagObject(r.keys,r.vals,b.table);
        // Keep complete relevant polygons and station groupings. National
        // borders and intercity bus routes are not required for these pilots.
        if(tags.type!=='multipolygon'&&!(tags.type==='boundary'&&r.id===2939672)&&tags.public_transport!=='stop_area')return;
        const refs=deltas(r.refs),members=refs.map((ref,i)=>{
            const type=['node','way','relation'][r.types[i]],role=b.table[r.roles[i]];
            ensure(type&&typeof role==='string','Invalid OSM member role.');
            return {type,ref,role};
        });
        onRelation({type:'relation',id:r.id,tags,members});
    };
    for(const g of b.groups)parse(g,(t,_o,p)=>{
        if(mode==='nodes'&&t===1)simpleNode(p.readBytes());
        if(mode==='nodes'&&t===2)dense(p.readBytes());
        if(mode==='ways'&&t===3)readWay(p.readBytes());
        if(mode==='ways'&&t===4&&onRelation)readRelation(p.readBytes());
    },{});
}

/** Clip complete real ways, retain public tagged nodes and the original
 * member geometry. Memory is proportional to the pilot, not the country. */
export async function clipOSMPbf(reader,regions=STUDY_REGIONS,{progress,sourceName='',sourceDate,sourceSha256,clipId}={}){
    ensure(validRegions(regions),'Choose valid study regions.');
    ensure(integer(reader.size)&&reader.size>0,'Choose a non-empty OSM PBF file.');
    let header;
    const areas=regions.map(r=>({...r,bounds:[r.bounds[0]-MARGIN,r.bounds[1]-MARGIN,r.bounds[2]+MARGIN,r.bounds[3]+MARGIN]}));
    const inside=p=>areas.some(({bounds:[s,w,n,e]})=>p.lat>=s&&p.lat<=n&&p.lon>=w&&p.lon<=e);
    const local=new Map(),tagged=new Map(),ways=new Map(),relations=[];
    await scan(reader,'nodes',bytes=>block(bytes,'nodes',(id,p,getTags)=>{
        if(!inside(p))return;
        ensure(!local.has(id),'Duplicate local node ID (historical or corrupt extract).');
        local.set(id,p);const tags=getTags();if(hasTags(tags))tagged.set(id,{type:'node',id,...p,tags});
    }),progress,h=>{header=h;});
    ensure(local.size>0,'No source nodes were found in the chosen walking areas.');
    if(header.bbox){const [s,w,n,e]=header.bbox;
        ensure(regions.every(r=>r.bounds[0]>=s-.003&&r.bounds[1]>=w-.003&&r.bounds[2]<=n+.003&&r.bounds[3]<=e+.003),
            'The PBF bounds do not cover all selected areas. Choose only the areas contained in this extract.');
    }
    const date=header.timestamp??sourceDate;
    ensure(date&&Number.isFinite(Date.parse(date)),'The PBF has no replication time. Enter the actual source date from the provider.');
    if(header.timestamp&&sourceDate)ensure(header.timestamp.slice(0,10)===new Date(sourceDate).toISOString().slice(0,10),'The supplied date disagrees with the PBF header.');
    await scan(reader,'ways',bytes=>block(bytes,'ways',null,(id,nodes,getTags)=>{
        if(!nodes.some(n=>local.has(n)))return;
        ensure(!ways.has(id),'Duplicate local way ID.');
        ways.set(id,{type:'way',id,nodes,tags:getTags()});
    },r=>relations.push(r)),progress);
    // Only polygons/station groups actually touching the clip. A relation
    // which needs more members is completed by ID in a separate pass.
    const relevant=new Map(relations.filter(r=>r.id===2939672&&regions.some(r=>r.id==='kuala-lumpur')||
        r.members.some(m=>m.type==='node'?local.has(m.ref):m.type==='way'&&ways.has(m.ref))).map(r=>[r.id,r]));
    // Nested relations are not expanded by geometry approximation. Preserve
    // their membership when locally available; missing child relations are
    // counted and not rendered as complete polygon geometry.
    const missingWays=new Set();
    for(const r of relevant.values())for(const m of r.members)if(m.type==='way'&&!ways.has(m.ref))missingWays.add(m.ref);
    if(missingWays.size)await scan(reader,'members',bytes=>block(bytes,'ways',null,(id,nodes,getTags)=>{
        if(missingWays.has(id)){ways.set(id,{type:'way',id,nodes,tags:getTags()});missingWays.delete(id);}
    }),progress);
    const wanted=new Set();
    for(const w of ways.values())for(const id of w.nodes)if(!local.has(id))wanted.add(id);
    for(const r of relevant.values())for(const m of r.members)if(m.type==='node'&&!local.has(m.ref))wanted.add(m.ref);
    if(wanted.size)await scan(reader,'geometry',bytes=>block(bytes,'nodes',(id,p,getTags)=>{
        if(wanted.delete(id)){local.set(id,p);const tags=getTags();if(hasTags(tags))tagged.set(id,{type:'node',id,...p,tags});}
    }),progress);
    const completeWays=new Map(),wayGeometry=new Map();let incompleteWays=0;
    for(const w of ways.values()){
        if(w.nodes.length<2||!w.nodes.every(n=>local.has(n))){incompleteWays++;continue;}
        const geometry=w.nodes.map(n=>local.get(n));wayGeometry.set(w.id,geometry);
        // Untagged members of multipolygons still need original identities.
        completeWays.set(w.id,{...w,geometry});
    }
    let omittedRelations=0;
    const completedRelations=[];
    for(const r of relevant.values()){
        // Geometry is permitted only for wholly present actual members.
        if(r.members.some(m=>m.type==='way'?!completeWays.has(m.ref):m.type==='node'?!local.has(m.ref):true)){omittedRelations++;continue;}
        const members=r.members.map(m=>m.type==='way'?{...m,geometry:wayGeometry.get(m.ref)}:{...m,...local.get(m.ref)});
        completedRelations.push({...r,members});
    }
    const elements=[...tagged.values(),...completeWays.values(),...completedRelations].sort((a,b)=>({node:0,way:1,relation:2}[a.type]-({node:0,way:1,relation:2}[b.type])||a.id-b.id));
    const perRegion=regions.map(r=>({id:r.id,bounds:r.bounds,nodes:[...local.values()].filter(p=>p.lat>=r.bounds[0]&&p.lat<=r.bounds[2]&&p.lon>=r.bounds[1]&&p.lon<=r.bounds[3]).length}));
    ensure(perRegion.every(r=>r.nodes>0),'The extract is missing a requested pilot area.');
    return {version:0.6,generator:'TownshipGo OSM PBF clipper 1',osm3s:{timestamp_osm_base:new Date(date).toISOString(),copyright:'© OpenStreetMap contributors, ODbL 1.0'},
        townshipgo_clip:{version:CLIP_VERSION,clip_id:clipId??'local',source_name:sourceName,source_bytes:reader.size,source_sha256:sourceSha256??null,
            header,regions:perRegion,counts:{nodes:tagged.size,ways:completeWays.size,relations:completedRelations.length,incomplete_ways:incompleteWays,omitted_relations:omittedRelations,missing_member_ways:missingWays.size,missing_nodes:wanted.size}},
        elements};
}
