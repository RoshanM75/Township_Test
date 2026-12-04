import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { auditDeviceReading, auditCues, parseAuditDecision, relatedAuditReports, suggestedChecks } from '../lib/accessibility-audit.ts';
import { auditServices, readAuditBytes, requestPhotoAudit, transcribeAuditNote, validateAuditJpeg, validateSpeechWav } from '../lib/server/audit-provider.ts';
import { resolveAuditTarget } from '../lib/audit-target.ts';
import { evaluateAudits } from '../scripts/evaluate-photo-audits.mjs';

const fixture = name => readFile(new URL(`./fixtures/photo-audit/${name}`, import.meta.url));
const jpeg = await fixture('synthetic-plain-tile.jpg');
const labels = JSON.parse(await fixture('synthetic-labels.json')), predictions = JSON.parse(await fixture('synthetic-predictions.json'));
const settings = {FOUNDRY_ENDPOINT: 'https://fixture.openai.azure.com', FOUNDRY_API_KEY: 'test-only', FOUNDRY_DEPLOYMENT: 'fixture-vision'};

test('structured decisions allow only enumerated visible cues, with no measured values or free-text assertions', () => {
    assert.deepEqual(parseAuditDecision({cue: 'steps', reason: 'clear_view'}), {cue: 'steps', reason: 'clear_view'});
    for (const bad of [{cue: 'ramp slope 5%', reason: 'clear_view'}, {cue: 'steps', reason: 'clear_view', verified: true}, {cue: null, reason: 'clear_view'}, {}, null])
        assert.throws(() => parseAuditDecision(bad));
    assert.equal(parseAuditDecision({cue: 'steps', reason: 'poor_view'}).cue, null);
    assert.equal(auditDeviceReading({kind: 'blocked', label: 'a footpath covered in water', confident: true}).cue, 'pooling_water');
    assert.equal(auditDeviceReading({kind: 'no_ramp', confident: false}).cue, null);
    assert.equal(auditDeviceReading({kind: null, label: 'a selfie or portrait of a person'}).reason, 'identifying_details');
    assert.ok(Object.values(auditCues).every(c => !('attributes' in c) && !('verified' in c)));
    assert.ok(suggestedChecks('kerb_edge', 'crossing').some(field => field.key === 'kerb_height_m'));
    assert.ok(!suggestedChecks('kerb_edge', 'path').some(field => field.key === 'kerb_height_m'));
    assert.ok(suggestedChecks('steps', 'entrance').some(field => field.key === 'step_free'));
});

test('related reports require the same target and kind and an open, undismissed case', () => {
    const base = {id: 1, edge_id: 22, kind: 'blocked'};
    const list = [base, {...base, id: 2, status: 'fixed'}, {...base, id: 3, asset_id: '4'}, {...base, id: 4, edge_id: 23}, {...base, id: 5, dismissed_at: '2026-12-01'}, {...base, id: 6, kind: 'no_ramp'}];
    assert.deepEqual(relatedAuditReports(list, 22, null, 'blocked').map(r => r.id), [1]);
    assert.deepEqual(relatedAuditReports(list, 22, '4', 'blocked').map(r => r.id), [3]);
});

test('survey links bind to the requested mapped target and matching dataset', () => {
    const edge = {id: 14, geometry: [[101, 3],[101.01, 3]]}, graph = {edges: new Map([[14, edge]])};
    const asset = {id: '322', lat: 3, lng: 101, source: 'survey'}, data = {dataset_id: 'UM-release', assets: [asset]};
    const go = query => resolveAuditTarget(new URLSearchParams(query), graph, data);
    assert.equal(go('auditEdge=14&auditDataset=UM-release').edge, edge);
    assert.equal(go('auditAsset=322').asset, asset);
    for (const query of ['auditEdge=14&auditAsset=322','auditEdge=14&auditDataset=older','auditEdge=15','auditEdge=0014','auditAsset=err']) assert.equal(go(query), null);
});

test('photo intake requires explicit consent, a bounded stream and metadata-free JPEG', async () => {
    const request = (bytes, consent = true, type = 'image/jpeg') => new Request('http://localhost/audit', {method:'POST', body:bytes,
        headers: {'Content-Type':type, ...(consent ? {'x-audit-consent':'send-this-file-v1'} : {})}});
    assert.deepEqual(await readAuditBytes(request(jpeg), 'image/jpeg'), jpeg);
    await assert.rejects(readAuditBytes(request(jpeg, false), 'image/jpeg'), /Confirm sharing/);
    await assert.rejects(readAuditBytes(request(jpeg, true, 'image/png'), 'image/jpeg'), /Unsupported/);
    await assert.rejects(readAuditBytes(request(Buffer.alloc(260001)), 'image/jpeg'), /too large/);
    for (const marker of [0xe1, 0xed, 0xfe]) assert.throws(() => validateAuditJpeg(Buffer.concat([jpeg.subarray(0, 2),Buffer.from([0xff,marker,0,5,1,2,3]),jpeg.subarray(2)])), /metadata/);
    assert.throws(() => validateAuditJpeg(Buffer.from('not an image')));
    assert.throws(() => validateSpeechWav(jpeg));
});

