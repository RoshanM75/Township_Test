// Optional browser QA. Provide your installed Playwright and a local static preview.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadCurrentPilot } from './osm-release-selection.mjs';

const base = process.env.AUDIT_PREVIEW_URL || 'http://127.0.0.1:4173/Township_Test';
if (!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname)) throw Error('Run against a local static preview.');
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({headless: true,
    ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
try {
    const pilot = await loadCurrentPilot('um-campus');
    const edge = pilot.graph.edges.find(e => e.geometry.length >= 2 && e.kind !== 'steps');
    assert.ok(edge);
    const context = await browser.newContext({viewport: {width: 360, height: 800}, isMobile:true, hasTouch:true});
    await context.addInitScript(() => {
        localStorage.setItem('townshipgo:walking-profile:v1',JSON.stringify({version:1,status:'complete',settings:{profile:'everyday',needs:{max_slope_pct:20,budget_min:90}}}));
        localStorage.setItem('townshipgo:prefs',JSON.stringify({mapMode:'2d',reduceMotion:true}));
    });
    const page = await context.newPage();
    const failures = [], apiCalls = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('request', req => {if (req.url().includes('/api/audit-assistance')) apiCalls.push(req.url());});
    page.setDefaultTimeout(45000);
    await page.goto(`${base}/resident/?area=um-campus&auditEdge=${edge.id}&auditDataset=${pilot.walking.dataset_id}`, {waitUntil:'domcontentloaded'});
    const sheet = page.getByRole('dialog', {name:'Report a problem'});
    await sheet.waitFor();
    assert.equal(await sheet.getByRole('button', {name:'Save report', exact:true}).isDisabled(), true);
    await context.setOffline(true);
    const input = sheet.locator('input[type=file]');
    await input.setInputFiles(fileURLToPath(new URL('../tests/fixtures/photo-audit/synthetic-plain-tile.jpg',import.meta.url)));
    await sheet.getByRole('button', {name:'Suggest checks on this device'}).click();
    await sheet.getByText('Photo assistance is unavailable.',{exact:false}).waitFor();
    assert.equal(await sheet.getByRole('button', {name:'Save report', exact:true}).isDisabled(), true);
    await sheet.locator('label').filter({has: page.locator('input[value="blocked"]')}).click();
    await sheet.getByRole('textbox', {name:'Notes (optional)'}).fill('Synthetic browser test observation.');
    await sheet.getByRole('button', {name:'Save report', exact:true}).click();
    const history = page.getByRole('dialog', {name:'Report history'});
    await history.getByText('Synthetic browser test observation.',{exact:true}).waitFor();
    const records = await page.evaluate(() => JSON.parse(localStorage.getItem('townshipgo:hazards:v1:um-campus') || '[]'));
    assert.equal(records.length,1);
    assert.equal(records[0].edge_id, edge.id);
    assert.ok(!records[0].photo);
    // Only this branch substitutes synthetic inference. It tests acceptance and retention, not model performance.
    await context.setOffline(false);
    await context.route('https://cdn.jsdelivr.net/npm/@huggingface/transformers@*/dist/transformers.min.js', route => route.fulfill({
        status: 200, contentType: 'text/javascript', headers: {'Access-Control-Allow-Origin':'*'},
        body: `export async function pipeline() { return async (_image, labels) => labels.map(label => ({label,
            score: label === 'a flooded footpath covered in water' ? .9 : .003})); }`,
    }));
    await page.reload({waitUntil:'domcontentloaded'});
    await sheet.waitFor();
    await input.setInputFiles(fileURLToPath(new URL('../tests/fixtures/photo-audit/synthetic-plain-tile.jpg',import.meta.url)));
    await sheet.getByRole('textbox', {name:'Notes (optional)'}).fill('Reporter supplied their own description.');
    await sheet.getByRole('button', {name:'Suggest checks on this device'}).click();
    const accept = sheet.getByRole('button', {name:'Use in editable report'});
    await accept.waitFor();
    assert.equal(await sheet.getByRole('button',{name:'Save report',exact:true}).isDisabled(), true);
    await accept.click();
    assert.equal(await sheet.getByRole('textbox', {name:'Notes (optional)'}).inputValue(), 'Reporter supplied their own description.');
    await sheet.getByText('Possibly related at this location').waitFor();
    await sheet.getByRole('checkbox', {name:'Keep a photo copy', exact:false}).check();
    await sheet.getByRole('button', {name:'Save report', exact:true}).click();
    await history.getByRole('button', {name:'Remove device photo'}).click();
    const retained = await page.evaluate(() => JSON.parse(localStorage.getItem('townshipgo:hazards:v1:um-campus') || '[]'));
    assert.equal(retained.length,2);
    assert.ok(retained.every(record => !record.photo));
    assert.equal(retained[0].description, 'Photo-assisted (on-device model), reviewed by reporter. Reporter supplied their own description.');
    assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
    assert.deepEqual(apiCalls, []);
    assert.deepEqual(failures, []);
    console.log('PASS · mobile survey deep link, offline manual fallback, explicit synthetic AI draft acceptance, duplicate hint, consented device photo removal, no cloud calls.');
} finally { await browser.close(); }
