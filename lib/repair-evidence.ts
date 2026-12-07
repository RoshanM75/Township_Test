import type { MaintenanceDefect } from './types.ts';
import type { ObservationValue } from './walking.ts';

export function physicalRepair(kind: MaintenanceDefect['kind']) {
    return ['blocked','lift_out','broken_surface','no_ramp','light_out','no_shade'].includes(kind ?? '');
}

/** Match the issue to one observed condition. Other fields on the same target cannot close the case. */
export function repairField(report: Pick<MaintenanceDefect, 'kind'|'asset_id'>) {
    switch (report.kind) {
        case 'blocked': return report.asset_id ? 'available' : 'path_open';
        case 'lift_out': return 'lift_available';
        case 'broken_surface': return 'surface_rating';
        case 'no_ramp': return report.asset_id ? 'step_free' : 'has_kerb_ramp';
        case 'light_out': return 'light_working';
        case 'no_shade': return 'shade_observed';
        default: return null;
    }
}

export function conditionMatches(field: string, value: ObservationValue | undefined, restored: boolean) {
    if (field === 'surface_rating') return restored ? value === 1 : value === 2 || value === 3;
    if (field === 'shade_observed') return value === (restored ? 1 : 0);
    return value === restored;
}

export interface JourneyCheck {
    phase: 'before'|'after';
    origin_id: string;
    destination_id: string;
    profile: 'everyday'|'wheelchair';
    budget_min: number;
    outcome: 'reached'|'blocked';
    observed_at: string;
    source_ref: string;
    reviewer: string;
    origin_name: string;
    destination_name: string;
}

/** Only the same witnessed origin, destination, profile and time budget form a pair. */
export function observedJourneyChange(checks: JourneyCheck[]) {
    const pairs = new Map<string, Partial<Record<JourneyCheck['phase'], JourneyCheck>>>();
    for (const check of checks) {
        const key = [check.origin_id,check.destination_id,check.profile,check.budget_min].join('/');
        const pair = pairs.get(key) ?? {};
        pair[check.phase] = check;
        pairs.set(key,pair);
    }
    const matched = [...pairs.values()].flatMap(({before,after})=>before && after ? [{before,after}] : []);
    const gained = matched.filter(({before,after})=>before.outcome==='blocked' && after.outcome==='reached');
    const lost = matched.filter(({before,after})=>before.outcome==='reached' && after.outcome==='blocked');
    return {matched:matched.length, gained, lost, unpaired:pairs.size-matched.length};
}
