import type { PlanningSnapshot } from './planning-dispatch.ts';
import { PROFILES, isWalkingProfile, type Profile } from './routing.ts';
import type { WalkingAsset } from './walking.ts';
import { assetFacts } from './route-conditions.ts';
import { detailedCatchment, simulateDesign, simulateRepair, type RepairScenario } from './maintenance-impact.ts';
import { geometryBounds, intersects, type GeoBounds } from './spatial-grid.ts';

export const EXACT_PROJECT_LIMIT = 5;
export const MAX_PROJECTS = 12;
const SEARCH_LIMIT = 72;
export const ESSENTIAL_TYPES = {
    healthcare: 'Healthcare and pharmacies', transit: 'Public transport', education: 'Education',
    toilet: 'Accessible toilets', community: 'Community facilities', groceries: 'Essential shops',
} as const;
export type EssentialType = keyof typeof ESSENTIAL_TYPES;
export type RepairPriority = 'essentials' | 'mobility' | 'comfort';
export interface RepairProject { scenario: RepairScenario; cost: number | null }
export interface RepairRequest {
    projects: RepairProject[];
    budget: number;
    origins: { id: string; label: string; coordinates: [number,number] }[];
    profiles: Profile[];
    minutes: number;
    departure_at: string;
    priority: RepairPriority;
    essentialTypes: EssentialType[];
    essentialIds: string[];
    controlledCrossings: boolean;
}

function moneyInSen(value: number) {
    const sen = Math.round(value * 100);
    if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(sen) || Math.abs(value * 100 - sen) > 1e-5)
        throw Error('Enter a non-negative MYR amount with up to two decimal places.');
    return sen;
}

export function essentialType(asset: WalkingAsset, accessibleToilet: boolean): EssentialType | null {
    const amenity = String(asset.properties.osm_amenity);
    if (asset.kind === 'toilet') return accessibleToilet ? 'toilet' : null;
    if (asset.kind === 'transit') return 'transit';
    if (asset.kind !== 'destination') return null;
    if (['school','college','university','kindergarten','library'].includes(amenity)) return 'education';
    if (asset.category === 'healthcare' || amenity === 'pharmacy' || asset.properties.osm_shop === 'chemist') return 'healthcare';
    if (asset.category === 'community') return 'community';
    if (['supermarket','convenience','greengrocer','grocery','bakery','general'].includes(String(asset.properties.osm_shop))) return 'groceries';
    return null;
}

/** A complete physical walking-time envelope per origin. Keep whole edges and their
 * original endpoints, including parents attached through a different entrance. */
function localModel(snapshot: PlanningSnapshot, origin: [number,number], radius: number): PlanningSnapshot {
    const [lat,lng] = origin;
    const dy = radius / 110000, dx = dy / Math.cos(lat * Math.PI / 180);
    const bounds: GeoBounds = [lat-dy,lng-dx,lat+dy,lng+dx];
    const edges = snapshot.edges.filter(e => intersects(bounds, geometryBounds(e.geometry)));
    const edgeIds = new Set(edges.map(e => e.id));
    const nodeIds = new Set(edges.flatMap(e => [e.from_node,e.to_node]));
    const assetIds = new Set<string>();
    for (const a of snapshot.walking.assets) if (a.edge_id !== null && edgeIds.has(a.edge_id)) {
        assetIds.add(a.id);
        if (a.parent_id) assetIds.add(a.parent_id);
    }
    return { ...snapshot, edges, nodes: snapshot.nodes.filter(n => nodeIds.has(n.id)),
        walking: { ...snapshot.walking, assets: snapshot.walking.assets.filter(a => assetIds.has(a.id)),
            verifications: snapshot.walking.verifications.filter(v => v.target_type === 'path' || v.target_type === 'crossing' ? edgeIds.has(Number(v.target_id)) : assetIds.has(v.target_id)) },
        hazards: snapshot.hazards.filter(h => (h.edge_id !== null && edgeIds.has(h.edge_id)) || (h.asset_id && assetIds.has(h.asset_id))) };
}

function applyProject(model: PlanningSnapshot, project: RepairScenario, at: string): PlanningSnapshot | null {
    const {nodes,edges,walking,hazards,shade} = model;
    if (project.source === 'hypothetical design') {
        const changed = simulateDesign(nodes,edges,walking,hazards,project,shade);
        return changed && {...model, edges:changed.edges, walking:changed.data, hazards:changed.hazards, shade:changed.shade};
    }
    const repaired = simulateRepair(walking,edges,hazards,project,at);
    return repaired && {...model,edges:repaired.edges,walking:repaired.data,hazards:repaired.hazards};
}

