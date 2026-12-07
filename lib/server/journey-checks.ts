import 'server-only';
import { getPool } from './postgres.ts';
import { RequestError, validateReportId } from './validation.ts';
import { repairTarget } from './repair-evidence.ts';
import type { MaintenanceDefect } from '../types.ts';
import type { PilotId } from '../pilots.ts';
import type { JourneyCheck } from '../repair-evidence.ts';
import { physicalRepair } from '../repair-evidence.ts';

export async function caseEvidence(id:string,area:PilotId) {
    const client=await getPool().connect();
    try {
        const {rows:[report]}=await client.query<MaintenanceDefect>(`SELECT kind,asset_id::text,edge_id::float8,before_observation_id::text,
            after_observation_id::text FROM defect_reports WHERE id=$1 AND area_id=$2`,[id,area]);
        if(!report)throw new RequestError('The report was not found.',404);
        const {rows:observations}=await client.query(`SELECT id::text,status,method,observed_at,valid_until,reviewer,source_ref,attributes
            FROM verification_records WHERE id=ANY($1::bigint[]) AND area_id=$2 ORDER BY observed_at,id`,[[report.before_observation_id,report.after_observation_id].filter(Boolean),area]);
        const {rows:checks}=await client.query<JourneyCheck>(`SELECT c.phase,c.origin_id::text,c.destination_id::text,c.profile,c.budget_min,c.outcome,c.observed_at,c.source_ref,c.reviewer,
            o.name AS origin_name,d.name AS destination_name FROM repair_journey_checks c JOIN walking_assets o ON o.id=c.origin_id
            JOIN walking_assets d ON d.id=c.destination_id WHERE c.report_id=$1 ORDER BY c.observed_at,c.origin_id,c.destination_id`,[id]);
        return {target:await repairTarget(client,area,report), observations, checks};
    } finally {client.release();}
}

export async function recordJourneyCheck(id:string,area:PilotId,reviewer:string,body:unknown) {
    const input=body as Partial<JourneyCheck>|null;
    if(!input || !['before','after'].includes(String(input.phase)) || !['everyday','wheelchair'].includes(String(input.profile)) ||
        !['reached','blocked'].includes(String(input.outcome)) || !Number.isInteger(input.budget_min) || input.budget_min!<1 || input.budget_min!>120)
        throw new RequestError('Choose a valid walk profile, time budget and observed outcome.');
    const origin=validateReportId(String(input.origin_id)),dest=validateReportId(String(input.destination_id));
    const observed=Date.parse(String(input.observed_at));
    if(origin===dest || !Number.isFinite(observed) || observed>Date.now() || typeof input.source_ref!=='string' || !input.source_ref.trim() || input.source_ref.length>160)
        throw new RequestError('Use two distinct public endpoints, the actual observation time and a field sheet reference (up to 160 characters).');
    const client=await getPool().connect();
    try {
        await client.query('BEGIN');
        const {rows:[report]}=await client.query(`SELECT kind, checked_at, work_completed_at, after_observation_id, fixed_at, dismissed_at, duplicate_of, created_at FROM defect_reports
            WHERE id=$1 AND area_id=$2 FOR UPDATE`,[id,area]);
        if(!report)throw new RequestError('The report was not found.',404);
        if(!physicalRepair(report.kind)||!report.checked_at||report.dismissed_at||report.duplicate_of||observed<report.checked_at.getTime())
            throw new RequestError('A walk observation must follow the initial review of a physical repair case.',409);
        const {rows:endpoints}=await client.query(`SELECT id::text FROM walking_assets WHERE area_id=$1 AND id=ANY($2::bigint[])
            AND kind IN ('destination','entrance','transit','toilet','rest','shelter','water')`,[area,[origin,dest]]);
        if(endpoints.length!==2)throw new RequestError('Choose two endpoints in the selected area.',422);
        const key=[id,origin,dest,input.profile,input.budget_min,input.phase];
        const original=await client.query(`SELECT outcome,observed_at,source_ref FROM repair_journey_checks WHERE
            (report_id,origin_id,destination_id,profile,budget_min,phase)=($1,$2,$3,$4,$5,$6)`,key);
        if(original.rows.length) {
            const entry=original.rows[0];
            if(entry.outcome!==input.outcome || entry.observed_at.getTime()!==observed || entry.source_ref!==input.source_ref.trim())
                throw new RequestError('A dated observation already exists for this scenario and phase.',409);
        } else {
            if(input.phase==='before' && report.work_completed_at)
                throw new RequestError('Record the baseline walk before logging completion of the work.',409);
            if(input.phase==='after' && (!report.after_observation_id || observed<report.fixed_at?.getTime()))
                throw new RequestError('Complete and reinspect the work before recording the follow-up walk.',409);
            if(input.phase==='after') {
                const baseline=await client.query(`SELECT 1 FROM repair_journey_checks WHERE (report_id,origin_id,destination_id,profile,budget_min,phase)=($1,$2,$3,$4,$5,'before')`,key.slice(0,5));
                if(!baseline.rowCount)throw new RequestError('Repeat the same origin, destination, profile and budget as a baseline walk.',409);
            }
            await client.query(`INSERT INTO repair_journey_checks(report_id,origin_id,destination_id,profile,budget_min,phase,outcome,observed_at,source_ref,reviewer)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[...key,input.outcome,new Date(observed),input.source_ref.trim(),reviewer]);
        }
        await client.query('COMMIT');
    } catch(error) {await client.query('ROLLBACK');throw error;}
    finally {client.release();}
}
