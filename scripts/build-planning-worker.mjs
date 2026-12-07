// These entry points run as native browser modules outside Next.js. Follow the
// actual emitted imports so adding a routing dependency also ships it offline.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const src = fileURLToPath(new URL('../lib/', import.meta.url));
const pub = fileURLToPath(new URL('../public/', import.meta.url));
const compiled = new Map();

async function compile(name) {
    if (compiled.has(name)) return compiled.get(name);
    const source = await readFile(join(src, name.replace(/\.js$/, '.ts')), 'utf8');
    const { outputText: code } = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022,
        verbatimModuleSyntax: true, rewriteRelativeImportExtensions: true,
    } });
    const imports = ts.preProcessFile(code, true, true).importedFiles.map(({ fileName }) => {
        const target = posix.join(posix.dirname(name), fileName);
        if (!/^\.\.?\//.test(fileName) || !target.endsWith('.js') || target.startsWith('../')) {
            throw Error(`Standalone planner import ${fileName} in ${name} must resolve to a local browser module.`);
        }
        return target;
    });
    const output = { code, imports };
    compiled.set(name, output);
    return output;
}

async function buildModules(directory, entries, offline = false) {
    const out = join(pub, directory);
    const modules = new Set(entries);
    // Set iteration visits new dependencies once, including cyclic imports.
    for (const name of modules) {
        const { imports } = await compile(name);
        for (const dependency of imports) modules.add(dependency);
    }
    for (const name of modules) {
        const { code } = compiled.get(name);
        // The standalone UI gets actual area availability from the pack catalogue.
        const browserCode = offline ? code
            .replaceAll('process.env.NEXT_PUBLIC_SITE_MODE', "'pages'")
            .replace(/process\.env\.NEXT_PUBLIC_(?:KL_CITY|KL_PILOT|UM_PILOT)_AVAILABLE\b/g, "'true'") : code;
        await mkdir(join(out, dirname(name)), { recursive: true });
        await writeFile(join(out, name), browserCode);
    }
    // Only generated JS is pruned. Old modules must not enter the download manifest.
    for (const name of await readdir(out, { recursive: true })) {
        if (name.endsWith('.js') && !modules.has(name.split('\\').join('/'))) await rm(join(out, name));
    }
}

await buildModules('planning-worker', ['planning-entry.js']);
// The offline UI starts the worker by URL. Both are roots even without a static import.
await buildModules('offline-planner', ['offline-neighbourhood-app.js', 'planning-entry.js'], true);
console.log('Built the online and offline planning modules from their entry points.');

await import('./build-osm-clipper.mjs');
