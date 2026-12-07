import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStaffSecret, permitted, staffHash, validStaffSecret } from '../lib/server/staff-policy.ts';

test('separate survey, verification, maintenance and institutional administration duties',()=>{
    assert.equal(permitted('surveyor','survey'),true);
    assert.equal(permitted('surveyor','verify'),false);
    assert.equal(permitted('reviewer','verify'),true);
    assert.equal(permitted('reviewer','maintain'),false);
    assert.equal(permitted('maintenance','maintain'),true);
    assert.equal(permitted('maintenance','verify'),false);
    assert.equal(permitted('admin','admin'),true);
    assert.equal(permitted('maintenance','admin'),false);
    assert.equal(permitted('resident','verify'),false);
});
test('personal and session credentials are independent high-entropy values; storage uses fixed-length digests',()=>{
    const token=makeStaffSecret();
    assert.equal(validStaffSecret(token),true);
    assert.equal(validStaffSecret('session'),false);
    assert.notEqual(token,makeStaffSecret());
    assert.match(staffHash(token),/^[a-f0-9]{64}$/);
    assert.notEqual(staffHash(token),token);
});
