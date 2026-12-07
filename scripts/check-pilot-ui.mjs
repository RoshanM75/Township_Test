// Validate the exact static release in out/, including its base path and service
// worker. A transient local server is closed even if one of the browser checks fails.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { startPagesPreview } from './serve-pages.mjs';

const { server, base, port } = await startPagesPreview();
try {
    for (const name of ['check-resident-browser', 'check-accessibility-ui', 'check-survey-browser', 'check-photo-audit-browser']) {
        const file = fileURLToPath(new URL(name + '.mjs', import.meta.url));
        const child = spawn(process.execPath, [file, `http://127.0.0.1:${port}${base}`], { stdio: 'inherit' });
        const [code] = await once(child, 'exit');
        if (code !== 0) throw Error(name + ' failed.');
    }
} finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
