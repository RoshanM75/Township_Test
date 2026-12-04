import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { loadPagesPilot } from './pilot-export.mjs';
import { withMappedDetails } from '../lib/pilot-walking-details.ts';
import { detailedCatchment, repairCandidates, simulateRepair } from '../lib/maintenance-impact.ts';

// Deliberately pinned. A new graph ID must be reviewed before changing the case study.
export async function bangsarDemonstration() {
    const bundle = await loadPagesPilot(fileURLToPath(new URL('../data/pasar-seni/bundle.json', import.meta.url)), 'pasar-seni');
    const { edges, walking } = withMappedDetails(bundle.graph.edges, bundle.walking, bundle.context);
    const origin = bundle.context.neighbourhoods.find(n => n.id === 'bangsar').start.coordinates;
    const edge = edges.find(e => e.id === 7332149513152 && e.has_steps && e.osm_way_id === 765449765);
    if (!edge || walking.verifications.length) throw Error('Review the pinned archive and field evidence before regenerating this demo.');
    const request = { origin, departure_at: '2026-11-25T04:00:00Z', profile: 'wheelchair', minutes: 10 };
    const project = repairCandidates(edges, walking, []).find(s => s.kind === 'steps' && s.target_id === String(edge.id));
    const alternative = simulateRepair(walking, edges, [], { ...project, proposal: { slope_pct: 8 } }, request.departure_at);
    const run = (paths, data, hazards) => detailedCatchment(bundle.graph.nodes, paths, data, hazards, request, undefined, true);
    const before = run(edges, walking, []), after = run(alternative.edges, alternative.data, alternative.hazards);
    const gained = [...after.destinations.values()].filter(p => !before.destinations.has(p.id)).map(p => {
        const asset = walking.assets.find(a => a.id === p.id);
        return { id: p.id, name: p.name, minutes: Math.ceil(p.minutes), position: [asset.lng, asset.lat] };
    }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
    // Project mapped coordinates into one shared north-up view so a layer switch cannot change the scale.
    const points = [...after.lines.flat(), ...before.lines.flat(), ...gained.map(p => p.position), ...edge.geometry, [origin[1], origin[0]]];
    const longitudeScale = Math.cos(origin[0] * Math.PI / 180);
    const xy = ([x, y]) => [(x - origin[1]) * longitudeScale, origin[0] - y];
    const coords = points.map(xy);
    const bounds = [Math.min(...coords.map(p => p[0])), Math.min(...coords.map(p => p[1])), Math.max(...coords.map(p => p[0])), Math.max(...coords.map(p => p[1]))];
    const scale = Math.min(500 / (bounds[2] - bounds[0]), 300 / (bounds[3] - bounds[1]));
    const screen = (p) => xy(p).map((v, i) => Math.round(10 * ((v - (bounds[i] + bounds[i + 2]) / 2) * scale + [270, 170][i])) / 10);
    const path = (lines) => lines.map(line => 'M' + line.map(p => screen(p).join(' ')).join('L')).join('');
    const beforeLines = new Set(before.lines.map(l => JSON.stringify(l)));
    const visible = (p) => { const [x, y] = screen(p); return x >= 0 && x <= 540 && y >= 0 && y <= 340; };
    return {
        dataset: bundle.context.dataset_id, edge: edge.id, osmWay: edge.osm_way_id, departure: request.departure_at,
        before: before.destinations.size, after: after.destinations.size, verifiedRecords: walking.verifications.length,
        backdrop: path(edges.filter(e => e.geometry.some(visible)).map(e => e.geometry)),
        reachable: path(before.lines), gainedLines: path(after.lines.filter(l => !beforeLines.has(JSON.stringify(l)))),
        barrier: path([edge.geometry]), barrierPoint: screen(edge.geometry[0]), origin: screen([origin[1], origin[0]]),
        places: gained.map(({position, ...place}) => ({ ...place, point: screen(position) })),
    };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const demo = await bangsarDemonstration();
    await writeFile(new URL('../data/demonstration/bangsar.json', import.meta.url), JSON.stringify(demo) + '\n');
    console.log('Bangsar archived case:', demo.before, '→', demo.after, 'mapped places');
}
