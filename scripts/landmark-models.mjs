import { offsetMetres } from '../lib/pedestrian-geometry.ts';

// A small orientation layer derived only from named OSM sources already in
// the pilot. Decorative massing is never passed to the solar/routing model.
const petronasRefs=new Set([137331252,137331253,137331258,137331259,137331260,137331261,137331262,137331263,137331264,137396348,137396351,137396367,137396371,137396372,137396373,137396374,137396379,137396381].map(id=>`way/${id}`));
const model=(id,name,geometry,base,height,sourceRef,options={})=>({type:'Feature',geometry,properties:{kind:'landmark-model',landmarkId:id,name,mapName:name,base,height,visualOnly:true,
    source:'OpenStreetMap',sourceRef,dimensionSource:'Simplified orientation massing',...options}});
function scaleRing(ring,factor){
    const point=ring.slice(0,-1).reduce((sum,p)=>[sum[0]+p[0],sum[1]+p[1]],[0,0]).map(n=>n/(ring.length-1));
    return ring.map(p=>[point[0]+(p[0]-point[0])*factor,point[1]+(p[1]-point[1])*factor]);
}
function regularPolygon(centre,radius){const ring=Array.from({length:12},(_,i)=>offsetMetres(centre,radius*Math.cos(i*Math.PI/6),radius*Math.sin(i*Math.PI/6)));ring.push(ring[0]);return {type:'Polygon',coordinates:[ring]};}
export function buildLandmarkModels(area,elements,features){
    const models=[];
    if(area==='pasar-seni'||area==='kuala-lumpur'){
        const tower=features.find(f=>f.properties.kind==='building'&&f.properties.osmRef==='way/645604854'&&f.properties.heightSource==='height');
        if(tower?.geometry.type==='Polygon'&&tower.properties.height>300){
            const {height:h,base=0,osmRef,sourceDate}=tower.properties;const ring=tower.geometry.coordinates[0];
            if(ring.length>=4){
                // Merdeka 118: use its actual footprint and recorded overall
                // height. Tier proportions are deliberately schematic rather
                // than an inferred engineering model of the tower.
                tower.properties.landmarkReplacement='merdeka-118';
                const tiers=[[1,base,h*.66,'body'],[.76,h*.66,h*.79,'upper'],[.42,h*.79,h*.86,'crown'],[.045,h*.86,h,'spire']];
                for(const [scale,bottom,top,tier] of tiers)models.push(model('merdeka-118','Merdeka 118',{type:'Polygon',coordinates:[scaleRing(ring,scale)]},bottom,top,osmRef,{sourceDate,landmarkTier:tier,heightSource:'height'}));
            }
        }
        // Exact mapped parts retain their own heights and base. Use an
        // orientation-only duplicate with a distinct material, suppressing
        // the matching ordinary volume only while the model is enabled.
        for(const f of features){const p=f.properties;if(p.kind!=='building'||!p.part||p.heightSource!=='height'||!petronasRefs.has(p.osmRef)||p.volume===false)continue;
            p.landmarkReplacement='petronas';models.push(model('petronas','Petronas Twin Towers',f.geometry,p.base,p.height,p.osmRef,{sourceDate:p.sourceDate,landmarkTier:p.height>400?'crown':'body',heightSource:'height'}));}
        const kl=elements.find(e=>e.type==='node'&&e.id===5839389988&&e.tags?.man_made==='tower');const height=Number(kl?.tags?.height);
        if(kl&&Number.isFinite(kl.lon)&&Number.isFinite(kl.lat)&&height>=300&&height<=500){
            // The mapped tower point records the actual overall height, but
            // not its shaft/observation-deck dimensions. These simple tiers
            // are for visual orientation ONLY and cast no modelled shadows.
            const centre=[kl.lon,kl.lat],ref=`node/${kl.id}`;
            for(const [radius,base,top,tier] of [[11,0,height*.63,'body'],[24,height*.63,height*.72,'crown'],[14,height*.72,height*.76,'upper'],[3,height*.76,height,'spire']])
                models.push(model('kl-tower','Kuala Lumpur Tower',regularPolygon(centre,radius),base,top,ref,{sourceDate:kl.sourceDate,landmarkTier:tier,heightSource:'height'}));
        }
    }
    // Low-rise campus orientation is more useful than adding distant
    // skyscrapers. This uses exact mapped footprint and floor-count estimate.
    if(area==='um-campus'||area==='kuala-lumpur'){
        const hall=features.find(f=>f.properties.kind==='building'&&f.properties.osmRef==='way/278144675'&&f.properties.heightSource!=='approximate');
        if(hall&&hall.properties.volume!==false){const p=hall.properties;p.landmarkReplacement='um-hall';models.push(model('um-hall','Dewan Tunku Canselor',hall.geometry,p.base,p.height,p.osmRef,{sourceDate:p.sourceDate,landmarkTier:'body',heightSource:p.heightSource}));}
    }
    return models;
}
