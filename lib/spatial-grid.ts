/** Bounded geographic index for local WGS84 extents. Retains objects in every
 * intersected cell; querying a cell never invents graph connections. */
export type GeoBounds=[south:number,west:number,north:number,east:number];
export function intersects(a:GeoBounds,b:GeoBounds){return a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];}
export function geometryBounds(line:readonly [number,number][]):GeoBounds {
    let s=Infinity,w=Infinity,n=-Infinity,e=-Infinity;
    for(const [x,y] of line){s=Math.min(s,y);w=Math.min(w,x);n=Math.max(n,y);e=Math.max(e,x);}
    return [s,w,n,e];
}
export function padBounds(b:GeoBounds,pad:number):GeoBounds{return [b[0]-pad,b[1]-pad,b[2]+pad,b[3]+pad];}
export class SpatialGrid<T>{
    private cells=new Map<string,Array<{value:T;bounds:GeoBounds}>>();
    readonly step:number;
    constructor(step=.01){this.step=step;}
    private keys([s,w,n,e]:GeoBounds){
        const keys:string[]=[];
        if(![s,w,n,e].every(Number.isFinite)||n<s||e<w)return keys;
        for(let y=Math.floor(s/this.step);y<=Math.floor(n/this.step);y++)for(let x=Math.floor(w/this.step);x<=Math.floor(e/this.step);x++)keys.push(`${y}:${x}`);
        return keys;
    }
    add(value:T,bounds:GeoBounds){const item={value,bounds};for(const key of this.keys(bounds)){let cell=this.cells.get(key);if(!cell)this.cells.set(key,cell=[]);cell.push(item);}}
    query(bounds:GeoBounds):T[]{const matches=new Set<T>();for(const key of this.keys(bounds))for(const item of this.cells.get(key)??[])if(intersects(item.bounds,bounds))matches.add(item.value);return [...matches];}
}
