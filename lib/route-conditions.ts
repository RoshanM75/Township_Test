import { isConfirmed, evidenceFor, malaysiaHour, openingAt } from './verification.ts';
import { requiresStepFreeProfile, slotForHour, type PathEdge, type HazardReport, type Mode } from './routing.ts';
import type { WalkingAsset, WalkingData, PlanningInput, VerificationTarget, FieldEvidence, ObservationValue } from './walking.ts';

export type ConditionState = 'checked' | 'reported' | 'overdue' | 'mapped' | 'estimated' | 'unknown';
export interface RouteBarrier {
    target_type: VerificationTarget;
    target_id: string;
    name: string;
    point: [number, number];
    field: string;
    reason: string;
    state: ConditionState;
}

export const CONDITION_LABELS: Record<string, string> = {
    path_open: 'Path passability', has_steps: 'Steps', slope_pct: 'Slope', surface_rating: 'Surface',
    has_kerb_ramp: 'Kerb ramps', clear_width_m: 'Clear width', crossing_type: 'Crossing type',
    tactile_continuous:'Continuous tactile guidance',level_connection_checked:'Physical level connection',deck_height_m:'Deck height above local ground',step_count:'Step count',kerb_height_m:'Kerb height',
    has_tactile: 'Tactile paving', audible_signal: 'Audible signal', lit_ratio: 'Lighting',
    covered: 'Roof cover', shade_morning: 'Morning shade', shade_midday: 'Midday shade', shade_afternoon: 'Afternoon shade',
    available: 'Availability', path_connection: 'Path connection', step_free: 'Step-free access', lift_available: 'Lift availability',
    opening_hours: 'Opening hours', has_seat: 'Seating', wheelchair_space: 'Wheelchair space', backrest: 'Backrest',
    armrests: 'Armrests', sheltered: 'Shelter', accessible_toilet: 'Toilet accessibility', water_available: 'Drinking water',
    public_access: 'Public access terms', fee: 'Fee', connection_length_m: 'Measured connection',
};
export function conditionState(fact?: FieldEvidence, mapped?: unknown, estimated = false): ConditionState {
    if (fact) {
        if (fact.status === 'verified') return 'checked';
        if (fact.status === 'stale') return 'overdue';
        return fact.status === 'unverified' && fact.method === 'osm_import' ? 'mapped' : 'reported';
    }
    return mapped == null ? 'unknown' : estimated ? 'estimated' : 'mapped';
}

const accessFlags = new Set(['path_open', 'available', 'path_connection', 'level_connection_checked', 'step_free', 'lift_available',
    'has_kerb_ramp', 'has_tactile', 'audible_signal', 'tactile_continuous', 'has_seat', 'wheelchair_space', 'backrest', 'armrests',
    'accessible_toilet', 'sheltered', 'covered', 'water_available', 'has_steps']);

// A provisional improvement cannot undo a barrier. Keep the latest evidence label for display,
// and derive the more conservative effective value separately for routing.
function routingValues(
    mapped: Record<string, unknown>, evidence: Record<string, FieldEvidence>, records: WalkingData['verifications'],
    type: VerificationTarget, id: string | number, at: string,
): Record<string, ObservationValue> {
    const values: Record<string, ObservationValue> = {};
    const pending = Object.entries(evidence).filter(([, fact]) => fact.status !== 'verified');
    for (const [field, fact] of Object.entries(evidence)) values[field] = fact.value;
    if (!pending.length) return values;
    const history = records.filter(r => r.target_type === type && r.target_id === String(id) && Date.parse(r.observed_at) <= Date.parse(at))
        .sort((a,b) => Date.parse(a.observed_at) - Date.parse(b.observed_at) || Date.parse(a.created_at) - Date.parse(b.created_at) || Number(a.id)-Number(b.id));
    for (const [field] of pending) {
        if (!accessFlags.has(field) && !['clear_width_m','slope_pct','surface_rating','crossing_type','public_access','opening_hours'].includes(field)) continue;
        let value = mapped[field];
        for (const record of history) {
            const observation = record.attributes[field];
            if (observation === undefined) continue;
            if (record.status === 'verified' && record.valid_until && Date.parse(record.valid_until) > Date.parse(at)) {
                value = observation;
            } else if (accessFlags.has(field) && observation === (field === 'has_steps')) {
                value = observation;
            } else if (field === 'clear_width_m' && typeof value === 'number' && typeof observation === 'number') {
                value = Math.min(value, observation);
            } else if (['slope_pct','surface_rating'].includes(field) && typeof observation === 'number') {
                if (typeof value !== 'number' || Math.abs(observation) > Math.abs(value)) value = observation;
            } else if ((field === 'crossing_type' && observation === 'uncontrolled') ||
                (field === 'public_access' && ['private', 'permission'].includes(String(observation))) ||
                (field === 'opening_hours' && openingAt(observation, at) === false)) {
                value = observation;
            }
        }
        if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') values[field] = value;
        else delete values[field];
    }
    return values;
}

