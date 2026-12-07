// Browser checks use isolated profiles and a loopback site. They can exercise
// account, reporting and offline flows without writing to a public pilot.
export function localPilotUrl(value = 'http://127.0.0.1:4173/Township_Test') {
    const url = new URL(value);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('Use a local pilot build.');
    return url.href.replace(/\/$/, '');
}

export async function launchPilotBrowser() {
    const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
    return chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
}
