import 'server-only';
import type { PoolClient } from 'pg';
import type { PilotId } from '../pilots.ts';
import type { MaintenanceDefect } from '../types.ts';
import { conditionMatches, repairField } from '../repair-evidence.ts';
import { RequestError } from './validation.ts';

export async function repairTarget(client:PoolClient, area:PilotId, report:MaintenanceDefect) {
    if (report.asset_id) {
        const {rows:[asset]} = await client.query('SELECT kind FROM walking_assets WHERE id=$1 AND area_id=$2', [report.asset_id,area]);
        if (!asset) throw new RequestError('This facility is unavailable in this area.',409);
        return {type: asset.kind === 'entrance' ? 'entrance' : 'facility', id:report.asset_id};
    }
    const {rows:[edge]} = await client.query('SELECT is_crossing FROM path_edges WHERE id=$1 AND area_id=$2', [report.edge_id,area]);
    if (!edge) throw new RequestError('This path is unavailable in this area.',409);
    return {type:edge.is_crossing ? 'crossing' : 'path', id:String(report.edge_id)};
}

/** Read the latest observation for this case's field inside the caller's transaction.
 * A repair requires a fresh site visit after work completion on this exact target. */
export async function currentRepairEvidence(client:PoolClient, area:PilotId, report:MaintenanceDefect, restored:boolean) {
    const field=repairField(report);
    if (!field) throw new RequestError('This case is an information request.',409);
    const target=await repairTarget(client,area,report);
    // Select newest for this particular field first. An expired or disputed finding shadows older ones.
    const {rows:[record]}=await client.query(`SELECT v.id::text, attributes, method, status, observed_at, source_ref, staff_actor_id, valid_until > NOW() AS current,
        observed_at >= phase.since AND v.created_at >= phase.since AS in_phase
        FROM verification_records v CROSS JOIN (SELECT CASE WHEN $6::boolean THEN work_completed_at ELSE created_at END AS since
            FROM defect_reports WHERE area_id=$1 AND id=$5) phase WHERE area_id=$1 AND target_type=$2 AND target_id=$3 AND attributes ? $4::text AND observed_at<=NOW()
        ORDER BY observed_at DESC,v.created_at DESC,v.id DESC LIMIT 1 FOR SHARE OF v`,[area,target.type,target.id,field,report.id,restored]);
    if (!record?.current || !record.in_phase || !record.staff_actor_id || !record.source_ref?.trim() || record.method!=='site_visit' || record.status!=='verified' ||
        !conditionMatches(field,record.attributes[field],restored)) {
        throw new RequestError(`Record a current, verified site visit for ${field.replaceAll('_',' ')} on this target ${restored?'after the work was completed. The case remains open.':'confirming the reported issue after it was reported.'}`,409);
    }
    if(restored && field==='shade_observed' && report.before_observation_id) {
        const {rows:[initial]}=await client.query('SELECT observed_at FROM verification_records WHERE id=$1',[report.before_observation_id]);
        const minutes=(date:Date)=>date.getUTCHours()*60+date.getUTCMinutes();
        const difference=Math.abs(minutes(initial.observed_at)-minutes(record.observed_at));
        if(Math.min(difference,1440-difference)>60)throw new RequestError('Reinspect shade within one hour of the original time of day.',409);
    }
    return record.id as string;
}