export function assetFacts(asset: WalkingAsset, data: WalkingData, at: string) {
    const type = asset.kind === 'entrance' ? 'entrance' : 'facility';
    const evidence = evidenceFor(data.verifications, type, asset.id, at);
    const values = { ...asset.properties, ...routingValues(asset.properties, evidence, data.verifications, type, asset.id, at) };
    return { evidence, values };
}

export function observedEdge(edge: PathEdge, records: WalkingData['verifications'], at: string): PathEdge {
    const type = edge.is_crossing ? 'crossing' : 'path';
    const evidence = evidenceFor(records, type, edge.id, at);
    if (!Object.keys(evidence).length && !edge.covered) return edge;
    const mapped = { ...edge, opening_hours: edge.path_opening_hours ?? edge.world?.openingHours };
    const values = routingValues(mapped, evidence, records, type, edge.id, at);
    const result = { ...edge, ...values } as PathEdge;
    if(typeof values.opening_hours==='string')result.path_opening_hours=values.opening_hours;
    if(evidence.deck_height_m?.status==='verified'&&typeof evidence.deck_height_m.value==='number'&&edge.world)result.world={...edge.world,elevationM:evidence.deck_height_m.value};
    if (evidence.covered && evidence.covered.status !== 'verified') result.covered = null;
    if(edge.covered===true&&result.covered!==true){
        // A correction must not retain the old full-cover shade assumption.
        for(const field of ['shade_morning','shade_midday','shade_afternoon'] as const)result[field]=evidence[field]?.status==='verified'&&typeof evidence[field].value==='number'?evidence[field].value:null;
        result.shade_source=['shade_morning','shade_midday','shade_afternoon'].some(f=>evidence[f]?.status==='verified')?'audited':null;
    }
    const shade = `shade_${slotForHour(malaysiaHour(at))}`;
    if (isConfirmed(evidence, shade)) result.shade_source = 'audited';
    if (isConfirmed(evidence, 'lit_ratio')) result.lighting_source = 'audited';
    if (result.covered === true) {
        result.shade_morning = result.shade_midday = result.shade_afternoon = 1;
        if (isConfirmed(evidence, 'covered')) result.shade_source = 'audited';
    }
    return result;
}

type Requirements = Pick<PlanningInput, 'profile' | 'needs' | 'departure_at'>;

