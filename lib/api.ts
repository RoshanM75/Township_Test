import { fetchPublicJSON } from './public-json.ts';
import type { PathNode, PathEdge, HazardReport, HazardKind } from './routing';
import type { ShadeChange, ShadeResult } from './shade-corrections';
import type { MaintenanceDefect } from './types';
import type { Assignment, OperatorActivity, OperatorTarget, CoverageRow, Responsibility } from './operator';
import type { WalkingData } from './walking';
import type { CommunityDraft, CommunityRoute, RoutePoint } from './community-routes';
import { IS_PAGES_PREVIEW, dataPath, sitePath } from './site.ts';
import { enrichWorldEdges, type PedestrianWorld } from './pedestrian-world.ts';
import { weatherUrl, cityWeatherCell, validCityWeatherCell, parseWeather, unavailableWeather, type WalkingWeather } from './comfort.ts';
import { DEFAULT_ORIGIN } from './precinct.ts';
import { PILOTS,type PilotId,type PilotContext } from './pilots.ts';
import { parseWeatherWarnings, unavailableWarnings, warningUrl, type WeatherWarnings } from './weather-warnings.ts';

export interface GraphData {
    nodes: PathNode[];
    edges: PathEdge[];
    source: { name: string; pedestrian_only: boolean; attribution: string; snapshot_at?: string|null;area_id?:PilotId;dataset_id?:string;
        origin?:PilotContext['origin'];featured_ids?:string[] };
}

export interface ReportInput {
    area_id?:PilotId;
    lat: number;
    lng: number;
    kind: HazardKind;
    edge_id?: number;
    asset_id?: string;
    description?: string;
    reported_by_proxy?: boolean;
    observed_at?: string;
    shade_change?: ShadeChange; requested_field?:string;
}

async function request<T>(url: string, options?: RequestInit,area?:PilotId): Promise<T> {
    if (IS_PAGES_PREVIEW && options?.method && options.method !== 'GET') {
        throw new Error('Shared updates are unavailable in the public preview. Nothing was submitted.');
    }
    if(IS_PAGES_PREVIEW&&area==='kuala-lumpur'&&!options?.method&&['/api/graph','/api/walking-data','/api/pilot-context'].includes(url))return fetchPublicJSON<T>(dataPath(url,area),{cache:'no-store',...options},true);
    const response = await fetch(dataPath(url,area), { cache: 'no-store', ...options });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The request failed. Please try again.');
    return data as T;
}

const worldCache = new Map<PilotId, Promise<PedestrianWorld | null>>();

/** The resident map and planner share a large source download. Its lifetime is
 * independent of a single component, so closing one view cannot cancel the other. */
export function loadPedestrianWorld(area: PilotId) {
    const current = worldCache.get(area);
    if (current) return current;
    const city = area === 'kuala-lumpur';
    const pending = fetchPublicJSON<PedestrianWorld>(sitePath(`/map-area/${area}-world.json`),
        { signal: AbortSignal.timeout(city ? 20000 : 5000) }, city).then(world => {
        if (world.version !== 1 || world.area !== area || !world.ways || !world.sources || !world.geometry) {
            throw Error('Invalid pedestrian model');
        }
        return world;
    }).catch(() => {
        if (worldCache.get(area) === pending) worldCache.delete(area);
        return null;
    });
    worldCache.set(area, pending);
    return pending;
}

