import { apiError, json } from '@/lib/server/http';
import { getPool } from '@/lib/server/postgres';
import { requireReviewer } from '@/lib/server/reviewer';

export async function GET(request:Request) {
    try {
        const actor=await requireReviewer(request,'admin');
        const {rows}=await getPool().query(`SELECT l.id::text,l.occurred_at,a.display_name,l.role,l.permission,l.method,l.resource
            FROM staff_access_log l JOIN staff_accounts a ON a.id=l.actor_id AND a.institution_id=l.institution_id
            WHERE l.institution_id=$1 AND l.area_id=$2 ORDER BY l.occurred_at DESC,l.id DESC LIMIT 50`,[actor.institution_id,actor.area_id]);
        return json({entries:rows});
    } catch(error) { return apiError(error); }
}