export function requiredEdgeFields(edge: PathEdge, input: Requirements, mode: Mode, at = input.departure_at, records: WalkingData['verifications'] = []) {
    const needed = ['path_open', 'surface_rating', 'slope_pct'];
    if(input.needs.require_tactile_continuity)needed.push('tactile_continuous');
    if(edge.world&&(edge.world.levels.length>1||['stairs','ramp','lift','bridge','underpass'].includes(edge.world.connector??'')))needed.push('level_connection_checked');
    if (input.needs.min_clear_width_m !== null) needed.push('clear_width_m');
    if (input.needs.step_free || requiresStepFreeProfile(input.profile)) needed.push('has_steps');
    if (edge.is_crossing) {
        needed.push('crossing_type');
        if (input.needs.require_tactile_crossings) needed.push('has_tactile');
        if (input.needs.require_audible_crossings) needed.push('audible_signal');
        if (input.needs.step_free || requiresStepFreeProfile(input.profile)) needed.push('has_kerb_ramp');
    }
    const slot = slotForHour(malaysiaHour(input.departure_at));
    if (mode === 'coolest' && slot !== 'night') {
        const checkedRoof = edge.covered && isConfirmed(evidenceFor(records, edge.is_crossing ? 'crossing' : 'path', edge.id, at), 'covered');
        if (!checkedRoof) needed.push(`shade_${slot}`);
    }
    if (mode === 'sheltered') needed.push('covered');
    if (slot === 'night') needed.push('lit_ratio');
    return needed;
}

export function arrivalFields(asset: WalkingAsset, input: Requirements, liftRecorded = false) {
    if (['community_path_endpoint','errand_return_endpoint'].includes(String(asset.properties.connection_model))) return [];
    const stepFree = input.needs.step_free || requiresStepFreeProfile(input.profile);
    return ['available', 'path_connection', 'opening_hours', ...(input.needs.require_tactile_continuity?['tactile_continuous']:[]), ...(stepFree ? ['step_free'] : []),
        ...(stepFree && (liftRecorded || typeof asset.properties.lift_available === 'boolean') ? ['lift_available'] : []),
        ...(asset.kind === 'rest' ? [input.profile === 'wheelchair' ? 'wheelchair_space' : 'has_seat'] : []),
        ...(asset.kind === 'water' ? ['water_available'] : []), ...(asset.kind === 'shelter' ? ['sheltered'] : []),
        ...(asset.kind === 'toilet' && stepFree ? ['accessible_toilet'] : [])];
}
export function usableAccess(asset: WalkingAsset, facts: ReturnType<typeof assetFacts>, input: Requirements) {
    const { evidence, values } = facts;
    const { needs } = input;
    const stepFree = needs.step_free || requiresStepFreeProfile(input.profile);
    if (['private', 'permission'].includes(String(values.public_access))) return false;
    if(needs.require_tactile_continuity&&(evidence.tactile_continuous?.status!=='verified'||values.tactile_continuous!==true))return false;
    if (stepFree && (values.step_free === false || values.lift_available === false)) return false;
    if (needs.min_clear_width_m !== null && typeof values.clear_width_m === 'number' && values.clear_width_m < needs.min_clear_width_m) return false;
    return !arrivalFields(asset, input, !!evidence.lift_available).some(f => f !== 'opening_hours' && values[f] === false);
}

