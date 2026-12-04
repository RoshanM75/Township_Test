import assert from 'node:assert/strict';

/** Uses the existing browser, viewport and local preview selected by the UI suite.
 * Budget inputs are test values and enter only the browser's scenario state. */
export async function checkRepairPackages(page, base) {
    await page.goto(base + '/dashboard/?area=pasar-seni&demo=bangsar&section=impact', {waitUntil:'domcontentloaded'});
    const panel = page.getByRole('region', {name:'Budget and repair packages'});
    await panel.waitFor({timeout:50000});
    assert.equal(await page.getByRole('combobox',{name:/^Starting point/}).inputValue(), 'bangsar');
    assert.equal(await page.getByRole('combobox',{name:/^Walking requirements/}).inputValue(), 'wheelchair');
    assert.equal(await page.getByLabel('Scenario time (Malaysia)').inputValue(), '2026-11-25T12:00');

    const run = panel.getByRole('button',{name:'Find the best repair package'});
    const budget = panel.getByLabel('Available budget (MYR)');
    assert.ok(await run.isDisabled());
    await budget.fill('1000.00');
    const price = panel.getByPlaceholder('Unknown cost');
    assert.equal(await price.count(), 1);
    await price.fill('1000.00');
    await run.click();
    await panel.getByRole('heading',{name:'Recommended package'}).waitFor({timeout:120000});
    const text = await panel.innerText();
    assert.match(text,/3 distinct newly reachable places/);
    assert.match(text,/Current map · 11 reachable/);
    assert.match(text,/With proposed work · 14 reachable/);
    assert.match(text,/Exact search/);
    assert.match(text,/2 packages evaluated/);
    assert.equal(await panel.locator('canvas').count(), 2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1));
    await panel.getByText('Newly reachable places (3)').click();
    await panel.getByText(/Klinik Pergigian Bandar/).waitFor();

    await budget.fill('999.99');
    assert.equal(await panel.getByRole('heading',{name:'Recommended package'}).count(), 0);
    await run.click();
    await panel.getByText('Keep the budget unallocated',{exact:true}).waitFor({timeout:120000});
    assert.match(await panel.innerText(), /Above budget individually/);
    console.log('Bangsar package, geographic comparison and budget exclusion passed at',page.viewportSize().width,'px.');
}
