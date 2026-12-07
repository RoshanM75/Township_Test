// Run against an already-built local server or Pages preview. No data is submitted.
import assert from 'node:assert/strict';
import { checkRepairPackages } from './check-repair-package-ui.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = (process.argv[2] || 'http://127.0.0.1:4173/Township_Test').replace(/\/$/, '');
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) throw Error('Run this check against a local test build.');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
try {
    for (const width of [320, 390, 1280]) {
        const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
        const page = await context.newPage();
        const uncaught = [];
        page.on('pageerror', error => uncaught.push(error.message));
        await page.goto(base + '/', { waitUntil: 'networkidle' });
        await page.getByRole('link', { name: /For residents.*Plan my walk/ }).waitFor();
        const organizations = page.getByRole('link', { name: /For organizations.*Compare repair packages/ });
        assert.match(await organizations.getAttribute('href'), /view=impact/);
        await page.getByRole('link', { name: /Explore the Bangsar study/ }).click();
        await page.waitForURL(/\/demonstration\/?$/);
        await page.getByRole('heading', { name: 'What could one step-free connection change?' }).waitFor();
        const before = page.getByRole('button', { name: 'Mapped network' });
        const after = page.getByRole('button', { name: 'With proposed link' });
        await before.waitFor();
        await before.focus();
        await page.keyboard.press('Tab');
        assert.equal(await after.evaluate(element => element === document.activeElement), true);
        await page.keyboard.press('Enter');
        await page.getByText('14 mapped places', { exact: true }).waitFor();
        await page.getByText('Klinik Pergigian Bandar', { exact: true }).waitFor();
        assert.equal(await after.getAttribute('aria-pressed'), 'true');
        await before.click();
        await page.getByText('11 mapped places', { exact: true }).filter({ visible: true }).waitFor();
        assert.equal(await page.getByText('Klinik Pergigian Bandar', { exact: true }).count(), 0);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Study overflows at ' + width);
        if (width !== 390) await checkRepairPackages(page, base);
        assert.deepEqual(uncaught, []);
        await context.close();
        console.log('Homepage entry points and keyboard-accessible Bangsar study passed at', width, 'px.');
    }
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    await page.goto(base + '/offline-neighbourhoods.html?area=pasar-seni');
    const name = 'Pasar Seni & Masjid Jamek';
    const card = page.locator('#available-list article').filter({ has: page.getByRole('heading', { name, exact: true }) });
    await card.getByRole('button', { name: /Download/ }).click();
    await page.locator('#planner-view:not([hidden])').waitFor();
    await page.getByRole('button', { name: '← My downloads' }).click();
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#saved-list article').filter({ has: page.getByRole('heading', { name, exact: true }) })
        .getByRole('button', { name: 'Open downloaded map' }).click();
    await page.locator('#place-search').fill('Central Market');
    const option = page.locator('#destination option').filter({hasText:/^Central Market ·/}).first();
    await option.waitFor({state:'attached'});
    await page.locator('#destination').selectOption(await option.getAttribute('value'));
    await page.getByText('Walking preferences & trip time', { exact: true }).click();
    await page.locator('#departure').fill('2026-11-28T12:00');
    await page.locator('#budget').selectOption('60');
    await page.getByRole('button',{name:'Find routes offline'}).click();
    await page.getByRole('heading',{name:'Your offline route options'}).waitFor();
    assert.ok(await page.locator('.route-choice').count());
    console.log('Downloaded Central KL neighbourhood opened and routed to Central Market while offline.');
} finally {
    await browser.close();
}
