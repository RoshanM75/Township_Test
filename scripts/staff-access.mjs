// Operator-run database provisioning. This command never writes a secret to the repo.
import { open } from 'node:fs/promises';
import dotenv from 'dotenv';
import { getPool, closePool } from '../lib/server/postgres.ts';
import { isPilot } from '../lib/pilots.ts';
import { makeStaffSecret, STAFF_ROLES, staffHash } from '../lib/server/staff-policy.ts';

dotenv.config({path:'.env.local',quiet:true});
const [command,...args]=process.argv.slice(2);
const usage='Use claim <institution> <pilot>, issue <institution> <staff-alias> <role> <days> <new-private-file>, revoke <institution> <staff-alias>, or cleanup.';
const pool=getPool();
let output;
let transaction=false;
let client;
try {
    client=await pool.connect();
    if(command==='cleanup' && !args.length){
        await client.query('DELETE FROM staff_sessions WHERE expires_at<=now()');
        await client.query('DELETE FROM intake_quota WHERE window_start < floor(extract(epoch from now())/900)-96');
        console.log('Expired sessions and rate-limit buckets removed.');
    }else {
        const [institution,value,role,days,path]=args;
        if(!institution || !/^[a-z0-9-]{1,60}$/.test(institution))throw Error(usage);
        await client.query('BEGIN');transaction=true;
        if(command==='claim' && args.length===2 && isPilot(value)){
            await client.query('INSERT INTO staff_institutions(id) VALUES($1) ON CONFLICT DO NOTHING',[institution]);
            await client.query('INSERT INTO staff_areas(area_id,institution_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[value,institution]);
            const claim=await client.query('SELECT institution_id FROM staff_areas WHERE area_id=$1',[value]);
            if(claim.rows[0].institution_id!==institution)throw Error('This pilot already has a managing institution.');
        }else if(command==='issue' && args.length===5 && value.trim() && value.length<=80 && STAFF_ROLES.includes(role)
            && /^[1-9][0-9]?$/.test(days) && Number(days)<=90){
            const token=makeStaffSecret();
            output=await open(path,'wx',0o600);
            await client.query(`INSERT INTO staff_accounts(institution_id,display_name,role,token_hash,valid_until)
                VALUES($1,$2,$3,$4,now()+make_interval(days=>$5::integer))
                ON CONFLICT(institution_id,display_name) DO UPDATE SET role=EXCLUDED.role,token_hash=EXCLUDED.token_hash,
                    valid_until=EXCLUDED.valid_until,revoked_at=NULL`,[institution,value,role,staffHash(token),Number(days)]);
            await client.query(`DELETE FROM staff_sessions s USING staff_accounts a WHERE s.account_id=a.id AND a.institution_id=$1 AND a.display_name=$2`,[institution,value]);
            await output.writeFile(token+'\n'); await output.sync();
        }else if(command==='revoke' && args.length===2){
            const account=await client.query('UPDATE staff_accounts SET revoked_at=now() WHERE institution_id=$1 AND display_name=$2 RETURNING id',[institution,value]);
            if(!account.rowCount)throw Error('Staff account was not found.');
            await client.query('DELETE FROM staff_sessions WHERE account_id=$1',[account.rows[0].id]);
        }else throw Error(usage);
        await client.query('COMMIT');transaction=false;
        console.log(command==='issue'?'Individual credential saved to the new private file.':'Staff access updated.');
    }
} catch(e) {
    if(transaction && client) await client.query('ROLLBACK');
    console.error('Staff access operation failed:', e.code || e.message);
    process.exitCode=1;
} finally {
    await output?.close(); client?.release(); await closePool();
}
