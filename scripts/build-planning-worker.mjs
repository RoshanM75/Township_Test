import ts from 'typescript';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
const root=new URL('../',import.meta.url),out=new URL('public/planning-worker/',root),offline=new URL('public/offline-planner/',root);
await Promise.all([mkdir(out,{recursive:true}),mkdir(offline,{recursive:true})]);
const worker=['kl-boundary','spatial-grid','city-routing','routing','pedestrian-world','pedestrian-geometry','comfort','solar-shade','route-shade','walking','walking-geometry','verification','path-anchors','repair-evidence','report-status','place-details','route-conditions','journeys','errand-planner','place-goals','discovery-data','indoor-routing','sidequest','maintenance-impact','repair-optimizer','walk-tools','planning-dispatch','planning-entry'];
const extra=['planner-client','pilots','precinct','walking-profile','walk-library','walk-timeline','pedestrian-guidance','resident-language','map-detail','map-themes','neighbourhood-pack','neighbourhood-storage','offline-shell','offline-neighbourhood-map','offline-neighbourhood-app'];
for(const name of [...worker,...extra]){
    const source=await readFile(new URL(`lib/${name}.ts`,root),'utf8');
    const result=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022,verbatimModuleSyntax:true}});
    const code=result.outputText.replace(/(from\s+['"]\.\/[^'"]+)\.ts(['"])/g,'$1.js$2');
    // These modules are served as native ES modules, without Next's bundler.
    // Validate the emitted imports against this release, even if an older local
    // build happens to have left the missing file in public/.
    const modules = worker.includes(name) ? worker : [...worker, ...extra];
    for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
        if (!modules.some(module => fileName === `./${module}.js`))
            throw Error(`The standalone planner cannot resolve ${fileName} imported by ${name}.js`);
    }
    if(worker.includes(name))await writeFile(new URL(`${name}.js`,out),code);
    // Standalone browser planner does not use Next build-time flags. Its
    // actual available areas come exclusively from the published catalogue.
    const browserCode=code.replaceAll('process.env.NEXT_PUBLIC_SITE_MODE',"'pages'").replaceAll('process.env.NEXT_PUBLIC_KL_CITY_AVAILABLE',"'true'").replaceAll('process.env.NEXT_PUBLIC_KL_PILOT_AVAILABLE',"'true'").replaceAll('process.env.NEXT_PUBLIC_UM_PILOT_AVAILABLE',"'true'");
    await writeFile(new URL(`${name}.js`,offline),browserCode);
}
console.log('The pedestrian planning workers are ready. They run locally and make no network requests.');

await import('./build-osm-clipper.mjs');
