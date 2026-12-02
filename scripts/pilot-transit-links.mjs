import { metres, projectPoint } from '../lib/walking-geometry.ts';
import { SpatialGrid, geometryBounds, padBounds } from '../lib/spatial-grid.ts';

function normal(value) {
    return String(value ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function connectTransitStops(stops, assets, edges) {
    const accessPoints = new Set(assets.filter(a => a.kind === 'entrance' && a.edge_id !== null).map(a => a.parent_id));
    const mappedStations = assets.filter(a => a.kind === 'transit' && accessPoints.has(a.id));
    // Full city PBFs can contain many more segments. Index the same
    // eligible ground geometry instead of scanning it for every bus stop.
    const padding=.00012,ground=new SpatialGrid(.0025),stationCodes=new Map();
    for(const edge of edges)if(!edge.has_steps&&!['corridor','steps'].includes(edge.kind)&&
        ['', '0'].includes(edge.layer??'')&&['','0'].includes(edge.level??'')&&(!edge.bridge||edge.bridge==='no')&&(!edge.tunnel||edge.tunnel==='no'))
        ground.add(edge,padBounds(geometryBounds(edge.geometry),padding));
    for(const a of mappedStations)for(const ref of new Set(String(a.properties.station_ref??'').split(';').map(normal).filter(Boolean))){
        const list=stationCodes.get(ref)??[];list.push(a);stationCodes.set(ref,list);
    }
    return stops.map(stop => {
        const { walking_asset_id: oldLink, approach: oldApproach, ...place } = stop;
        // Recompute links when a walking snapshot or its entrance associations change.
        void oldLink; void oldApproach;
        const code = normal(stop.code || stop.id.split(':').at(-1));
        const point = [stop.lng, stop.lat];
        const exact = (stationCodes.get(code)??[]).filter(a=>metres([a.lng,a.lat],point)<300);
        if (exact.length === 1) return { ...place, walking_asset_id: exact[0].id };
        if (['rapid-rail-kl'].includes(stop.agency) || stop.location_type !== '0') return place;
        let closest;
        for (const edge of ground.query([stop.lat,stop.lng,stop.lat,stop.lng])) {
            const projection = projectPoint(edge.geometry, point);
            if (projection.distance <= 8 && (!closest || projection.distance < closest.distance)) {
                closest = { ...projection, edge: edge.id };
            }
        }
        return closest ? { ...place, approach: { lat: closest.point[1], lng: closest.point[0],
            edge_id: closest.edge, fraction: closest.fraction, distance_m: closest.distance } } : place;
    });
}