export async function loadGraph(area?: PilotId, signal?: AbortSignal) {
    const graphRequest = request<GraphData>('/api/graph', { signal }, area);
    const preload = area ? loadPedestrianWorld(area) : null;
    const graph = await graphRequest;
    const graphArea = graph.source.area_id ?? area ?? 'elmina';
    const modelRequest = graphArea === area && preload ? preload : loadPedestrianWorld(graphArea);
    let world = await modelRequest;
    if (world?.datasetId && world.datasetId !== graph.source.dataset_id) {
        // A new release can arrive while this browser is open. Refresh the cached
        // model once before deciding the server and map really are out of sync.
        if (worldCache.get(graphArea) === modelRequest) worldCache.delete(graphArea);
        world = await loadPedestrianWorld(graphArea);
        if (world?.datasetId !== graph.source.dataset_id) {
            throw Error('The map source and route database are different releases. Load the matching graph release before planning.');
        }
    }
    return world ? { ...graph, edges: enrichWorldEdges(graph.edges, world, graph.source.dataset_id) } : graph;
}
export const loadPilotContext = (area:PilotId, signal?:AbortSignal) => request<PilotContext>('/api/pilot-context',{signal},area);
export const loadWalkingData = async (area?:PilotId, key?:string, signal?:AbortSignal) => {
    const privateEvidence=key && !IS_PAGES_PREVIEW;
    const data = await request<WalkingData>(privateEvidence?'/api/walking-data?review=1':'/api/walking-data',{signal, ...(privateEvidence ? {headers:reviewerHeaders(key)} : {})},area);
    // The source is fixed, but the planning clock follows the visit.
    return IS_PAGES_PREVIEW ? { ...data, as_of: new Date().toISOString() } : data;
};
export const createWalkingAsset = (asset: unknown, key: string) => request<{ id: string }>('/api/assets', {
    method: 'POST', headers: reviewerHeaders(key), body: JSON.stringify(asset),
});
export const recordVerification = (record: unknown, key: string) => request<{ id: string }>('/api/verifications', {
    method: 'POST', headers: reviewerHeaders(key), body: JSON.stringify(record),
});
export const loadHazards = (area?:PilotId, signal?:AbortSignal) => request<{ hazards: HazardReport[] }>('/api/hazards',{signal},area);
export const loadReports = (status: 'all' | 'open' = 'open', area?: PilotId, key?: string, signal?: AbortSignal) =>
    request<{ reports: MaintenanceDefect[] }>(`/api/reports?status=${status}${key ? '&operator=1' : ''}`,
        { signal, ...(key ? { headers: reviewerHeaders(key) } : {}) }, area);