test('Foundry adapter uses an allowlisted resource, strips location context and validates the actual model envelope', async () => {
    for (const endpoint of ['http://not-azure.local', 'https://valid.openai.azure.com.other.example', 'https://valid.openai.azure.com/path']) assert.equal(auditServices({...settings, FOUNDRY_ENDPOINT:endpoint}).foundry, null);
    const resp = async (url, options) => {
        assert.equal(url.href, 'https://fixture.openai.azure.com/openai/v1/chat/completions');
        assert.equal(options.redirect, 'error');
        const body = JSON.parse(options.body);
        assert.equal(body.store, false);
        assert.equal(body.response_format.json_schema.strict, true);
        assert.ok(!('location' in body) && !('user' in body));
        return Response.json({choices:[{finish_reason:'stop', message:{content:'{"cue":"exposed_path","reason":"clear_view"}'}}]});
    };
    assert.equal((await requestPhotoAudit(jpeg, settings, resp)).cue, 'exposed_path');
    for (const result of [{choices:[]}, {choices:[{finish_reason:'length', message:{content:'{}'}}]},
        {choices:[{finish_reason:'stop', message:{content:'{"verified":true,"gradient":5}'}}]}])
        await assert.rejects(requestPhotoAudit(jpeg, settings, async () => Response.json(result)), /Describe the issue/);
    await assert.rejects(requestPhotoAudit(jpeg, {}, async () => { throw Error('Unexpected cloud call'); }), /on-device assistance or describe/);
    await assert.rejects(transcribeAuditNote(Buffer.alloc(1), 'en-MY', {}, async () => {throw Error('Unexpected speech call');}), /Type your observation/);
});

test('synthetic metric arithmetic penalizes abstention on a labelled issue and counts incorrect positive decisions', () => {
    const result = evaluateAudits(labels, predictions);
    assert.equal(result.dataset_kind, 'synthetic-fixture');
    assert.equal(result.strict_accuracy, 2/4);
    assert.equal(result.selective_accuracy, 1/2);
    assert.equal(result.abstention_rate, 2/4);
    assert.equal(result.per_class.obstruction.fp, 1);
    assert.equal(result.per_class.pooling_water.fn, 1);
    assert.equal(result.per_class.kerb_edge.fn, 1);
    assert.equal(result.per_class.steps.precision, 1);
    assert.equal(result.per_class.uneven_paving.recall, null);
    assert.throws(() => evaluateAudits({...labels, kind:'authorized-field', authorized:false}, predictions), /permission/);
    assert.throws(() => evaluateAudits(labels, {...predictions, records:predictions.records.slice(1)}), /Every evaluation/);
    assert.throws(() => evaluateAudits(labels, {...predictions, records:[...predictions.records,predictions.records[0]]}), /Duplicate/);
});

test('on-device auditing abstains when the classifier omits a label or returns an invalid score', async () => {
    const {PHOTO_PROMPTS, readCompletePhotoScores} = await import('../lib/photo-hazard.ts');
    const scores = PHOTO_PROMPTS.map(prompt => ({label:prompt.label, score: prompt.label === 'stairs with no ramp for wheelchairs' ? .85 : .005}));
    assert.equal(auditDeviceReading(readCompletePhotoScores(scores)).cue, 'steps');
    assert.throws(() => readCompletePhotoScores(scores.slice(1)), /Incomplete/);
    assert.throws(() => readCompletePhotoScores([...scores.slice(1), scores[1]]), /Incomplete/);
    assert.throws(() => readCompletePhotoScores([{...scores[0],score:1.2}, ...scores.slice(1)]), /Incomplete/);
});

test('voice accepts canonical mono PCM and returns an editable transcript for the chosen language', async () => {
    const bytes = Buffer.alloc(32044);
    bytes.write('RIFF',0); bytes.writeUInt32LE(bytes.length - 8,4); bytes.write('WAVEfmt ',8);
    bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22); bytes.writeUInt32LE(16000,24);
    bytes.writeUInt32LE(32000,28); bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34); bytes.write('data',36);
    bytes.writeUInt32LE(bytes.length-44,40);
    validateSpeechWav(bytes);
    const regions = {AZURE_SPEECH_KEY:'fixture',AZURE_SPEECH_REGION:'southeastasia'};
    const transcript = await transcribeAuditNote(bytes, 'ms-MY', regions, async(url, options) => {
        assert.equal(url.hostname,'southeastasia.stt.speech.microsoft.com');
        assert.equal(url.searchParams.get('language'),'ms-MY');
        assert.equal(options.body.length,bytes.length);
        return Response.json({RecognitionStatus:'Success', DisplayText:'Uji transkripsi.'});
    });
    assert.equal(transcript,'Uji transkripsi.');
    await assert.rejects(transcribeAuditNote(bytes,'xx-XX',regions,async() => assert.fail()), /Select English/);
    await assert.rejects(transcribeAuditNote(bytes,'en-MY',regions,async() => Response.json({RecognitionStatus:'NoMatch'})), /No usable transcript/);
    bytes.writeUInt32LE(48000,24);
    assert.throws(() => validateSpeechWav(bytes));
    assert.throws(() => validateSpeechWav(Buffer.alloc(44 + 16000*2*16)));
});
