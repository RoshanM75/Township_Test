import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import dotenv from 'dotenv';
import { LOCAL_DATABASE_URL } from '../lib/server/postgres.ts';
import { staffHash, validStaffSecret } from '../lib/server/staff-policy.ts';

dotenv.config({path:'.env.local',quiet:true});
test('staff provisioning claims a unique institution boundary and revokes stale credentials on rotation',async()=>{
    const admin=new pg.Pool({connectionString:process.env.DATABASE_URL || LOCAL_DATABASE_URL});
    const dbName='tg_staff_test_'+randomUUID().replaceAll('-','');
    const conn=new URL(process.env.DATABASE_URL || LOCAL_DATABASE_URL);
    conn.pathname='/'+dbName;
    const dir=await mkdtemp(join(tmpdir(),'tg-staff-'));
    const run=(...args)=>promisify(execFile)(process.execPath,['scripts/staff-access.mjs',...args],{env:{...process.env,DATABASE_URL:conn.href}});
    let db, created=false;
    try {
        await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
        db=new pg.Pool({connectionString:conn.href});
        await db.query(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
        await run('claim','campus','um-campus');
        await run('claim','campus','um-campus');
        await assert.rejects(run('claim','other','um-campus'),/already has a managing institution/);
        const first=join(dir,'first'),second=join(dir,'second');
        const issued=await run('issue','campus','auditor-01','reviewer','7',first);
        const token=(await readFile(first,'utf8')).trim();
        assert.equal(validStaffSecret(token),true);assert.ok(!issued.stdout.includes(token));
        assert.equal((await stat(first)).mode & 0o777,0o600);
        const before=(await db.query('SELECT * FROM staff_accounts')).rows[0];
        assert.equal(before.token_hash,staffHash(token));
        await db.query("INSERT INTO staff_sessions(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '4 hours')",[staffHash('synthetic-session'),before.id]);
        await run('issue','campus','auditor-01','surveyor','1',second);
        const after=(await db.query('SELECT * FROM staff_accounts')).rows[0];
        assert.equal(after.id,before.id);assert.notEqual(before.token_hash,after.token_hash);
        assert.equal(after.role,'surveyor');
        assert.equal((await db.query('SELECT count(*)::int n FROM staff_sessions')).rows[0].n,0);
        await run('revoke','campus','auditor-01');
        assert.ok((await db.query('SELECT revoked_at FROM staff_accounts')).rows[0].revoked_at);
        await db.query("INSERT INTO intake_quota VALUES('intake','expired',0,1)");
        await run('cleanup');
        assert.equal((await db.query('SELECT count(*)::int n FROM intake_quota')).rows[0].n,0);
    } finally {
        await db?.end();
        if(created) await admin.query('DROP DATABASE "'+dbName+'"');
        await admin.end();await rm(dir,{recursive:true,force:true});
    }
});