/** Same eligibility rules used for normal routing, diagnostics and the operator comparison. */
export function edgeRestrictions(edge: PathEdge, input: Requirements, records: WalkingData['verifications'], mode: Mode, hazards: HazardReport[]) {
    const { needs, profile } = input;
    const facts = evidenceFor(records, edge.is_crossing ? 'crossing' : 'path', edge.id, input.departure_at);
    const stepFree = needs.step_free || requiresStepFreeProfile(profile);
    const issues = new Map<string, { field: string; reason: string; state: ConditionState }>();
    const add = (field: string, reason: string, state?: ConditionState) => {
        if (!issues.has(field)) issues.set(field, { field, reason, state: state ?? conditionState(facts[field], (edge as unknown as Record<string,unknown>)[field]) });
    };
    const reportState = (h: HazardReport) => h.status === 'verified' ? 'checked' as const : 'reported' as const;
    if (edge.path_open === false || facts.path_open?.value === false) add('path_open', 'Path recorded as closed or blocked');
    if(edge.level_connection_checked===false || facts.level_connection_checked?.value===false)add('level_connection_checked','Level connection recorded as unavailable');
    if(needs.require_tactile_continuity&&(facts.tactile_continuous?.status!=='verified'||facts.tactile_continuous.value!==true))add('tactile_continuous','A current check of continuous tactile guidance is required');
    if(edge.world?.restricted)add('path_open','Mapped access restriction','mapped');
    if(openingAt(edge.path_opening_hours??edge.world?.openingHours,input.departure_at)===false)add('opening_hours','Mapped passage is closed at departure','mapped');
    if (stepFree && edge.has_steps) add('has_steps', 'Steps conflict with step-free access');
    if (stepFree && edge.is_crossing && edge.has_kerb_ramp === false) add('has_kerb_ramp', 'Kerb ramp recorded as missing');
    if (needs.min_clear_width_m !== null && (typeof edge.clear_width_m !== 'number' || edge.clear_width_m < needs.min_clear_width_m || facts.clear_width_m?.status === 'stale'))
        add('clear_width_m', `Current clear width of at least ${needs.min_clear_width_m} m needed`);
    if (edge.is_crossing && needs.require_tactile_crossings && (edge.has_tactile !== true || facts.has_tactile?.status === 'stale'))
        add('has_tactile', 'Required tactile paving needs checking');
    if (edge.is_crossing && needs.require_audible_crossings && (edge.audible_signal !== true || facts.audible_signal?.status === 'stale'))
        add('audible_signal', 'Required audible signal needs checking');
    if ((needs.avoid_uneven_surfaces && edge.surface_rating != null && edge.surface_rating > 1) || (profile === 'wheelchair' && edge.surface_rating === 3))
        add('surface_rating', 'Recorded surface conflicts with walking requirements');
    if (edge.slope_pct != null && Math.abs(edge.slope_pct) > Math.min(needs.max_slope_pct, profile === 'wheelchair' ? 8.33 : 100))
        add('slope_pct', 'Recorded slope exceeds walking requirements');
    if (needs.avoid_uncontrolled_crossings && edge.is_crossing && edge.crossing_type !== 'signalised' && edge.crossing_type !== 'zebra')
        add('crossing_type', 'Required controlled or marked crossing is missing or unknown');
    for (const h of hazards.filter(h => h.status !== 'fixed' && !h.asset_id)) {
        if (h.kind === 'blocked') add('path_open', 'Active blockage report', reportState(h));
        if (h.kind === 'no_ramp' && stepFree) add('has_kerb_ramp', 'Active missing-ramp report', reportState(h));
        if (h.kind === 'broken_surface' && (profile === 'wheelchair' || needs.avoid_uneven_surfaces)) add('surface_rating', 'Active damaged-surface report', reportState(h));
    }
    if (needs.verified_only) for (const field of requiredEdgeFields(edge, input, mode, input.departure_at, records)) {
        if (!isConfirmed(facts, field)) add(field, `Current check needed: ${CONDITION_LABELS[field] ?? field}`);
    }
    if (stepFree && edge.is_crossing && edge.has_kerb_ramp == null && needs.verified_only) add('has_kerb_ramp', 'Current kerb-ramp check needed');
    return [...issues.values()];
}

export function barrierOnEdge(edge: PathEdge, issue: ReturnType<typeof edgeRestrictions>[number]): RouteBarrier {
    const point = edge.geometry[Math.floor(edge.geometry.length / 2)];
    return { ...issue, target_type: edge.is_crossing ? 'crossing' : 'path', target_id: String(edge.id),
        name: edge.name || `Mapped footpath ${edge.id}`, point: [point[1], point[0]] };
}

export function barrierAtAsset(asset: WalkingAsset, field: string, reason: string, data: WalkingData, at: string): RouteBarrier {
    const { evidence, values } = assetFacts(asset, data, at);
    return { target_type: asset.kind === 'entrance' ? 'entrance' : 'facility', target_id: asset.id, name: asset.name,
        point: [asset.lat, asset.lng], field, reason, state: conditionState(evidence[field], values[field]) };
}

export function accessTerms(values: Record<string, ObservationValue>, at: string) {
    const access = ['public', 'customers', 'destination', 'permission', 'private'].includes(String(values.public_access)) ? String(values.public_access) : 'unknown';
    return { access, fee: typeof values.fee === 'boolean' ? values.fee : null, open: openingAt(values.opening_hours, at) };
}
