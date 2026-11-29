export type MapTheme='classic'|'dark'|'enhanced';
export const MAP_THEMES=['classic','dark','enhanced'] as const;
export function normaliseMapTheme(value:unknown):MapTheme{return value==='dark'||value==='enhanced'?value:'classic';}

// Recolour only the cartographic palette. These are presentation choices,
// not sunlight, actual street lighting, route reliability or safety scores.
const dark:Record<string,string>={
    '#f2eee4':'#17282f','#f9f8f3':'#17282f','#e9e4dc':'#26373c','#e9e5ed':'#303b50','#eee5dd':'#394047','#eadfcf':'#483d36',
    '#ccdfc4':'#274a3e','#b7d1ac':'#234838','#dfebd2':'#2f5041','#c6dbbd':'#36584b','#a8d0de':'#184d65','#7fb2c4':'#387a91',
    '#e7ddca':'#42464b','#e0e2df':'#363f45','#dedbd3':'#454c50','#a5967e':'#617b76','#d4c9bd':'#566570','#bbb1a8':'#81919a','#c4d0d5':'#566e81','#d6c2b0':'#785e57','#e4d8c9':'#645e63','#d9d5cd':'#4d5d66','#abc7bd':'#47877e',
    '#fffefa':'#394b56','#f4f2ed':'#d2dde1','#d0c7b9':'#283943','#f2cd8d':'#a78a59','#f9dda6':'#927e60','#cca974':'#674f37','#737c88':'#98aab7',
    '#8d7f6c':'#bac8c3','#527c74':'#83d3b8','#776d88':'#cab4ef','#8d7962':'#e2c18e','#96969e':'#a8abbf','#a29e92':'#7f9197',
    '#48443f':'#e3eceb','#275f79':'#9dddff','#4e4356':'#f2e6f0','#875368':'#f7b9d2','#865d31':'#f2d1a2','#7d5148':'#edc1ae',
    '#6da998':'#60b4a1','#798d99':'#9ab8cf','#796792':'#b4a5db','#8e729e':'#c5b4df','#558c9f':'#70caea','#b48a28':'#e4bc68','#c18b53':'#e5ae77','#42667e':'#93bbd4','#87644a':'#c1a57f','#487a68':'#7dcbb0','#739d70':'#5e9b69','#398d7a':'#68bfa9','#657cb1':'#9cb9ee','#4c91b9':'#7ac5eb','#8d6c4d':'#d1b589',
    '#d0e0e8':'#9db6c7','#a7b9c5':'#7e99ad','#e4d1ad':'#e0c392','#b8cbd0':'#94b7c3','#9fb9bf':'#7598a4','#cfb992':'#c7a677','#d8deda':'#b8ccd2','#b9c0b7':'#809c98','#b7c5bd':'#8eafa1',
    '#60554b':'#ecded0','#416447':'#9fc5aa','#38687e':'#a6d9ee','#887863':'#b7bca6','#766b5c':'#b7bca6','#aac5a4':'#527461','#ccc5b7':'#657780',
    '#d9e8e0':'#234d49','#819f93':'#71a79b','#86a982':'#82b88a','#769770':'#46784f','#bac1b1':'#506e61','#3f4a64':'#08141e','#8c8073':'#192b32','#fff9e9':'#728b81','#998b77':'#5d766c',
};
const enhanced:Record<string,string>={
    '#f2eee4':'#f4eee2','#e9e4dc':'#eae6df','#e9e5ed':'#e4ebed','#ccc5b7':'#beb2a1','#ccdfc4':'#c5dfc3','#b7d1ac':'#b0cfae','#dfebd2':'#d9ecd3','#a8d0de':'#9dcddd','#7fb2c4':'#609fae',
    '#d4c9bd':'#c2b09d','#bbb1a8':'#a69583','#c4d0d5':'#a7c6cf','#d6c2b0':'#cfaa8b','#e4d8c9':'#ddcab2','#d9d5cd':'#d5d2c9','#abc7bd':'#86b9ac','#f2cd8d':'#efbf74','#f9dda6':'#f5d6a0',
    '#6da998':'#4f9b86','#798d99':'#547f93','#527c74':'#306d64','#8d7f6c':'#786957','#48443f':'#352d2b','#4e4356':'#443546','#a5967e':'#8f7d62',
};
export function themeColour(colour:string,theme:MapTheme){return (theme==='dark'?dark:theme==='enhanced'?enhanced:{})[colour]??colour;}
export function mapHalo(theme:MapTheme){return theme==='dark'?'#17282f':'#fffefa';}
export function contrastLabel(theme:MapTheme){return theme==='dark'?'#ffffff':'#171717';}
export function themePaintValue<T>(value:T,theme:MapTheme):T{
    if(typeof value==='string')return themeColour(value,theme) as T;
    if(Array.isArray(value))return value.map(v=>themePaintValue(v,theme)) as T;
    return value;
}
export function themeLight(theme:MapTheme){
    if(theme==='dark')return {anchor:'map' as const,color:'#d9e9ff',intensity:.6,position:[1.4,220,52] as [number,number,number]};
    if(theme==='enhanced')return {anchor:'map' as const,color:'#fff3d6',intensity:.83,position:[1.5,230,54] as [number,number,number]};
    return {anchor:'map' as const,color:'#fffaf3',intensity:.47,position:[1.4,220,50] as [number,number,number]};
}