type Catchment = NonNullable<ReturnType<typeof detailedCatchment>>;
type Destination = Catchment['destinations'] extends Map<string,infer T> ? T : never;
function modelComparison(before: Catchment, after: Catchment, essential: Set<string>, priority: RepairPriority) {
    const existingPlace = (p: Destination) => !p.id.startsWith('simulation-rest:');
    const base = [...before.destinations.values()].filter(existingPlace);
    const simulated = [...after.destinations.values()].filter(existingPlace);
    const gained = simulated.filter(d => !before.destinations.has(d.id));
    const lost = base.filter(d => !after.destinations.has(d.id));
    const essentials = gained.filter(d => essential.has(d.id));
    const essentialBaseline = base.filter(d => essential.has(d.id)).length;
    const essentialNet = essentials.length - lost.filter(d => essential.has(d.id)).length;
    let minutesSaved = 0;
    let shorter = 0;
    for (const place of simulated) {
        const old = before.destinations.get(place.id);
        if (old) {
            const change = old.minutes - place.minutes;
            minutesSaved += change;
            if (change >= .5) shorter++;
        }
    }
    const a = before.metrics, b = after.metrics;
    // Per-origin, per-profile normalization avoids awarding a denser catchment
    // every point merely because it starts with more shops. Weights are policy
    // choices; changing priority never alters edge eligibility.
    const essentialScore = essentialNet / Math.sqrt(1 + essentialBaseline);
    const accessScore = (gained.length-lost.length) / Math.sqrt(1 + base.length);
    const mobilityScore = (b.full_path_m-a.full_path_m) / (500 + a.full_path_m)
        + minutesSaved / (10 + base.length);
    const comfortScore = (b.rest_places-a.rest_places) / (1 + a.rest_places)
        + (b.roof_m-a.roof_m + b.shade_m-a.shade_m) / (500 + 2*a.full_path_m);
    const score = (priority === 'essentials' ? 4 : 2)*essentialScore + accessScore
        + (priority === 'mobility' ? 3 : 1)*mobilityScore + (priority === 'comfort' ? 3 : 0.5)*comfortScore;
    return { before:base.length, after:simulated.length, essentialBefore:essentialBaseline, essentialAfter:essentialBaseline+essentialNet,
        gained, lost, essentials, shorter, minutesSaved, beforeMetrics:a, afterMetrics:b,
        uncheckedBefore:before.uncheckedMetres, uncheckedAfter:after.uncheckedMetres, score };
}

/** Compare affordable packages on private graph copies. Price and score are separate
 * from field evidence. Include a zero-spend baseline and return each origin/profile's result. */
