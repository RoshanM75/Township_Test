import type { Graph } from './routing.ts';
import type { WalkingData } from './walking.ts';
import { pointAt } from './walking-geometry.ts';

export function resolveAuditTarget(params: Pick<URLSearchParams, 'get'>, graph: Graph, data: WalkingData) {
    const edgeId = params.get('auditEdge'), assetId = params.get('auditAsset'), dataset = params.get('auditDataset');
    if ((!edgeId && !assetId) || (edgeId && assetId) || (dataset && data.dataset_id !== dataset)) return null;
    if (assetId) {
        const asset = data.assets.find(item => item.id === assetId && item.source !== 'gtfs');
        return asset ? {asset, edge: null, point: [asset.lat, asset.lng] as [number, number]} : null;
    }
    if (!edgeId || !/^[1-9]\d*$/.test(edgeId) || !Number.isSafeInteger(Number(edgeId))) return null;
    const edge = graph.edges.get(Number(edgeId));
    if (!edge || !edge.geometry.length) return null;
    const [lng, lat] = pointAt(edge.geometry, .5);
    return {asset: null, edge, point: [lat, lng] as [number, number]};
}