export const submitReport = (report: ReportInput) => request<{ hazard: HazardReport; report: MaintenanceDefect }>('/api/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report),
});
const reviewerHeaders = (key: string) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${key}` });
export const requestSurveyCheck = (area:PilotId, key:string, input:ReportInput & { dataset:string }) =>
    request<{report:MaintenanceDefect}>('/api/operator/survey-check',{method:'POST',headers:reviewerHeaders(key),body:JSON.stringify(input)},area);
export const markReportFixed = (id: string, area: PilotId, key: string) => request<{ report: MaintenanceDefect }>(
    `/api/reports/${encodeURIComponent(id)}/fix`, { method: 'POST', headers: reviewerHeaders(key) }, area);
export const checkReport = (id: string, area: PilotId, key: string, input: { team: string; note: string; dismiss?: boolean; shade_result?: ShadeResult }) =>
    request<{ report: MaintenanceDefect }>(`/api/reports/${encodeURIComponent(id)}/check`,
        { method: 'POST', headers: reviewerHeaders(key), body: JSON.stringify(input) }, area);

export const loadCommunityRoutes = (area: PilotId, receipt?: string, chosenId?: string, signal?: AbortSignal) => request<{ routes: CommunityRoute[] }>(
    `/api/community-routes?${new URLSearchParams({ ...(receipt ? { receipt } : {}), ...(chosenId ? { id: chosenId } : {}) })}`, {signal}, area);
export const submitCommunityRoute = (area: PilotId, draft: CommunityDraft) => request<{ route: CommunityRoute }>('/api/community-routes', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...draft, public_ends: true }),
}, area);
export const loadCommunityQueue = (area: PilotId, key: string) =>
    request<{ routes: Array<CommunityRoute & { points: RoutePoint[] }> }>('/api/community-routes?review=1',
        { headers: reviewerHeaders(key) }, area);
export const reviewCommunityRoute = (area: PilotId, id: string, key: string, body: unknown) =>
    request<{ route: CommunityRoute }>(`/api/community-routes/${encodeURIComponent(id)}/review`,
        { method: 'POST', headers: reviewerHeaders(key), body: JSON.stringify(body) }, area);

function weatherDeadline(ms: number, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(ms);
    return signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function loadWeather(area?: PilotId, origin?: [number, number], signal?: AbortSignal): Promise<WalkingWeather> {
    const now = new Date().toISOString();
    try {
        const position=area==='kuala-lumpur'&&origin?(validCityWeatherCell(origin)?origin:cityWeatherCell(origin)):area?PILOTS[area].centre:DEFAULT_ORIGIN;
        const cell=area==='kuala-lumpur'&&origin?`?cell=${position.join(',')}`:'';
        const response = await fetch(IS_PAGES_PREVIEW ? weatherUrl(position) : dataPath('/api/weather'+cell,area), { signal: weatherDeadline(6000, signal) });
        if (!response.ok) throw new Error('Weather unavailable');
        const value = await response.json();
        return IS_PAGES_PREVIEW ? parseWeather(value, now) : value as WalkingWeather;
    } catch { return unavailableWeather(now); }
}

export async function loadWeatherWarnings(area: PilotId, signal?: AbortSignal): Promise<WeatherWarnings> {
    try {
        const response = await fetch(IS_PAGES_PREVIEW ? warningUrl() : dataPath('/api/weather-warnings', area),
            { signal: weatherDeadline(6500, signal) });
        if (!response.ok) return unavailableWarnings();
        const value = await response.json();
        return IS_PAGES_PREVIEW ? parseWeatherWarnings(value, area) : value as WeatherWarnings;
    } catch {
        return unavailableWarnings();
    }
}


export const loadOperatorActivity = (area: PilotId, key: string, days: number) =>
    request<OperatorActivity>(`/api/operator/activity?days=${days}`, { headers: reviewerHeaders(key) }, area);

export const loadOperatorTargets = (area: PilotId, key: string, query: URLSearchParams) => request<{
    as_of: string; dataset_id: string; coverage: CoverageRow[]; targets: OperatorTarget[]; total: number; offset: number; next_offset: number | null;
}>(`/api/operator/targets?${query}`, { headers: reviewerHeaders(key) }, area);

export const updateResponsibility = (area: PilotId, key: string, input: Pick<OperatorTarget, 'target_type' | 'target_id'> &
    { team: string | null; reference?: string }) => request<{ responsibility: Responsibility | null }>('/api/operator/targets', {
        method: 'PUT', headers: reviewerHeaders(key), body: JSON.stringify(input),
    }, area);

export const loadAssignmentHistory = (area: PilotId, key: string, id: string) => request<{ history: Assignment[] }>(
    `/api/reports/${encodeURIComponent(id)}/assignment`, { headers: reviewerHeaders(key) }, area);

export const updateReportAssignment = (area: PilotId, key: string, id: string,
    input: Pick<Assignment, 'team' | 'due_on' | 'work_order_ref' | 'version'>) => request<{ report: MaintenanceDefect }>(
    `/api/reports/${encodeURIComponent(id)}/assignment`, {
        method: 'PATCH', headers: reviewerHeaders(key), body: JSON.stringify(input),
    }, area);

export async function downloadOperatorData(area: PilotId, key: string, dataset: 'cases' | 'checks', format: 'csv' | 'geojson' | 'json', days = 30) {
    const response = await fetch(dataPath(`/api/operator/export?dataset=${dataset}&format=${format}&days=${days}`, area),
        { headers: reviewerHeaders(key), cache: 'no-store' });
    if (!response.ok) throw new Error((await response.json()).error || 'The data could not be exported.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `townshipgo-${area}-${dataset}.${format}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface CaseEvidence {
    target:{type:import('./walking').VerificationTarget;id:string};
    observations:Pick<import('./walking').VerificationRecord,'id'|'attributes'|'reviewer'|'observed_at'|'valid_until'|'method'|'status'|'source_ref'>[];
    checks:import('./repair-evidence').JourneyCheck[];
}
export function readCaseEvidence(id:string,area:PilotId,key:string){
    return request<CaseEvidence>(`/api/reports/${encodeURIComponent(id)}/journey-checks`,{headers:reviewerHeaders(key)},area);
}
export function updateRepairCase(id:string,area:PilotId,key:string,action:'duplicate'|'reinspect'|'journey-checks',body?:unknown){
    return request<{report?:MaintenanceDefect;saved?:boolean}>(`/api/reports/${encodeURIComponent(id)}/${action}`,
        {method:'POST',headers:reviewerHeaders(key),...(body?{body:JSON.stringify(body)}:{})},area);
}
