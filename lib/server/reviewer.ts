import 'server-only';
import { getPool } from './postgres.ts';
import { RequestError } from './validation.ts';
import { requestArea } from './pilots.ts';
import type { PilotId } from '../pilots.ts';
import { makeStaffSecret, permitted, staffHash, validStaffSecret, type Permission, type StaffRole } from './staff-policy.ts';
import { consumeQuota } from './rate-limit.ts';

export interface StaffIdentity { id:string; institution_id:string; display_name:string; role:StaffRole; area_id:PilotId }
const cookieName = 'tg_staff_session';
export const sessionCookie = (value:string, age:number) =>
    `${cookieName}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${process.env.NODE_ENV==='production'?'; Secure':''}`;

function cookieSecret(request:Request) {
    return (request.headers.get('cookie') ?? '').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1) ?? '';
}
function checkOrigin(request:Request) {
    const origin=request.headers.get('origin');
    const publicOrigin=process.env.TOWNSHIP_PUBLIC_ORIGIN || new URL(request.url).origin;
    if (request.headers.get('sec-fetch-site')==='cross-site' || (origin && origin!==publicOrigin))
        throw new RequestError('Open the staff workspace on this site to continue.',403);
}
async function authenticate(request:Request, area:PilotId, personalOnly=false):Promise<StaffIdentity> {
    const auth=request.headers.get('authorization');
    const bearer=auth?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
    const session=(!auth || bearer==='session') && !personalOnly;
    const raw=session?cookieSecret(request):bearer??'';
    if (!validStaffSecret(raw)) throw new RequestError('Sign in with your individual staff credential.',401);
    if (session && request.method!=='GET') checkOrigin(request);
    const query=session?`JOIN staff_sessions s ON s.account_id=a.id AND s.credential_hash=a.token_hash WHERE s.token_hash=$1 AND s.expires_at>now()`:
        'WHERE a.token_hash=$1';
    const {rows}=await getPool().query<StaffIdentity>(`SELECT a.id,a.display_name,a.institution_id,a.role,p.area_id
        FROM staff_accounts a LEFT JOIN staff_areas p ON p.institution_id=a.institution_id AND p.area_id=$2
        ${query} AND a.revoked_at IS NULL AND a.valid_until>now()`,[staffHash(raw),area]);
    if(!rows[0]) throw new RequestError('Staff access has expired or was not recognised. Sign in again.',401);
    if(!rows[0].area_id) throw new RequestError('This pilot belongs to a different staff workspace.',403);
    return rows[0];
}

/** Authorize both the pilot and the operation on the server. Form visibility is
 * only a UI convenience. The returned identity supplies the audit trail. */
export async function requireReviewer(request:Request, permission:Permission, area:PilotId=requestArea(request)) {
    const actor=await authenticate(request,area);
    if(!permitted(actor.role,permission)) throw new RequestError('Your staff role cannot perform this action.',403);
    if(request.method!=='GET' || permission==='admin' || new URL(request.url).pathname.endsWith('/export')) {
        await getPool().query(`INSERT INTO staff_access_log(institution_id,actor_id,area_id,role,permission,method,resource)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,[actor.institution_id,actor.id,area,actor.role,permission,request.method,new URL(request.url).pathname.slice(-250)]);
    }
    return actor;
}
export async function openSession(request:Request, area:PilotId) {
    checkOrigin(request);
    await consumeQuota(request,'staff-sign-in',12);
    const actor=await authenticate(request,area,true);
    const secret=makeStaffSecret(), seconds=8*60*60;
    await getPool().query('DELETE FROM staff_sessions WHERE expires_at<=now()');
    const credential=request.headers.get('authorization')!.slice('Bearer '.length);
    const inserted=await getPool().query(`INSERT INTO staff_sessions(token_hash,account_id,expires_at,credential_hash)
        SELECT $1,id,least(valid_until,now()+interval '8 hours'),token_hash FROM staff_accounts
        WHERE id=$2 AND token_hash=$3 AND revoked_at IS NULL AND valid_until>now()`,[staffHash(secret),actor.id,staffHash(credential)]);
    if(!inserted.rowCount) throw new RequestError('Staff access changed. Sign in with your current credential.',401);
    return {actor,cookie:sessionCookie(secret,seconds)};
}
export async function endSession(request:Request) {
    checkOrigin(request);
    const raw=cookieSecret(request);
    if(validStaffSecret(raw))await getPool().query('DELETE FROM staff_sessions WHERE token_hash=$1',[staffHash(raw)]);
}
