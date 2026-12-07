// Exercise the public resident flow with a fresh device profile and no external services.
import assert from 'node:assert/strict';
import { launchPilotBrowser, localPilotUrl } from './pilot-browser.mjs';

const base = localPilotUrl(process.argv[2]);
const browser = await launchPilotBrowser();
try {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await context.addInitScript(() => {
        if (!localStorage.getItem('townshipgo:prefs')) localStorage.setItem('townshipgo:prefs', JSON.stringify({ mapMode: '2d' }));
    });
    await context.route(url => url.protocol.startsWith('http') && url.origin !== new URL(base).origin, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    const workers = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('worker', worker => { if (worker.url().endsWith('/planning-entry.js')) workers.push(worker); });
    page.setDefaultTimeout(45_000);
    await page.clock.setFixedTime(new Date('2026-11-28T04:00:00Z'));
    // The first topology request fails on purpose. Retry uses the ordinary resident
    // button and must recover in both the static build and the PostGIS server.
    const isGraph = url => url.pathname.endsWith('/api/graph') || url.pathname.endsWith('/pilot/pasar-seni/graph.json');
    let graphRequests = 0;
    await page.route(isGraph, route => {
        graphRequests++;
        return graphRequests === 1 ? route.fulfill({ status: 503, json: { error: 'Synthetic test outage' } }) : route.continue();
    });
    await page.goto(base + '/resident/?area=pasar-seni', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Skip for now' }).click();
    const retry = page.getByRole('alert').getByRole('button', { name: 'Try again' });
    await retry.click();
    await retry.waitFor({ state: 'hidden' });
    assert.ok(graphRequests >= 2);
    await page.getByRole('button', { name: 'Text size and display settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Text and display' });
    await settings.getByRole('radio', { name: 'Normal', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(await settings.getByRole('radio', { name: 'Large', exact: true }).isChecked());
    await settings.getByRole('button', { name: 'Close' }).click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.tg[data-scale="large"]').waitFor();

    await page.getByRole('button', { name: /^From / }).click();
    const starts = page.getByRole('dialog', { name: 'Choose a starting point' });
    await starts.getByRole('list', { name: 'Mapped starting points' }).getByRole('button').first().click();
    // The live server refreshes hazards and observations after a tab resumes.
    // Static snapshots have no live poll. Neither case should need another graph.
    const initialGraphRequests = graphRequests;
    if ((await page.request.get(base + '/api/health')).ok()) {
        const refresh = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/api/walking-data'));
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await refresh;
    }
    assert.equal(workers.length, 0, 'Browsing the map and choosing a start should not initialise a routing worker.');
    await page.getByRole('combobox', { name: 'Find a place' }).fill('Central Market');
    await page.getByRole('option', { name: /^Central Market\b/ }).first().click();
    const start = page.getByRole('button', { name: 'Start walk', exact: true });
    await start.click();
    await page.locator('.tg[data-view="walk"]').waitFor();
    assert.equal(graphRequests, initialGraphRequests, 'A condition refresh on the same release downloaded topology again.');
    assert.ok(workers.length >= 1, 'The walk must use the shipped planner.');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
    console.log('Resident phone flow passed: first visit, failed map load and retry, keyboard text size, reload, mapped start, Central Market search and walk.');
} finally {
    await browser.close();
}
