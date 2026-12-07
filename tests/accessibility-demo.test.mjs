import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bangsarDemonstration } from '../scripts/build-accessibility-demo.mjs';

test('the public Bangsar demonstration reproduces all gains and map layers from the pinned walking archive', async () => {
    const published = JSON.parse(await readFile(new URL('../data/demonstration/bangsar.json', import.meta.url), 'utf8'));
    const recomputed = await bangsarDemonstration();
    assert.deepEqual(published, recomputed);
    assert.ok(recomputed.after > recomputed.before);
    assert.equal(recomputed.after - recomputed.before, recomputed.places.length);
    assert.ok(recomputed.gainedLines && recomputed.reachable);
    assert.equal(recomputed.verifiedRecords, 0);
});
