import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlannerClient } from '../lib/planner-client.ts';
import { dispatchPlan } from '../lib/planning-dispatch.ts';
import { nodes, edges, data, input } from './helpers/journey-fixture.mjs';

const snapshot = { nodes, edges, walking: data(), hazards: [] };
const command = { type: 'journey', input: input({ require_rests: true }), modes: ['direct'] };

function installWorker(t) {
    const instances = [];
    const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
    class FakeWorker {
        messages = [];
        terminated = false;
        constructor() { instances.push(this); }
        postMessage(message) { this.messages.push(message); }
        terminate() { this.terminated = true; }
    }
    Object.defineProperty(globalThis, 'Worker', { configurable: true, value: FakeWorker });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'Worker', original);
        else delete globalThis.Worker;
    });
    return instances;
}

test('a closed panel uses no worker and simultaneous searches share one graph copy', async t => {
    const workers = installWorker(t);
    const client = createPlannerClient(snapshot, '/worker.js');
    assert.equal(workers.length, 0);
    const first = client.run(command);
    const second = client.run(command);
    assert.equal(workers.length, 1);
    const [init, a, b] = workers[0].messages;
    assert.equal(init.snapshot, snapshot);
    assert.deepEqual(workers[0].messages.map(m => m.type), ['initialise', 'run', 'run']);
    workers[0].onmessage({ data: { id: b.id, result: 'second' } });
    workers[0].onmessage({ data: { id: a.id, result: 'first' } });
    assert.deepEqual(await Promise.all([first, second]), ['first', 'second']);
    client.close();
    assert.ok(workers[0].terminated);
    await assert.rejects(client.run(command), /replaced/);
});

test('a broken worker replays pending commands locally with the same evidence and rest requirements', async t => {
    const workers = installWorker(t);
    const client = createPlannerClient(snapshot, '/missing.js');
    const result = client.run(command);
    const invalid = client.run({ type: 'errands', input: command.input });
    workers[0].onerror();
    const expected = dispatchPlan(snapshot, command);
    assert.deepEqual(await result, expected);
    await assert.rejects(invalid, /errands/);
    assert.deepEqual(await client.run(command), expected);
    assert.ok(workers[0].terminated);
    assert.equal(workers.length, 1);
    client.close();
});

test('replacing a snapshot rejects pending searches even while their fallback is loading', async t => {
    const workers = installWorker(t);
    const client = createPlannerClient(snapshot, '/worker.js');
    const pending = client.run(command);
    workers[0].onmessageerror();
    client.close();
    await assert.rejects(pending, /replaced/);
    assert.equal(workers[0].onmessage, null);
});
