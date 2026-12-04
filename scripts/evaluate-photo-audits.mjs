// Compare frozen predictions with an independently adjudicated, consented label set.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { auditCues, parseAuditDecision } from '../lib/accessibility-audit.ts';

const classes = Object.keys(auditCues);
const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;
function index(rows, label) {
    if (!Array.isArray(rows) || rows.length === 0) throw Error(`Supply at least one ${label}.`);
    const map = new Map();
    for (const row of rows) {
        if (!row || typeof row.id !== 'string' || !/^[a-z\d][a-z\d_-]{0,63}$/i.test(row.id) || map.has(row.id)) throw Error(`Duplicate or invalid de-identified ${label} ID.`);
        map.set(row.id, row);
    }
    return map;
}

export function evaluateAudits(labels, predictions) {
    if (!labels || !predictions || !['authorized-field', 'synthetic-fixture'].includes(labels.kind)
        || !labels.dataset_id || labels.dataset_id !== predictions.dataset_id || labels.independently_labelled !== true
        || (labels.kind === 'authorized-field' && labels.authorized !== true) || typeof predictions.model !== 'string' || !predictions.model.trim()
        || typeof predictions.revision !== 'string' || !predictions.revision.trim()) throw Error('Supply matched dataset, permission, independent labels and frozen model revision.');
    const truth = index(labels.records, 'label'), output = index(predictions.records, 'prediction');
    if (truth.size !== output.size || [...truth.keys()].some(id => !output.has(id))) throw Error('Every evaluation image needs exactly one prediction, including abstentions.');
    const table = Object.fromEntries(classes.map(key => [key, {tp: 0, fp: 0, fn: 0}]));
    const reasons = {};
    let correct = 0, decided = 0, correctDecisions = 0, expectedAbstentions = 0, correctAbstentions = 0;
    for (const [id, row] of truth) {
        const label = row.expected;
        if (!classes.includes(label) && label !== 'abstain') throw Error(`Unexpected label for ${id}.`);
        const {cue, reason} = parseAuditDecision(output.get(id).decision);
        if (label === 'abstain') expectedAbstentions++;
        if (cue === null) {
            reasons[reason] = (reasons[reason] ?? 0) + 1;
            if (label === 'abstain') { correct++; correctAbstentions++; }
            else table[label].fn++;
        } else {
            decided++;
            if (cue === label) { correct++; correctDecisions++; table[cue].tp++; }
            else { table[cue].fp++; if (label !== 'abstain') table[label].fn++; }
        }
    }
    const n = truth.size;
    return {dataset_id: labels.dataset_id, dataset_kind: labels.kind, model: predictions.model, revision: predictions.revision, n,
        strict_accuracy: correct / n, selective_accuracy: ratio(correctDecisions, decided), coverage: decided / n,
        abstained: n - decided, abstention_rate: (n - decided) / n, abstentions_by_reason: reasons,
        expected_abstentions: expectedAbstentions, correct_abstentions: correctAbstentions,
        per_class: Object.fromEntries(Object.entries(table).map(([key, v]) => [key, {...v, support: v.tp + v.fn,
            precision: ratio(v.tp, v.tp + v.fp), recall: ratio(v.tp, v.tp + v.fn)}]))};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const args = process.argv.slice(2);
        if (args.length !== 4 || args[0] !== '--labels' || args[2] !== '--predictions') throw Error('Usage: node scripts/evaluate-photo-audits.mjs --labels labels.json --predictions predictions.json');
        const [labels, predictions] = await Promise.all([args[1], args[3]].map(async file => JSON.parse(await readFile(file, 'utf8'))));
        console.log(JSON.stringify(evaluateAudits(labels, predictions), null, 2));
    } catch (err) { console.error(err.message); process.exitCode = 1; }
}
