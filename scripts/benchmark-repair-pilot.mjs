// Offline CPU benchmark. Prices below are test units solely to exercise the
// portfolio calculation. They are never supplied to production UI or storage.
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { optimizeRepairs } from '../lib/repair-optimizer.ts';
import { repairCandidates } from '../lib/maintenance-impact.ts';
import { withMappedDetails } from '../lib/pilot-walking-details.ts';
import { loadPagesPilot } from './pilot-export.mjs';

const count = Number(process.argv[2] ?? 20);
if (!Number.isInteger(count) || count < 1 || count > 100 || process.argv.length > 3) {
    throw Error('Pass a trial count from 1 to 100.');
}
const bundle = await loadPagesPilot(fileURLToPath(new URL('../data/pasar-seni/bundle.json', import.meta.url)), 'pasar-seni');
const {edges, walking} = withMappedDetails(bundle.graph.edges, bundle.walking, bundle.context);
const origin = bundle.context.neighbourhoods.find(item => item.id === 'bangsar').start.coordinates;
const project = repairCandidates(edges, walking, []).find(item => item.target_id === '7332149513152' && item.kind === 'steps');
if (!project) throw Error('Archived Bangsar steps missing. Review the benchmark release.');
const model = {nodes: bundle.graph.nodes, edges, walking, hazards: []};
const request = {
    projects: [{scenario: project, cost: 1}], budget: 1, profiles: ['wheelchair'], minutes: 10,
    origins: [{id: 'bangsar', label: 'Bangsar mapped start', coordinates: origin}],
    departure_at: '2026-11-25T04:00:00Z', priority: 'essentials', essentialIds: [],
    essentialTypes: ['healthcare','transit','education','toilet','community','groceries'], controlledCrossings: false,
};
const elapsed = [];
for (let attempt = 0; attempt <= count; attempt++) {
    const start = performance.now();
    const result = optimizeRepairs(model,request);
    const duration = performance.now() - start;
    if (result.method !== 'exact' || result.winner.groups[0].before !== 11 || result.distinctGains !== 3) {
        throw Error('Archived output changed. Examine the scenario before comparing timings.');
    }
    if (attempt > 0) elapsed.push(duration);
}
const ordered = elapsed.toSorted((a,b) => a-b);
const rank = q => Number(ordered[Math.ceil(q*count)-1].toFixed(1));
console.log(JSON.stringify({
    workload: 'Bangsar single hypothetical repair; warm Node CPU, excluding archive loading',
    runtime: process.version, platform: process.platform, arch: process.arch, dataset: walking.dataset_id,
    measuredTrials: count, warmups: 1, p50Ms: rank(.5), p95Ms: rank(.95), minMs: rank(1/count), maxMs: rank(1),
    baselinePlaces: 11, modelledPlaces: 14, results: 'Network model only',
}, null, 2));
