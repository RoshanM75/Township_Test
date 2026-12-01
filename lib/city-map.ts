import type { DetailFeature } from './map-detail.ts';
import { intersects,type GeoBounds } from './spatial-grid.ts';
import { KL_CITY_BOUNDS } from './kl-boundary.ts';
import { fetchPublicJSON } from './public-json.ts';
import {residentText,type ResidentLanguage} from './resident-language.ts';

interface Tile {id:string;file:string;bounds:GeoBounds;features:number;bytes:number;transfer_bytes:number;counts:{paths:number;buildings:number;trees:number}}
interface Manifest {version:1;revision:string;bounds:GeoBounds;detail_min_zoom:number;max_detail_tiles:number;overview:{file:string};tiles:Tile[]}
interface IndexedFeature extends DetailFeature {id?:number}
interface Collection {type:'FeatureCollection';features:IndexedFeature[]}
export interface CityMapView {key:string;features:IndexedFeature[];detailed:boolean;tiles:number;hasBuildings:boolean;hasPaths:boolean;}
export const cityTileBase=(url:string)=>url.replace(/kuala-lumpur\.geojson$/,'kuala-lumpur-tiles/');
const manifestCache=new Map<string,Promise<Manifest>>();
const tileCache=new Map<string,Promise<Collection>>();
const LIMIT=28;
function cached<T>(cache:Map<string,Promise<T>>,key:string,load:()=>Promise<T>,limit:number){
    let value=cache.get(key);if(value){cache.delete(key);cache.set(key,value);return value;}
    value=load().catch(e=>{cache.delete(key);throw e;});cache.set(key,value);if(cache.size>limit)cache.delete(cache.keys().next().value!);return value;
}
function collection(base:string,file:string,revision:string){
    if(!/^(?:overview|\d+-\d+)\.json$/.test(file))throw Error('Invalid local tile name.');
    const url=base+file;
    // The manifest fingerprints the entire dataset; avoid mixing a renderer's
    // tiles across builds, and discard old LRU entries as the walker pans.
    return cached(tileCache,url+'@'+revision,()=>fetchPublicJSON<Collection>(url+'?v='+encodeURIComponent(revision),{signal:AbortSignal.timeout(20000)},true).then(value=>{if(value.type!=='FeatureCollection'||!Array.isArray(value.features))throw Error('Map tile unavailable.');return value;}),LIMIT);
}
export function chooseCityMapTiles(manifest:Manifest,view:GeoBounds,zoom:number){
    const tiles=manifest.tiles.filter(t=>intersects(t.bounds,view));
    return zoom>=manifest.detail_min_zoom&&tiles.length>0&&tiles.length<=manifest.max_detail_tiles?tiles:[];
}
export async function loadCityMapView(base:string,bounds:GeoBounds,zoom:number):Promise<CityMapView>{
    const manifest=await cached(manifestCache,base,()=>fetchPublicJSON<Manifest>(base+'manifest.json',{signal:AbortSignal.timeout(12000)}).then(m=>{
        if(m.version!==1||!Array.isArray(m.tiles)||!m.revision)throw Error('City map catalogue unavailable.');return m;
    }),2);
    const tiles=chooseCityMapTiles(manifest,bounds,zoom);
    const loaded=tiles.length?await Promise.all(tiles.map(t=>collection(base,t.file,manifest.revision))):[await collection(base,manifest.overview.file,manifest.revision)];
    const features=[...new Map(loaded.flatMap(c=>c.features).map(f=>[f.id??JSON.stringify(f.geometry),f])).values()];
    return {key:manifest.revision+':'+(tiles.map(t=>t.id).join(',')||'overview'),features,detailed:tiles.length>0,tiles:tiles.length,hasBuildings:tiles.some(t=>t.counts.buildings>0),hasPaths:tiles.some(t=>t.counts.paths>0)};
}
export function cityViewportStatus(view:CityMapView|undefined,failed:boolean,language:ResidentLanguage='en'){
    if(failed)return residentText(language,'Some map details are unavailable. Try zooming in or reconnecting.');
    if(!view)return residentText(language,'Loading city map…');
    if(!view.detailed)return residentText(language,'Zoom in for detailed paths and 3D buildings.');
    if(!view.hasPaths)return residentText(language,'No mapped pedestrian paths in this view.');
    if(!view.hasBuildings)return residentText(language,'Building footprints are incomplete in this neighbourhood.');
    return '';
}
export const cityMapBounds=KL_CITY_BOUNDS;