export function optimizeRepairs(snapshot: PlanningSnapshot, request: RepairRequest) {
    const budgetSen = moneyInSen(request.budget);
    const {profiles,origins,departure_at,priority} = request;
    if (origins.length < 1 || origins.length > 3 || new Set(origins.map(v=>v.id)).size!==origins.length ||
        origins.some(v => !v.coordinates.every(Number.isFinite) || Math.abs(v.coordinates[0])>=85 || Math.abs(v.coordinates[1])>180) ||
        !profiles.length || profiles.length>5 || profiles.some(p=>!isWalkingProfile(p)) || new Set(profiles).size!==profiles.length ||
        ![5,10,15,20].includes(request.minutes) || !Number.isFinite(Date.parse(departure_at)) ||
        !['essentials','mobility','comfort'].includes(priority)) throw Error('Choose valid origins, profiles, time and priorities.');
    if (request.projects.length > MAX_PROJECTS || new Set(request.projects.map(p=>p.scenario.id)).size!==request.projects.length)
        throw Error('Use up to twelve distinct projects.');
    const unknown: string[] = [], overBudget: string[] = [], invalid: string[] = [];
    const eligible = request.projects.flatMap(project => {
        if (project.cost===null) { unknown.push(project.scenario.id); return []; }
        const costSen = moneyInSen(project.cost);
        if (costSen > budgetSen) { overBudget.push(project.scenario.id); return []; }
        if (!applyProject(snapshot,project.scenario,departure_at)) { invalid.push(project.scenario.id); return []; }
        return [{...project,costSen}];
    }).sort((a,b) => a.scenario.id.localeCompare(b.scenario.id,'en'));
    const exact = eligible.length <= EXACT_PROJECT_LIMIT;
    const selectedTypes = new Set(request.essentialTypes);
    const essential = new Set<string>(request.essentialIds);
    for (const a of snapshot.walking.assets) {
        const type = essentialType(a,a.kind==='toilet'&&assetFacts(a,snapshot.walking,departure_at).values.accessible_toilet===true);
        if (type && selectedTypes.has(type)) essential.add(a.id);
    }
    const radius = Math.max(...profiles.map(p=>PROFILES[p].speed_mps)) * request.minutes * 60 + 200;
    const baseline = origins.map(origin => {
        const local = localModel(snapshot,origin.coordinates,radius);
        const groups = profiles.map(profile => {
            const settings = {origin:origin.coordinates,profile,minutes:request.minutes,departure_at,controlledCrossings:request.controlledCrossings};
            const before = detailedCatchment(local.nodes,local.edges,local.walking,local.hazards,settings,local.shade,true);
            if (!before) throw Error(`No mapped starting path within 50 metres of ${origin.label}.`);
            return {settings,before};
        });
        return {origin,local,groups};
    });

    function evaluate(ids: number[], includeMap=false) {
        const projects = ids.map(i => eligible[i]);
        const groups = baseline.flatMap(({origin,local,groups}) => {
            let model = local;
            // Apply every selected improvement on the same hypothetical graph.
            // An out-of-window target cannot affect this origin's time envelope.
            for (const p of projects) model = applyProject(model,p.scenario,departure_at) ?? model;
            return groups.map(({settings,before}) => {
                const after = projects.length ? detailedCatchment(model.nodes,model.edges,model.walking,model.hazards,settings,model.shade,includeMap) : before;
                if (!after) throw Error('The proposed design has no mapped start.');
                return {originId:origin.id,originLabel:origin.label,origin:origin.coordinates,profile:settings.profile,
                    ...modelComparison(before,after,essential,priority), beforeLines:includeMap?before.lines:[],afterLines:includeMap?after.lines:[]};
            });
        });
        const score = groups.reduce((total,g)=>total+g.score,0)/groups.length;
        const costSen = projects.reduce((total,p)=>total+p.costSen,0);
        return {ids, projectIds:projects.map(p=>p.scenario.id), cost:costSen/100, unspent:(budgetSen-costSen)/100,
            score, pointsPerThousand:costSen>0 ? score*100000/costSen : null, groups };
    }
    type Package = ReturnType<typeof evaluate>;
    const rank = (a:Package,b:Package) => b.score-a.score || a.cost-b.cost || a.ids.length-b.ids.length || a.projectIds.join('|').localeCompare(b.projectIds.join('|'),'en');
    const evaluated = new Map<string, Package>();
    const consider = (ids: number[]) => {
        if (ids.reduce((sum,i)=>sum+eligible[i].costSen,0)>budgetSen) return;
        const key = ids.join(',');
        if (!evaluated.has(key)) evaluated.set(key,evaluate(ids));
    };
    consider([]);
    if (exact) {
        for (let mask=1;mask<2**eligible.length;mask++) consider(eligible.flatMap((_,i)=> mask & (1<<i) ? [i] : []));
    } else {
        // Deterministic bounded beam. Sample long packages as well as individual
        // projects so a group with zero standalone gains can still be discovered.
        const cheap = eligible.map((v,i)=>({i,cost:v.costSen})).sort((a,b)=>a.cost-b.cost || a.i-b.i);
        let running=0;
        const prefix:number[]=[];
        for (const p of cheap) {
            if (p.cost+running>budgetSen) break;
            prefix.push(p.i); running+=p.cost;
            consider([...prefix].sort((a,b)=>a-b));
        }
        eligible.forEach((_,i)=>consider([i]));
        for (let size=2;size<=eligible.length && evaluated.size<SEARCH_LIMIT;size++) {
            const frontier = [...evaluated.values()].filter(p=>p.ids.length===size-1).sort(rank).slice(0,4);
            for (const p of frontier) for (let i=0;i<eligible.length && evaluated.size<SEARCH_LIMIT;i++)
                if (!p.ids.includes(i)) consider([...p.ids,i].sort((a,b)=>a-b));
        }
    }
    const ranked=[...evaluated.values()].sort(rank);
    const winner=evaluate(ranked[0].ids,true);
    return {method:exact?'exact' as const:'bounded' as const, evaluated:evaluated.size, unknown, overBudget, invalid,
        dataset:snapshot.walking.dataset_id??'Local graph', winner, alternatives:ranked.slice(1,4),
        distinctGains:new Set(winner.groups.flatMap(g=>g.gained.map(a=>a.id))).size};
}
export type RepairResult = ReturnType<typeof optimizeRepairs>;
