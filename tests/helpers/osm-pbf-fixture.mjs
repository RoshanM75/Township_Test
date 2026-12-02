// A small standards-conforming OSM PBF writer for offline automated tests.
// It encodes only synthetic fixtures (not a production data source).
import Pbf from 'pbf';
import {deflateSync} from 'node:zlib';

const delta=values=>values.map((v,i)=>v-(i?values[i-1]:0));
function message(write){const p=new Pbf();write(p);return p.finish();}
const record=(type,bytes,useCompression=true)=>{
    const blob=message(p=>{if(useCompression){p.writeVarintField(2,bytes.length);p.writeBytesField(3,deflateSync(bytes));}else p.writeBytesField(1,bytes);});
    const header=message(p=>{p.writeStringField(1,type);p.writeVarintField(3,blob.length);});
    const size=Buffer.alloc(4);size.writeUInt32BE(header.length);return Buffer.concat([size,header,blob]);
};
export function createTestPbf(elements,{timestamp='2026-12-01T20:21:00Z',dense=true,compressed=true,headerBounds,required=[]}={}){
    const nodes=new Map(elements.filter(e=>e.type==='node').map(n=>[n.id,n]));
    for(const w of elements.filter(e=>e.type==='way'))for(const [i,id] of w.nodes.entries()){
        const coord=w.geometry[i];if(!nodes.has(id))nodes.set(id,{type:'node',id,...coord,tags:{}});
    }
    const allNodes=[...nodes.values()].sort((a,b)=>a.id-b.id),ways=elements.filter(e=>e.type==='way'),relations=elements.filter(e=>e.type==='relation');
    const head=message(p=>{
        p.writeStringField(4,'OsmSchema-V0.6');if(dense)p.writeStringField(4,'DenseNodes');
        for(const f of required)p.writeStringField(4,f);
        if(timestamp)p.writeVarintField(32,Date.parse(timestamp)/1000);
        p.writeVarintField(33,12345);p.writeStringField(16,'Synthetic TownshipGo PBF fixture');
        if(headerBounds){const [s,w,n,e]=headerBounds;p.writeBytesField(1,message(q=>{for(const [tag,v] of [[1,w],[2,e],[3,n],[4,s]])q.writeSVarintField(tag,Math.round(v*1e9));}));}
    });
    // Deliberate multiple blocks allow tests to exercise separate passes and
    // nodes in later blocks. String tables are scoped to each primitive block.
    const blocks=[record('OSMHeader',head,compressed)];
    const encode=(list,type)=>{
        const dict=[''],indexes=new Map([['',0]]),string=v=>{if(!indexes.has(v)){indexes.set(v,dict.length);dict.push(v);}return indexes.get(v);};
        const tags=t=>{const keys=[],values=[];for(const [k,v] of Object.entries(t??{})){keys.push(string(k));values.push(string(v));}return {keys,values};};
        const coord=v=>Math.round(v*1e7);
        const group=message(p=>{
            if(type==='node'&&dense){
                p.writeBytesField(2,message(q=>{
                    q.writePackedSVarint(1,delta(list.map(e=>e.id)));
                    q.writePackedSVarint(8,delta(list.map(e=>coord(e.lat))));
                    q.writePackedSVarint(9,delta(list.map(e=>coord(e.lon))));
                    const tagged=list.flatMap(e=>{const t=tags(e.tags);return [...t.keys.flatMap((k,i)=>[k,t.values[i]]),0];});q.writePackedVarint(10,tagged);
                }));
            }else for(const e of list){
                p.writeBytesField(({node:1,way:3,relation:4})[type],message(q=>{
                    if(type==='node')q.writeSVarintField(1,e.id);else q.writeVarintField(1,e.id);
                    const t=tags(e.tags);q.writePackedVarint(2,t.keys);q.writePackedVarint(3,t.values);
                    if(type==='node'){q.writeSVarintField(8,coord(e.lat));q.writeSVarintField(9,coord(e.lon));}
                    if(type==='way')q.writePackedSVarint(8,delta(e.nodes));
                    if(type==='relation'){
                        q.writePackedVarint(8,e.members.map(m=>string(m.role??'')));q.writePackedSVarint(9,delta(e.members.map(m=>m.ref)));
                        q.writePackedVarint(10,e.members.map(m=>({node:0,way:1,relation:2})[m.type]));
                    }
                }));
            }
        });
        const primitive=message(p=>{p.writeBytesField(1,message(q=>{for(const s of dict)q.writeStringField(1,s);}));p.writeBytesField(2,group);});
        blocks.push(record('OSMData',primitive,compressed));
    };
    for(const [list,type] of [[allNodes,'node'],[ways,'way'],[relations,'relation']])for(let i=0;i<list.length;i+=4000)encode(list.slice(i,i+4000),type);
    return Buffer.concat(blocks);
}
