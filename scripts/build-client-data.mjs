// All launch modes publish the same worker, map layers and offline pack format.
// Each stage exits before the next reads its files, releasing the city-sized data.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
for (const script of ['build-planning-worker', 'build-map-area', 'build-offline-neighbourhoods']) {
    const args = script === 'build-offline-neighbourhoods' && process.argv.includes('--example-only') ? ['--example-only'] : [];
    execFileSync(process.execPath, [`scripts/${script}.mjs`, ...args], { cwd: root, stdio: 'inherit' });
}
