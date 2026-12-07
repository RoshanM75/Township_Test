import 'server-only';
import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { getPool } from './postgres.ts';
import { RequestError } from './validation.ts';

// An institution may configure a header only if its private ingress overwrites it.
// The shared fallback ceiling works across application replicas without IP tracking.
const instanceKey = randomBytes(32);
export async function consumeQuota(request: Request, bucket: string, limit: number, account?: string) {
    const pool = getPool();
    async function count(subject: string, ceiling: number) {
        const result = await pool.query<{attempts:number}>(`
            INSERT INTO intake_quota(bucket,subject,window_start,attempts)
            VALUES($1,$2,floor(extract(epoch from now())/900),1)
            ON CONFLICT (bucket,subject) DO UPDATE SET
                attempts=CASE WHEN intake_quota.window_start=EXCLUDED.window_start
                    THEN LEAST(intake_quota.attempts+1,1000000) ELSE 1 END,
                window_start=EXCLUDED.window_start RETURNING attempts`, [bucket,subject]);
        if (result.rows[0].attempts > ceiling) throw new RequestError('Too many requests. Try again in 15 minutes.',429);
    }
    await count('all',limit * 12);
    const trusted = process.env.TOWNSHIP_CLIENT_IP_HEADER;
    const ip = trusted ? request.headers.get(trusted)?.trim() : null;
    if (account) await count(account,limit);
    else if (ip && isIP(ip)) {
        const digest = createHmac('sha256', instanceKey).update(ip).digest('hex');
        await count(digest,limit);
    }
}
