// Optional QA for the institutional server or static Pages build, using an installed Playwright.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base=process.env.SURVEY_PREVIEW_URL || 'http://127.0.0.1:4173/Township_Test';
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname))throw Error('Use a local preview.');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try {
    const context=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:320,height:740},acceptDownloads:true});
    await context.addInitScript(()=>{
        localStorage.setItem('townshipgo:walking-profile:v1',JSON.stringify({version:1,status:'complete',settings:{profile:'everyday',needs:{max_slope_pct:20,budget_min:90}}}));
        localStorage.setItem('townshipgo:prefs',JSON.stringify({mapMode:'2d',reduceMotion:true}));
    });
    const page=await context.newPage();
    page.setDefaultTimeout(45000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-12-01T04:00:00Z'));
    await page.goto(base+'/verification/?area=um-campus#survey',{waitUntil:'domcontentloaded'});
    const studio=page.locator('#survey');
    const rank=studio.getByRole('button',{name:'Rank survey visits'});
    await page.waitForFunction(()=>[...document.querySelectorAll('#survey button')].some(button=>button.textContent==='Rank survey visits'&&!button.disabled));
    await rank.focus();await rank.press('Enter');
    await studio.getByText(/targets need a visit/).waitFor();
    async function checkWidth(){
        const dims=await page.evaluate(()=>({viewport:innerWidth,page:document.documentElement.scrollWidth,section:document.querySelector('#survey').scrollWidth}));
        assert.ok(dims.page<=dims.viewport+1&&dims.section<=dims.viewport,JSON.stringify(dims));
    }
    await checkWidth();
    const ranked=studio.getByLabel('Ranked targets');
    await ranked.focus();await ranked.press('ArrowDown');await ranked.press('Enter');
    const selected=studio.getByRole('region',{name:'Selected survey target'});
    const source=selected.getByRole('link',{name:'View map source'});
    assert.match(await source.getAttribute('href'),/^https:\/\/www\.openstreetmap\.org\//);
    const reportLink=selected.getByRole('link',{name:'Photo-assisted report'});
    const audit=new URL(await reportLink.getAttribute('href'),base);
    const targetId=audit.searchParams.get('auditEdge')||audit.searchParams.get('auditAsset');
    assert.ok(targetId);assert.ok(audit.searchParams.get('auditDataset'));
    await studio.getByRole('button',{name:'Show survey map'}).click();
    await studio.locator('.leaflet-marker-icon[aria-label]').first().waitFor();
    await checkWidth();
    const download=page.waitForEvent('download');
    await studio.getByRole('button',{name:'Download survey GeoJSON'}).click();
    const geo=JSON.parse(await readFile(await (await download).path(),'utf8'));
    assert.ok(geo.features.length>1);assert.equal(geo.features[0].properties.area,'um-campus');
    const csv=page.waitForEvent('download');
    await studio.getByRole('button',{name:'Download ranked CSV'}).click();
    assert.match(await readFile(await (await csv).path(),'utf8'),/evidence_ref/);
    const evidence=selected.getByRole('button',{name:'Review target and evidence'});
    if(await evidence.count()){
        await evidence.click();
        assert.equal(await page.locator(':focus').getAttribute('id'),'evidence');
        assert.equal(await page.getByLabel('Mapped verification target').inputValue(),targetId);
    }
    await reportLink.click();
    const sheet=page.getByRole('dialog',{name:'Report a problem'});
    await sheet.waitFor();
    assert.equal(await sheet.getByText('This reference is unavailable in the current dataset.',{exact:false}).count(),0);
    await sheet.getByRole('button',{name:'Add photo'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Mobile survey passed: keyboard selection, labelled map, fit at 320 px, source-linked exports and target-specific evidence flow.');
} finally { await browser.close(); }
