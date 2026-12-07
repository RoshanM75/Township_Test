import assert from 'node:assert/strict';
import test from 'node:test';
import { pollWhileVisible } from '../lib/visible-poll.ts';

test('a slow feed refreshes once when overdue and stops when the screen closes', async t => {
    const page = new EventTarget();
    page.hidden = true;
    const timers = new Map();
    let serial = 0;
    let now = 100;
    t.mock.method(Date, 'now', () => now);
    // Isolated from real browser timers so even a very slow CI runner exercises the same sequence.
    for (const [name, value] of Object.entries({
        document: page,
        window: {
            setTimeout(callback, delay) { timers.set(++serial, { callback, delay }); return serial; },
            clearTimeout(id) { timers.delete(id); },
        },
    })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, name, previous);
            else delete globalThis[name];
        });
    }
    const calls = [];
    const dispose = pollWhileVisible(1000, signal => new Promise(resolve => calls.push({ signal, resolve })));
    const show = hidden => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')); };
    assert.equal(calls.length, 0);
    show(false);
    show(true);
    show(false);
    assert.equal(calls.length, 1);
    calls[0].resolve();
    await Promise.resolve();
    assert.equal([...timers.values()][0].delay, 1000);
    now += 300;
    show(false);
    assert.equal([...timers.values()][0].delay, 700);
    show(true);
    assert.equal(timers.size, 0);
    now += 2000;
    show(false);
    assert.equal(calls.length, 2);
    dispose();
    assert.equal(calls[1].signal.aborted, true);
    calls[1].resolve();
    await Promise.resolve();
    show(false);
    assert.equal(timers.size, 0);
    assert.equal(calls.length, 2);
});
