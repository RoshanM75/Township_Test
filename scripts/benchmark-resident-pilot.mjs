// This fixed public journey measures the planner used by the resident and offline apps.
// Archive loading, the map renderer, GPS and network latency are outside the timed section.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { dispatchPlan } from '../lib/planning-dispatch.ts';
import { withMappedDetails } from '../lib/pilot-walking-details.ts';
import { DEFAULT_NEEDS } from '../lib/walking.ts';
import { loadPagesPilot } from './pilot-export.mjs';

const trials = Number(process.argv[2] ?? 15);
assert.ok(Number.isInteger(trials) && trials >= 1 && trials <= 100, 'Choose 1 to 100 timed searches.');
const archive = fileURLToPath(new URL('../data/pasar-seni/bundle.json', import.meta.url));
const { graph, walking, context } = await loadPagesPilot(archive, 'pasar-seni');
const mapped = withMappedDetails(graph.edges, walking, context);
const snapshot = { nodes: graph.nodes, ...mapped, hazards: [] };
const destination = mapped.walking.assets.find(asset => asset.id === '2567242950187');
assert.equal(destination?.name, 'Central Market');
const command = { type: 'journey', input: {
    origin: context.origin.coordinates, destination, profile: 'senior',
    needs: DEFAULT_NEEDS, departure_at: '2026-11-28T04:00:00Z',
} };
const durations = [];
let signature;
for (let run = 0; run <= trials; run++) {
    const start = performance.now();
    const plan = dispatchPlan(snapshot, command);
    const elapsed = performance.now() - start;
    assert.ok(plan.recommended);
    const digest = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
    if (run === 0) signature = digest;
    else {
        assert.equal(digest, signature, 'Route, evidence or recommendation changed between trials.');
        durations.push(elapsed);
    }
}
durations.sort((a, b) => a - b);
const percentile = q => Number(durations[Math.ceil(q * trials) - 1].toFixed(1));
console.log(JSON.stringify({ journey: 'Pasar Seni walking start to Central Market', profile: command.input.profile,
    dataset: walking.dataset_id, edges: mapped.edges.length, runtime: process.version, trials, warmups: 1,
    p50Ms: percentile(.5), p95Ms: percentile(.95), resultSha256: signature }, null, 2));
