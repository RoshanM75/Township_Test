import { physicalRepair } from './repair-evidence.ts';
import type { HazardReport } from './routing.ts';
import type { MaintenanceDefect } from './types.ts';
import type { JourneyRoute } from './walking.ts';

export const reportStatus = (report: MaintenanceDefect) =>
    report.duplicate_of ? 'Linked to another case' : report.dismissed_at ? 'Dismissed' : report.status === 'fixed' ? report.kind&&!physicalRepair(report.kind)?'Resolved':'Fixed' : report.work_completed_at ? 'Awaiting reinspection' : report.checked_at ? 'Checked' : 'Reported';

export function unavailableAssetIds(hazards: HazardReport[], stepFree: boolean) {
    return new Set(hazards.filter(hazard => hazard.asset_id && hazard.status === 'verified' &&
        (hazard.kind === 'blocked' || (stepFree && (hazard.kind === 'lift_out' || hazard.kind === 'no_ramp'))))
        .map(hazard => hazard.asset_id!));
}


export function checkedRouteReports(route: JourneyRoute, reports: MaintenanceDefect[]) {
    const targets = new Set([route.destination.id, route.entrance.id, ...route.rest_stops.map(rest => rest.id), ...(route.start_asset_id?[route.start_asset_id]:[]), ...(route.errand_stops??[]).flatMap(stop=>[stop.destination.id,stop.entrance.id])]);
    return reports.filter(report => report.checked_at && report.status !== 'fixed' && report.kind!=='check_requested' &&
        (report.asset_id ? targets.has(report.asset_id) && report.kind !== 'details_outdated' :
            report.edge_id != null && route.edge_ids.includes(report.edge_id)));
}
